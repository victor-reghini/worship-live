import { extractMusicalHintsFromText, parseYouTubeCaptions } from '../domain/ImportJob.js';

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const DEFAULT_TIMEOUT_MS = 6500;
const MAX_SERVERLESS_AUDIO_BYTES = 5_500_000;

export class YouTubeScraperService {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async fetchMetadataAndLyrics(videoId) {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;

    const [oembedRes, pageHtml] = await Promise.all([
      this._safeFetchJson(oembedUrl),
      this._safeFetchText(watchUrl),
    ]);

    const playerResponse = this._extractPlayerResponse(pageHtml);
    const details = playerResponse?.videoDetails || {};

    const title = String(details.title || oembedRes?.title || 'Música do YouTube').slice(0, 160);
    const author = String(details.author || oembedRes?.author_name || '').slice(0, 120);
    const duration = Number(details.lengthSeconds || 0);
    const description = String(details.shortDescription || '');
    const hints = extractMusicalHintsFromText(`${title}\n${description}`);

    const captionTracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    const timedLyrics = await this._fetchBestCaptions(captionTracks);

    const audioFormat = this._pickLightweightAudioFormat(playerResponse);

    return {
      videoId,
      title,
      author,
      duration,
      hints,
      timedLyrics,
      audioAvailable: Boolean(audioFormat?.url),
    };
  }

  async fetchAudioBytes(videoId, { maxBytes = MAX_SERVERLESS_AUDIO_BYTES } = {}) {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    const pageHtml = await this._safeFetchText(watchUrl);
    const playerResponse = this._extractPlayerResponse(pageHtml);
    const format = this._pickLightweightAudioFormat(playerResponse, maxBytes);

    if (!format?.url) {
      const err = new Error('Stream de áudio direto do YouTube indisponível neste servidor ou excede 5,5 MB. A letra e os dados foram importados — anexe o arquivo MP3/WAV/M4A localmente.');
      err.code = 'AUDIO_UNAVAILABLE_SERVERLESS';
      err.statusCode = 422;
      throw err;
    }

    const res = await this.fetch(format.url, {
      headers: { 'User-Agent': USER_AGENT, Accept: '*/*' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      const err = new Error(`YouTube recusou o stream de áudio (${res.status}). Anexe o arquivo localmente para habilitar stems e cifra automática.`);
      err.code = 'AUDIO_UNAVAILABLE_SERVERLESS';
      err.statusCode = 422;
      throw err;
    }

    const contentLen = Number(res.headers.get('content-length') || 0);
    if (contentLen > maxBytes) {
      const err = new Error('Áudio excede o limite de 5,5 MB das Netlify Functions. Anexe o arquivo localmente.');
      err.code = 'AUDIO_UNAVAILABLE_SERVERLESS';
      err.statusCode = 422;
      throw err;
    }

    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > maxBytes || arrayBuffer.byteLength === 0) {
      const err = new Error('Tamanho do áudio incompatível com limite serverless. Anexe o arquivo localmente.');
      err.code = 'AUDIO_UNAVAILABLE_SERVERLESS';
      err.statusCode = 422;
      throw err;
    }

    return {
      buffer: arrayBuffer,
      mimeType: (format.mimeType || 'audio/mp4').split(';')[0],
    };
  }

  async _safeFetchJson(url) {
    try {
      const res = await this.fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async _safeFetchText(url) {
    try {
      const res = await this.fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!res.ok) return '';
      return await res.text();
    } catch {
      return '';
    }
  }

  _extractPlayerResponse(html) {
    if (!html) return null;
    const markers = [
      'ytInitialPlayerResponse = ',
      'var ytInitialPlayerResponse = ',
    ];
    for (const marker of markers) {
      const idx = html.indexOf(marker);
      if (idx === -1) continue;
      const start = html.indexOf('{', idx + marker.length);
      if (start === -1) continue;
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let i = start; i < html.length; i++) {
        const ch = html[i];
        if (escaped) {
          escaped = false;
          continue;
        }
        if (ch === '\\') {
          escaped = true;
          continue;
        }
        if (ch === '"') {
          inString = !inString;
          continue;
        }
        if (!inString) {
          if (ch === '{') depth += 1;
          else if (ch === '}') {
            depth -= 1;
            if (depth === 0) {
              try {
                return JSON.parse(html.slice(start, i + 1));
              } catch {
                break;
              }
            }
          }
        }
      }
    }
    return null;
  }

  async _fetchBestCaptions(captionTracks) {
    if (!Array.isArray(captionTracks) || !captionTracks.length) return [];
    const ranked = [...captionTracks].sort((a, b) => {
      const score = (t) => {
        const lang = String(t.languageCode || '').toLowerCase();
        const manualBonus = t.kind === 'asr' ? 10 : 0;
        if (lang.startsWith('pt')) return 0 + manualBonus;
        if (lang.startsWith('en')) return 2 + manualBonus;
        return 5 + manualBonus;
      };
      return score(a) - score(b);
    });

    const chosen = ranked[0];
    if (!chosen?.baseUrl) return [];

    // Try JSON3 first, fallback to XML timedtext
    const jsonUrl = `${chosen.baseUrl}&fmt=json3`;
    const jsonPayload = await this._safeFetchText(jsonUrl);
    if (jsonPayload && jsonPayload.trim().startsWith('{')) {
      const parsed = parseYouTubeCaptions(jsonPayload, 'json3');
      if (parsed.length) return parsed;
    }

    const xmlPayload = await this._safeFetchText(chosen.baseUrl);
    return parseYouTubeCaptions(xmlPayload, 'xml');
  }

  _pickLightweightAudioFormat(playerResponse, maxBytes = MAX_SERVERLESS_AUDIO_BYTES) {
    const adaptive = playerResponse?.streamingData?.adaptiveFormats || [];
    const audioOnly = adaptive
      .filter((f) => f.url && String(f.mimeType || '').startsWith('audio/'))
      .filter((f) => !f.contentLength || Number(f.contentLength) <= maxBytes)
      .sort((a, b) => (Number(a.bitrate) || 999999) - (Number(b.bitrate) || 999999));

    return audioOnly[0] || null;
  }
}
