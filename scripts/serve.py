#!/usr/bin/env python3
"""HTTPS-only server for Tibi Rocks (Cloudflare Tunnel or Local SSL).

Provides strictly HTTPS context:
  - 'tunnel' (default / --tunnel): Cloudflare Quick Tunnel (public trusted HTTPS for mobile/PWA).
  - 'ssl' (--ssl): Local offline HTTPS using on-demand self-signed certificate.

All modes automatically provide:
  - Full HTTPS / Secure Context (window.isSecureContext === true)
  - Cross-Origin-Opener-Policy: same-origin
  - Cross-Origin-Embedder-Policy: require-corp
  - Automatic PWA PNG icon generation if missing
  - Silent handling of reverse proxy client disconnects (no broken pipe tracebacks)
  - Automatic browser launching in Android Termux (via termux-open-url) or desktop.
"""

import argparse
import os
import re
import shutil
import signal
import socket
import ssl
import struct
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
import zlib
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
MEDIA_DIR = ROOT_DIR / "website-commons" / "media"


def ensure_pwa_icons():
    """Ensure standard 192x192 and 512x512 PNG icons exist for Chrome WebAPK installation."""
    icon_192 = MEDIA_DIR / "icon-192.png"
    icon_512 = MEDIA_DIR / "icon-512.png"

    if icon_192.exists() and icon_512.exists():
        return

    def create_png(size: int, output_path: Path):
        width = size
        height = size
        raw_data = bytearray()

        bg_r, bg_g, bg_b, bg_a = 51, 103, 214, 255  # #3367D6
        bear_r, bear_g, bear_b = 25, 25, 30
        white_r, white_g, white_b = 255, 255, 255
        snout_r, snout_g, snout_b = 225, 185, 145

        cx, cy = width / 2.0, height / 2.0
        head_r = width * 0.28
        ear_r = width * 0.11
        ear_dist_x = width * 0.23
        ear_dist_y = width * 0.23

        for y in range(height):
            raw_data.append(0)
            for x in range(width):
                r, g, b, a = bg_r, bg_g, bg_b, bg_a

                d_lear = ((x - (cx - ear_dist_x)) ** 2 + (y - (cy - ear_dist_y)) ** 2) ** 0.5
                d_rear = ((x - (cx + ear_dist_x)) ** 2 + (y - (cy - ear_dist_y)) ** 2) ** 0.5
                if d_lear <= ear_r or d_rear <= ear_r:
                    r, g, b = bear_r, bear_g, bear_b

                d_head = ((x - cx) ** 2 + (y - (cy + width * 0.03)) ** 2) ** 0.5
                if d_head <= head_r:
                    r, g, b = bear_r, bear_g, bear_b

                    d_snout_x = (x - cx) / (head_r * 0.52)
                    d_snout_y = (y - (cy + width * 0.10)) / (head_r * 0.38)
                    if d_snout_x ** 2 + d_snout_y ** 2 <= 1.0:
                        r, g, b = snout_r, snout_g, snout_b
                        d_nose_x = (x - cx) / (head_r * 0.18)
                        d_nose_y = (y - (cy + width * 0.05)) / (head_r * 0.12)
                        if d_nose_x ** 2 + d_nose_y ** 2 <= 1.0 and y < (cy + width * 0.08):
                            r, g, b = 20, 20, 20

                    d_leye = ((x - (cx - head_r * 0.42)) ** 2 + (y - (cy - width * 0.04)) ** 2) ** 0.5
                    d_reye = ((x - (cx + head_r * 0.42)) ** 2 + (y - (cy - width * 0.04)) ** 2) ** 0.5
                    if d_leye <= head_r * 0.12 or d_reye <= head_r * 0.12:
                        r, g, b = white_r, white_g, white_b
                    if d_leye <= head_r * 0.06 or d_reye <= head_r * 0.06:
                        r, g, b = 10, 10, 10

                raw_data.extend((r, g, b, a))

        def make_chunk(chunk_type: bytes, data: bytes) -> bytes:
            return (
                struct.pack(">I", len(data))
                + chunk_type
                + data
                + struct.pack(">I", zlib.crc32(chunk_type + data) & 0xFFFFFFFF)
            )

        ihdr = make_chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
        idat = make_chunk(b"IDAT", zlib.compress(bytes(raw_data), level=9))
        iend = make_chunk(b"IEND", b"")

        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_bytes(b"\x89PNG\r\n\x1a\n" + ihdr + idat + iend)

    if not icon_192.exists():
        create_png(192, icon_192)
    if not icon_512.exists():
        create_png(512, icon_512)


