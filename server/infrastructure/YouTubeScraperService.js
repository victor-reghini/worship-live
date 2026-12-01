import {
  cleanYouTubeTrackQuery,
  distributePlainLyrics,
  extractLyricsFromDescription,
  extractMusicalHintsFromText,
  parseLrcLyrics,
  parseYouTubeCaptions,
} from '../domain/ImportJob.js';

const WEB_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const DEFAULT_TIMEOUT_MS = 6500;
const MAX_SERVERLESS_AUDIO_BYTES = 5_500_000;

const INNERTUBE_CLIENTS = [
  {
    name: 'IOS',
    userAgent: 'com.google.ios.youtube/19.29.1 (iPhone16,2; U; CPU iOS 17_5_1 like Mac OS X;)',
    context: {
      client: {
        clientName: 'IOS',
        clientVersion: '19.29.1',
        deviceMake: 'Apple',
        deviceModel: 'iPhone16,2',
        hl: 'pt',
        gl: 'BR',
      },
    },
  },
  {
    name: 'ANDROID',
    userAgent: 'com.google.android.youtube/19.29.37 (Linux; U; Android 14) gzip',
    context: {
      client: {
        clientName: 'ANDROID',
        clientVersion: '19.29.37',
        androidSdkVersion: 34,
        hl: 'pt',
        gl: 'BR',
      },
    },
  },
  {
    name: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
    userAgent: WEB_USER_AGENT,
    context: {
      client: {
        clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER',
        clientVersion: '2.0',
        hl: 'pt',
        gl: 'BR',
      },
      thirdParty: { embedUrl: 'https://www.youtube.com/' },
    },
  },
];

export class YouTubeScraperService {
  constructor({ fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
  }

  async fetchMetadataAndLyrics(videoId) {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;

    const [oembedRes, resolvedPlayer] = await Promise.all([
      this._safeFetchJson(oembedUrl),
      this._resolvePlayerResponse(videoId, watchUrl),
    ]);

    const playerResponse = resolvedPlayer?.playerResponse || null;
    const details = playerResponse?.videoDetails || {};

    const title = String(details.title || oembedRes?.title || 'Música do YouTube').slice(0, 160);
    const author = String(details.author || oembedRes?.author_name || '').slice(0, 120);
    const duration = Number(details.lengthSeconds || 0);
    const description = String(details.shortDescription || '');
    const hints = extractMusicalHintsFromText(`${title}\n${description}`);

    const captionTracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];

    // Zero-AI lyrics cascade: 1) LRCLIB synced/plain -> 2) YouTube Captions -> 3) Description
    let timedLyrics = [];
    let lyricsSource = 'none';

    const lrclib = await this._fetchLrcLibLyrics(title, author, duration);
    if (lrclib.lyrics.length) {
      timedLyrics = lrclib.lyrics;
      lyricsSource = lrclib.source;
    }

    if (!timedLyrics.length && captionTracks.length) {
      const ytCaptions = await this._fetchBestCaptions(captionTracks);
      if (ytCaptions.length) {
        timedLyrics = ytCaptions;
        lyricsSource = 'youtube-captions';
      }
    }

    if (!timedLyrics.length && description) {
      const descLyrics = extractLyricsFromDescription(description, duration);
      if (descLyrics.length) {
        timedLyrics = descLyrics;
        lyricsSource = 'description';
      }
    }

    const audioFormat = this._pickLightweightAudioFormat(playerResponse);

    return {
      videoId,
      title,
      author,
      duration,
      hints,
      timedLyrics,
      lyricsSource,
      audioAvailable: Boolean(audioFormat?.url),
    };
  }

