import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StaticFileServer } from './infrastructure/StaticFileServer.js';
import { YouTubeScraperService } from './infrastructure/YouTubeScraperService.js';
import { HttpRouter } from './presentation/HttpRouter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');

export function createAppServer({ projectRoot = PROJECT_ROOT, youtubeScraper = new YouTubeScraperService() } = {}) {
  const staticFileServer = new StaticFileServer(projectRoot);
  const router = new HttpRouter({ staticFileServer, youtubeScraper });

  return http.createServer((req, res) => {
    void router.handle(req, res).catch((err) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message || 'Internal Server Error' }));
      }
    });
  });
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '127.0.0.1';
  const server = createAppServer();
  server.listen(port, host, () => {
    console.log(`Worship Live rodando em http://${host}:${port}`);
  });
}