class IsolatedHTTPHandler(SimpleHTTPRequestHandler):
    """Serves files from ROOT_DIR with Cross-Origin isolation headers.
    
    Catches client disconnects cleanly without spewing stack traces.
    """

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        self.send_header("Cross-Origin-Embedder-Policy", "require-corp")
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        super().end_headers()

    def _serve_model(self, clean_path):
        if clean_path.startswith("/models/"):
            rel_path = clean_path[len("/models/"):]
            model_file = Path("/storage/emulated/0/.syncthing/models") / rel_path
            if model_file.is_file():
                self.send_response(200)
                if str(model_file).endswith(".json"):
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                elif str(model_file).endswith(".onnx"):
                    self.send_header("Content-Type", "application/octet-stream")
                elif str(model_file).endswith(".txt"):
                    self.send_header("Content-Type", "text/plain; charset=utf-8")
                self.send_header("Content-Length", str(model_file.stat().st_size))
                self.end_headers()
                if self.command != 'HEAD':
                    with open(model_file, 'rb') as f:
                        shutil.copyfileobj(f, self.wfile)
                return True
        return False

    def do_HEAD(self):
        clean_path = self.path.split("?")[0].split("#")[0]
        if self._serve_model(clean_path):
            return
        super().do_HEAD()

    def do_GET(self):
        # Cleanly redirect directory URLs without trailing slashes to avoid socket resets
        clean_path = self.path.split("?")[0].split("#")[0]
        if self._serve_model(clean_path):
            return
        full_fs_path = ROOT_DIR / clean_path.lstrip("/")
        if full_fs_path.is_dir() and not clean_path.endswith("/"):
            query = ("?" + self.path.split("?", 1)[1]) if "?" in self.path else ""
            self.send_response(301)
            self.send_header("Location", clean_path + "/" + query)
            self.send_header("Connection", "close")
            self.end_headers()
            return
        super().do_GET()

    def handle(self):
        try:
            super().handle()
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass

    def finish(self):
        try:
            super().finish()
        except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            pass

    def log_message(self, format, *args):
        if len(args) > 1 and str(args[1]) in ("200", "301", "304"):
            return
        super().log_message(format, *args)