  async fetchAudioBytes(videoId, { maxBytes = MAX_SERVERLESS_AUDIO_BYTES } = {}) {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
    const resolved = await this._resolvePlayerResponse(videoId, watchUrl);
    const format = this._pickLightweightAudioFormat(resolved?.playerResponse, maxBytes);
    const clientUa = resolved?.userAgent || WEB_USER_AGENT;

    if (!format?.url) {
      const err = new Error('Stream de áudio direto do YouTube indisponível ou excede 5,5 MB. Use "Separar áudio da aba ao vivo" ou anexe um arquivo MP3/WAV/M4A.');
      err.code = 'AUDIO_UNAVAILABLE_SERVERLESS';
      err.statusCode = 422;
      throw err;
    }

    const res = await this.fetch(format.url, {
      headers: { 'User-Agent': clientUa, Accept: '*/*' },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!res.ok) {
      const err = new Error(`YouTube recusou o stream de áudio (${res.status}). Use "Separar áudio da aba ao vivo" ou anexe um arquivo local.`);
      err.code = 'AUDIO_UNAVAILABLE_SERVERLESS';
      err.statusCode = 422;
      throw err;
    }

    const contentLen = Number(res.headers.get('content-length') || 0);
    if (contentLen > maxBytes) {
      const err = new Error('Áudio excede o limite de 5,5 MB das Netlify Functions. Use a captura da aba ao vivo ou anexe localmente.');
      err.code = 'AUDIO_UNAVAILABLE_SERVERLESS';
      err.statusCode = 422;
      throw err;
    }

    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > maxBytes || arrayBuffer.byteLength === 0) {
      const err = new Error('Tamanho do áudio incompatível com limite serverless. Use a captura da aba ao vivo ou anexe localmente.');
      err.code = 'AUDIO_UNAVAILABLE_SERVERLESS';
      err.statusCode = 422;
      throw err;
    }

    return {
      buffer: arrayBuffer,
      mimeType: (format.mimeType || 'audio/mp4').split(';')[0],
    };
  }

  async _resolvePlayerResponse(videoId, watchUrl) {
    for (const client of INNERTUBE_CLIENTS) {
      const data = await this._callInnerTubePlayer(videoId, client);
      if (data && (data.streamingData || data.videoDetails)) {
        const hasAudio = Boolean(this._pickLightweightAudioFormat(data));
        if (hasAudio || !data.playabilityStatus?.status || data.playabilityStatus.status === 'OK') {
          return { playerResponse: data, userAgent: client.userAgent };
        }
      }
    }

    const pageHtml = await this._safeFetchText(watchUrl);
    const htmlPlayer = this._extractPlayerResponse(pageHtml);
    return htmlPlayer ? { playerResponse: htmlPlayer, userAgent: WEB_USER_AGENT } : null;
  }

  async _callInnerTubePlayer(videoId, client) {
    try {
      const res = await this.fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': client.userAgent,
        },
        body: JSON.stringify({
          videoId,
          context: client.context,
          contentCheckOk: true,
          racyCheckOk: true,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async _fetchLrcLibLyrics(rawTitle, rawAuthor, duration) {
    const cleaned = cleanYouTubeTrackQuery(rawTitle, rawAuthor);
    const candidates = [cleaned.query, cleaned.track].filter((q, idx, arr) => q && arr.indexOf(q) === idx);

    for (const q of candidates) {
      const url = `https://lrclib.net/api/search?q=${encodeURIComponent(q)}`;
      const results = await this._safeFetchJson(url);
      if (!Array.isArray(results) || !results.length) continue;

      // Prefer synced lyrics matching closest duration
      const sorted = [...results].sort((a, b) => {
        const syncScore = (x) => (x.syncedLyrics ? 0 : x.plainLyrics ? 1 : 2);
        const sa = syncScore(a);
        const sb = syncScore(b);
        if (sa !== sb) return sa - sb;
        if (duration > 0) {
          return Math.abs((a.duration || duration) - duration) - Math.abs((b.duration || duration) - duration);
        }
        return 0;
      });

      const best = sorted[0];
      if (best?.syncedLyrics) {
        const parsed = parseLrcLyrics(best.syncedLyrics, duration || best.duration || 240);
        if (parsed.length) return { lyrics: parsed, source: 'lrclib-synced' };
      }
      if (best?.plainLyrics) {
        const parsed = distributePlainLyrics(best.plainLyrics, duration || best.duration || 240);
        if (parsed.length) return { lyrics: parsed, source: 'lrclib-plain' };
      }
    }

    return { lyrics: [], source: 'none' };
  }

  async _safeFetchJson(url) {
    try {
      const res = await this.fetch(url, {
        headers: { 'User-Agent': WEB_USER_AGENT },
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
          'User-Agent': WEB_USER_AGENT,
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
