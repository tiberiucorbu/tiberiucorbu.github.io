import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = parseInt(process.env.PORT || '80', 10);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream',
  '.txt': 'text/plain; charset=utf-8',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    let pathname = decodeURIComponent(url.pathname);
    let filePath = path.join(ROOT, pathname);

    // If media file requested and not directly in ROOT, fall back to Lamebook/media
    if (!fs.existsSync(filePath) && (pathname.startsWith('/media/') || pathname.startsWith('/vibecheck/media/'))) {
      const relPath = pathname.replace(/^\/vibecheck/, '');
      const lamebookMedia = path.join('/storage/emulated/0/.syncthing/Lamebook', relPath);
      if (fs.existsSync(lamebookMedia)) {
        filePath = lamebookMedia;
      }
    }

    // Serve models from /storage/emulated/0/.syncthing/models
    if (!fs.existsSync(filePath) && pathname.startsWith('/models/')) {
      const relPath = pathname.replace(/^\/models\//, '');
      const modelsFile = path.join('/storage/emulated/0/.syncthing/models', relPath);
      if (fs.existsSync(modelsFile)) {
        filePath = modelsFile;
      }
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
      if (!pathname.endsWith('/')) {
        res.statusCode = 301;
        res.setHeader('Location', pathname + '/' + (url.search || ''));
        res.end();
        return;
      }
      filePath = path.join(filePath, 'index.html');
    }

    // Always serve without caching
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Access-Control-Allow-Origin', '*');

    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.statusCode = 404;
      res.end('Not Found: ' + pathname);
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    res.statusCode = 500;
    res.end('Server Error: ' + err.message);
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server listening on 0.0.0.0:${PORT} (Zero-Cache Enabled)`);
});