class SilentThreadingHTTPServer(ThreadingHTTPServer):
    """Threading server that suppresses harmless reverse proxy socket errors."""

    def handle_error(self, request, client_address):
        exc_type, _, _ = sys.exc_info()
        if exc_type in (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
            return
        super().handle_error(request, client_address)


def open_in_browser(url: str) -> bool:
    """Open URL in the user's browser, favoring Termux tools on Android."""
    for cmd in ("termux-open-url", "termux-open"):
        if shutil.which(cmd):
            try:
                subprocess.Popen([cmd, url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return True
            except Exception:
                pass

    if shutil.which("xdg-open"):
        try:
            subprocess.Popen(["xdg-open", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            return True
        except Exception:
            pass

    try:
        if webbrowser.open(url):
            return True
    except Exception:
        pass

    return False


def find_free_port(start_port: int, max_attempts: int = 50) -> int:
    """Find the next available TCP port."""
    for p in range(start_port, start_port + max_attempts):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", p))
                return p
            except OSError:
                continue
    return start_port


def ensure_self_signed_cert() -> tuple:
    """Generate or retrieve a reusable self-signed certificate for local HTTPS."""
    cert_dir = Path(tempfile.gettempdir()) / "tibi_ssl"
    cert_dir.mkdir(parents=True, exist_ok=True)
    cert_file = cert_dir / "cert.pem"
    key_file = cert_dir / "key.pem"

    if cert_file.exists() and key_file.exists():
        return str(cert_file), str(key_file)

    openssl = shutil.which("openssl")
    if not openssl:
        print("[!] 'openssl' command not found. Cannot generate local SSL certificate.")
        print("    Install it via: pkg install openssl")
        sys.exit(1)

    cmd = [
        openssl, "req", "-x509", "-newkey", "rsa:2048",
        "-keyout", str(key_file), "-out", str(cert_file),
        "-days", "365", "-nodes", "-subj", "/CN=localhost"
    ]
    subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True)
    return str(cert_file), str(key_file)


def run_server():
    ensure_pwa_icons()

    parser = argparse.ArgumentParser(
        description="Tibi Rocks HTTPS Server (Cloudflare Tunnel or Local SSL)",
        formatter_class=argparse.RawTextHelpFormatter,
    )
    mode_group = parser.add_argument_group("HTTPS Modes")
    mode_group.add_argument(
        "--mode",
        choices=["tunnel", "ssl", "localhost"],
        default="tunnel",
        help=(
            "HTTPS mode:\n"
            "  tunnel    : Cloudflare HTTPS tunnel (trusted cert, PWA installable on mobile) [default]\n"
            "  ssl       : Local offline HTTPS using self-signed certificate\n"
            "  localhost : Plain HTTP on http://localhost (browsers treat it as a secure context)"
        ),
    )
    mode_group.add_argument("--localhost", action="store_const", dest="mode", const="localhost", help="Shortcut for --mode localhost")
    mode_group.add_argument("--tunnel", action="store_const", dest="mode", const="tunnel", help="Shortcut for --mode tunnel")
    mode_group.add_argument("--ssl", action="store_const", dest="mode", const="ssl", help="Shortcut for --mode ssl")

    parser.add_argument("--port", "-p", type=int, default=None, help="Port to listen on (default: 8000 for tunnel backend, 8443 for ssl)")
    parser.add_argument("--bind", "-b", default="127.0.0.1", help="Address to bind local server to")
    parser.add_argument("--no-open", action="store_true", help="Do not automatically open the browser")

    args = parser.parse_args()
    mode = args.mode

    tunnel_proc = None

    if mode == "tunnel":
        cf_bin = shutil.which("cloudflared")
        if not cf_bin:
            print("\n" + "=" * 65)
            print("❌ 'cloudflared' is not installed in Termux.")
            print("Run: pkg install cloudflared")
            print("=" * 65)
            print("[*] Switching to offline local HTTPS (--mode ssl)...")
            mode = "ssl"

    default_port = 8443 if mode == "ssl" else 8000
    port = args.port or default_port

    try:
        httpd = SilentThreadingHTTPServer((args.bind, port), IsolatedHTTPHandler)
    except OSError as e:
        if e.errno in (98, 48):  # Address in use
            new_port = find_free_port(port + 1)
            print(f"[!] Port {port} is busy. Using port {new_port} instead.")
            port = new_port
            httpd = SilentThreadingHTTPServer((args.bind, port), IsolatedHTTPHandler)
        else:
            raise

    if mode == "ssl":
        cert_file, key_file = ensure_self_signed_cert()
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(certfile=cert_file, keyfile=key_file)
        httpd.socket = ctx.wrap_socket(httpd.socket, server_side=True)
        app_url = f"https://{args.bind}:{port}/index.html"

        print("\n" + "=" * 65)
        print("🔒 Tibi Rocks Local HTTPS Server (Self-Signed)")
        print(f"🌐 HTTPS URL: {app_url}")
        print("=" * 65)
        print("[i] Features unlocked: Full HTTPS Context, PWA, WebAssembly.")
        print("[!] Note: Tap Advanced -> Proceed in browser on first visit.\n")

        server_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        server_thread.start()

        if not args.no_open:
            print("[*] Opening in browser...")
            open_in_browser(app_url)

    elif mode == "localhost":
        app_url = f"http://localhost:{port}/index.html"

        print("\n" + "=" * 65)
        print("🚀 Tibi Rocks Localhost Server (Secure Context)")
        print(f"🌐 URL: {app_url}")
        print("=" * 65)
        print("[i] Secure Context enabled: Service Worker, PWA, WebAssembly.")
        print("[i] Cross-Origin Isolation headers active (COOP/COEP).")
        print("[i] Press Ctrl+C to stop.\n")

        server_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        server_thread.start()

        if not args.no_open:
            print("[*] Opening in browser...")
            open_in_browser(app_url)

    elif mode == "tunnel":
        server_thread = threading.Thread(target=httpd.serve_forever, daemon=True)
        server_thread.start()

        print("[*] Starting Cloudflare HTTPS Tunnel...")
        tunnel_cmd = [
            cf_bin, "tunnel",
            "--url", f"http://{args.bind}:{port}",
            "--no-autoupdate",
        ]
        tunnel_proc = subprocess.Popen(
            tunnel_cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )

        url_pattern = re.compile(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com")
        cf_url = None
        start_time = time.time()
        timeout = 30

        print("[*] Connecting tunnel...", end="", flush=True)
        try:
            for line in tunnel_proc.stdout:
                match = url_pattern.search(line)
                if match:
                    cf_url = match.group(0)
                    break
                if time.time() - start_time > timeout:
                    break
        except Exception as e:
            print(f"\n[!] Error reading cloudflared output: {e}")

        if cf_url:
            app_url = f"{cf_url}/index.html"
            print("\n")
            print("=" * 65)
            print("⚡ Tibi Rocks HTTPS Active!")
            print(f"🌐 HTTPS URL: {app_url}")
            print("=" * 65)
            print("[i] Full HTTPS Context: Service Worker, PWA installation, offline caching.")
            print("[i] Press Ctrl+C to stop.\n")

            if not args.no_open:
                print("[*] Opening browser via Termux...")
                open_in_browser(app_url)
        else:
            print("\n[!] Cloudflare HTTPS detection timed out.")
            print("[*] Please verify your internet connection or run: ./serve.sh --ssl")
            if tunnel_proc:
                tunnel_proc.terminate()
            httpd.shutdown()
            sys.exit(1)

    def shutdown(signum=None, frame=None):
        print("\n[*] Stopping HTTPS server...")
        if tunnel_proc and tunnel_proc.poll() is None:
            tunnel_proc.terminate()
            try:
                tunnel_proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                tunnel_proc.kill()
        httpd.shutdown()
        print("[*] Done. Bye!")
        sys.exit(0)

    signal.signal(signal.SIGINT, shutdown)
    signal.signal(signal.SIGTERM, shutdown)

    try:
        while True:
            time.sleep(1)
            if tunnel_proc and tunnel_proc.poll() is not None:
                print(f"\n[!] Tunnel closed (code {tunnel_proc.returncode}).")
                break
    except KeyboardInterrupt:
        shutdown()


if __name__ == "__main__":
    run_server()
