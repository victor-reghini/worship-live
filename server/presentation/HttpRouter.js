import { validateYouTubeUrl } from '../domain/ImportJob.js';

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString('utf8');
      if (body.length > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!body.trim()) return resolve({});
      try {
        resolve(JSON.parse(body));
      } catch {
        reject(Object.assign(new Error('JSON inválido'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

export class HttpRouter {
  constructor({ staticFileServer, youtubeScraper }) {
    this.staticFileServer = staticFileServer;
    this.youtubeScraper = youtubeScraper;
  }

  async handle(req, res) {
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const urlPath = parsedUrl.pathname;

    if (req.method === 'GET' && urlPath === '/api/capabilities') {
      return sendJson(res, 200, {
        backendOnline: true,
        runtime: 'node-local',
        youtubeReady: true,
        aiUsed: false,
        maxAudioBytes: 5_500_000,
        stemEngine: 'realtime-webaudio-dsp',
      });
    }

    if (req.method === 'POST' && urlPath === '/api/youtube/metadata') {
      try {
        const body = await readJsonBody(req);
        const check = validateYouTubeUrl(body?.url);
        if (!check.valid) return sendJson(res, 400, { error: check.error });
        const meta = await this.youtubeScraper.fetchMetadataAndLyrics(check.videoId);
        return sendJson(res, 200, meta);
      } catch (err) {
        return sendJson(res, err.statusCode || 502, { error: err.message });
      }
    }

    if (req.method === 'GET' && urlPath === '/api/youtube/audio') {
      const rawVideoId = parsedUrl.searchParams.get('videoId') || '';
      const rawUrl = parsedUrl.searchParams.get('url') || (rawVideoId ? `https://www.youtube.com/watch?v=${rawVideoId}` : '');
      const check = validateYouTubeUrl(rawUrl);
      if (!check.valid) return sendJson(res, 400, { error: check.error });

      try {
        const { buffer, mimeType } = await this.youtubeScraper.fetchAudioBytes(check.videoId);
        res.writeHead(200, {
          'Content-Type': mimeType,
          'Content-Length': buffer.byteLength,
          'Cache-Control': 'no-store',
        });
        res.end(Buffer.from(buffer));
        return;
      } catch (err) {
        return sendJson(res, err.statusCode || 422, {
          error: err.message,
          code: err.code || 'AUDIO_UNAVAILABLE_SERVERLESS',
        });
      }
    }

    if (req.method === 'GET') {
      return this.staticFileServer.serve(urlPath, res);
    }

    return sendJson(res, 405, { error: 'Method not allowed' });
  }
}
