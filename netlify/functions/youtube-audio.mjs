import { validateYouTubeUrl } from '../../server/domain/ImportJob.js';
import { YouTubeScraperService } from '../../server/infrastructure/YouTubeScraperService.js';

export default async (req) => {
  if (req.method !== 'GET') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  const reqUrl = new URL(req.url);
  const rawVideoId = reqUrl.searchParams.get('videoId') || '';
  const rawUrl = reqUrl.searchParams.get('url') || (rawVideoId ? `https://www.youtube.com/watch?v=${rawVideoId}` : '');

  const check = validateYouTubeUrl(rawUrl);
  if (!check.valid) {
    return Response.json({ error: check.error }, { status: 400 });
  }

  try {
    const scraper = new YouTubeScraperService();
    const { buffer, mimeType } = await scraper.fetchAudioBytes(check.videoId);
    return new Response(buffer, {
      status: 200,
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(buffer.byteLength),
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return Response.json(
      { error: err.message, code: err.code || 'AUDIO_UNAVAILABLE_SERVERLESS' },
      { status: err.statusCode || 422 }
    );
  }
};
