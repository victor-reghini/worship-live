import { validateYouTubeUrl } from '../../server/domain/ImportJob.js';
import { YouTubeScraperService } from '../../server/infrastructure/YouTubeScraperService.js';

export default async (req) => {
  if (req.method !== 'POST') {
    return Response.json({ error: 'Method not allowed' }, { status: 405 });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'JSON inválido' }, { status: 400 });
  }

  const check = validateYouTubeUrl(body?.url);
  if (!check.valid) {
    return Response.json({ error: check.error }, { status: 400 });
  }

  try {
    const scraper = new YouTubeScraperService();
    const meta = await scraper.fetchMetadataAndLyrics(check.videoId);
    return Response.json(meta);
  } catch (err) {
    return Response.json({ error: err.message || 'Falha ao buscar metadados do YouTube' }, { status: 502 });
  }
};
