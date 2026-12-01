import fs from 'node:fs';
import path from 'node:path';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const ALLOWED_ROOT_FILES = new Set(['index.html']);
const ALLOWED_DIRS = new Set(['src', 'styles']);

export class StaticFileServer {
  constructor(projectRoot) {
    this.projectRoot = path.resolve(projectRoot);
  }

  serve(reqPath, res) {
    const cleanPath = decodeURIComponent((reqPath || '/').split('?')[0]);
    const rel = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
    const topSegment = rel.split('/')[0];

    if (!ALLOWED_ROOT_FILES.has(rel) && !ALLOWED_DIRS.has(topSegment)) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    const fullPath = path.resolve(this.projectRoot, rel);
    if (!fullPath.startsWith(this.projectRoot + path.sep) && fullPath !== path.join(this.projectRoot, 'index.html')) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Forbidden' }));
      return;
    }

    if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    const ext = path.extname(fullPath).toLowerCase();
    const mime = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' });
    fs.createReadStream(fullPath).pipe(res);
  }
}
