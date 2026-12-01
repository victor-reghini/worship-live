const YOUTUBE_HOST_RE = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)$/i;

const NOTE_MAP = {
  C: 'C', 'C#': 'C#', DB: 'C#', D: 'D', 'D#': 'Eb', EB: 'Eb',
  E: 'E', F: 'F', 'F#': 'F#', GB: 'F#', G: 'G', 'G#': 'Ab', AB: 'Ab',
  A: 'A', 'A#': 'Bb', BB: 'Bb', B: 'B',
};

/**
 * Validates a YouTube URL and extracts its canonical videoId.
 * Rejects non-HTTP(S) schemes and untrusted hosts to prevent injection/SSRF.
 * @param {string} rawUrl
 * @returns {{ valid: boolean, videoId?: string, normalizedUrl?: string, error?: string }}
 */
export function validateYouTubeUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || rawUrl.length > 512) {
    return { valid: false, error: 'URL do YouTube inválida.' };
  }

  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: 'Formato de URL inválido.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Apenas URLs HTTP/HTTPS do YouTube são permitidas.' };
  }

  if (!YOUTUBE_HOST_RE.test(parsed.hostname)) {
    return { valid: false, error: 'Informe um link oficial do YouTube (youtube.com ou youtu.be).' };
  }

  let videoId = null;
  if (parsed.hostname.toLowerCase().includes('youtu.be')) {
    videoId = parsed.pathname.replace(/^\/+/, '').split('/')[0];
  } else if (parsed.pathname === '/watch') {
    videoId = parsed.searchParams.get('v');
  } else if (parsed.pathname.startsWith('/shorts/') || parsed.pathname.startsWith('/live/')) {
    videoId = parsed.pathname.split('/')[2];
  }

  if (!videoId || !/^[A-Za-z0-9_-]{6,20}$/.test(videoId)) {
    return { valid: false, error: 'Não foi possível identificar o ID do vídeo do YouTube.' };
  }

  return {
    valid: true,
    videoId,
    normalizedUrl: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

/**
 * Pure regex extractor for musical hints (key, scale, BPM, meter) in worship video titles/descriptions.
 * @param {string} text
 * @returns {{ key: string|null, scale: 'major'|'minor'|null, bpm: number|null, meter: string|null }}
 */
export function extractMusicalHintsFromText(text) {
  const input = String(text || '');
  const hints = { key: null, scale: null, bpm: null, meter: null };

  const bpmMatch = input.match(/\b(\d{2,3}(?:\.\d+)?)\s*bpm\b/i) || input.match(/\bbpm\s*[:\-]?\s*(\d{2,3}(?:\.\d+)?)\b/i);
  if (bpmMatch) {
    const val = Number(bpmMatch[1]);
    if (Number.isFinite(val) && val >= 30 && val <= 250) {
      hints.bpm = val;
    }
  }

  const meterMatch = input.match(/\b(12\/8|6\/8|4\/4|3\/4|2\/4)\b/);
  if (meterMatch) {
    hints.meter = meterMatch[1];
  }

  const keyMatch = input.match(/(?:tom|key|tonalidade)\s*[:\-]?\s*([A-G][#b]?)(m|min|menor)?\b/i)
    || input.match(/[\[(|]\s*([A-G][#b]?)(m)?\s*[\])|]/);
  if (keyMatch) {
    const rawNote = keyMatch[1].toUpperCase();
    const mapped = NOTE_MAP[rawNote] || null;
    if (mapped) {
      hints.key = mapped;
      hints.scale = keyMatch[2] ? 'minor' : 'major';
    }
  }

  return hints;
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

/**
 * Parses YouTube captions in either XML timedtext or JSON3 format into timed lyric lines.
 * @param {string} rawPayload
 * @param {'xml'|'json3'} format
 * @returns {Array<{ time: number, endTime: number, text: string }>}
 */
export function parseYouTubeCaptions(rawPayload, format = 'xml') {
  if (!rawPayload || typeof rawPayload !== 'string') return [];
  const entries = [];

  if (format === 'json3') {
    try {
      const data = JSON.parse(rawPayload);
      for (const ev of data?.events || []) {
        if (!Array.isArray(ev.segs)) continue;
        const text = ev.segs.map((s) => s.utf8 || '').join('').replace(/\s+/g, ' ').trim();
        if (!text) continue;
        const start = Number(ev.tStartMs || 0) / 1000;
        const dur = Number(ev.dDurationMs || 3000) / 1000;
        if (!entries.length || entries[entries.length - 1].text !== text) {
          entries.push({
            time: Number(start.toFixed(2)),
            endTime: Number((start + dur).toFixed(2)),
            text,
          });
        }
      }
      return entries;
    } catch {
      return [];
    }
  }

  // XML timedtext: <text start="12.34" dur="3.21">...</text>
  const tagRe = /<text\s+[^>]*start="([\d.]+)"(?:[^>]*dur="([\d.]+)")?[^>]*>([\s\S]*?)<\/text>/gi;
  let match;
  while ((match = tagRe.exec(rawPayload)) !== null) {
    const start = Number(match[1]) || 0;
    const dur = Number(match[2]) || 3.5;
    const text = decodeHtmlEntities(match[3].replace(/<[^>]+>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    if (!entries.length || entries[entries.length - 1].text !== text) {
      entries.push({
        time: Number(start.toFixed(2)),
        endTime: Number((start + dur).toFixed(2)),
        text,
      });
    }
  }

  return entries;
}
