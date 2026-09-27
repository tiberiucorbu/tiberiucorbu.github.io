#!/usr/bin/env python3
"""Generate valid 192x192 and 512x512 PNG icons for Tibi Rocks PWA.

Uses only Python standard library (struct + zlib). No PIL/Pillow required.
"""

import struct
import zlib
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
MEDIA_DIR = ROOT_DIR / "website-commons" / "media"


def generate_png_icon(size: int, output_path: Path):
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
        raw_data.append(0)  # filter type 0 (None)
        for x in range(width):
            r, g, b, a = bg_r, bg_g, bg_b, bg_a

            # Ears
            d_lear = ((x - (cx - ear_dist_x)) ** 2 + (y - (cy - ear_dist_y)) ** 2) ** 0.5
            d_rear = ((x - (cx + ear_dist_x)) ** 2 + (y - (cy - ear_dist_y)) ** 2) ** 0.5
            if d_lear <= ear_r or d_rear <= ear_r:
                r, g, b = bear_r, bear_g, bear_b

            # Head
            d_head = ((x - cx) ** 2 + (y - (cy + width * 0.03)) ** 2) ** 0.5
            if d_head <= head_r:
                r, g, b = bear_r, bear_g, bear_b

                # Snout
                d_snout_x = (x - cx) / (head_r * 0.52)
                d_snout_y = (y - (cy + width * 0.10)) / (head_r * 0.38)
                if d_snout_x ** 2 + d_snout_y ** 2 <= 1.0:
                    r, g, b = snout_r, snout_g, snout_b
                    # Nose
                    d_nose_x = (x - cx) / (head_r * 0.18)
                    d_nose_y = (y - (cy + width * 0.05)) / (head_r * 0.12)
                    if d_nose_x ** 2 + d_nose_y ** 2 <= 1.0 and y < (cy + width * 0.08):
                        r, g, b = 20, 20, 20

                # Eyes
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

    png_header = b"\x89PNG\r\n\x1a\n"
    ihdr_data = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    ihdr_chunk = make_chunk(b"IHDR", ihdr_data)
    idat_chunk = make_chunk(b"IDAT", zlib.compress(bytes(raw_data), level=9))
    iend_chunk = make_chunk(b"IEND", b"")

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_bytes(png_header + ihdr_chunk + idat_chunk + iend_chunk)
    print(f"[+] Generated: {output_path} ({size}x{size})")


def main():
    generate_png_icon(192, MEDIA_DIR / "icon-192.png")
    generate_png_icon(512, MEDIA_DIR / "icon-512.png")


if __name__ == "__main__":
    main()
