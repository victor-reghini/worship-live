const YOUTUBE_HOST_RE = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)$/i;

const NOTE_MAP = {
  C: 'C', 'C#': 'C#', DB: 'C#', D: 'D', 'D#': 'Eb', EB: 'Eb',
  E: 'E', F: 'F', 'F#': 'F#', GB: 'F#', G: 'G', 'G#': 'Ab', AB: 'Ab',
  A: 'A', 'A#': 'Bb', BB: 'Bb', B: 'B',
  DO: 'C', 'DÓ': 'C', RE: 'D', 'RÉ': 'D', MI: 'E',
  FA: 'F', 'FÁ': 'F', SOL: 'G', LA: 'A', 'LÁ': 'A', SI: 'B',
};

const SOLFEGE_NOTES_RE = '(?:d[oó]|r[eé]|mi|f[aá]|sol|l[aá]|si)';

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

  const keyMatch = input.match(/(?:tom|key|tonalidade)\s*(?:de|:|-)?\s*([A-G][#b]?)(m|min|menor)?(?![a-záéíóúâêôãõç\w])/i)
    || input.match(/[\[(|]\s*([A-G][#b]?)(m)?\s*[\])|]/);
  if (keyMatch) {
    const rawNote = keyMatch[1].toUpperCase();
    const mapped = NOTE_MAP[rawNote] || null;
    if (mapped) {
      hints.key = mapped;
      hints.scale = keyMatch[2] ? 'minor' : 'major';
    }
  } else {
    const ptRe = new RegExp(`(?:tom\\s*(?:de|:|-)?|\\bem)\\s+(${SOLFEGE_NOTES_RE})\\s*(#|sustenido|b|bemol)?\\s*(m|min|menor|maior)?(?![a-záéíóúâêôãõç\\w])`, 'i');
    const ptMatch = input.match(ptRe);
    if (ptMatch) {
      const baseNote = NOTE_MAP[ptMatch[1].toUpperCase()];
      if (baseNote) {
        let acc = '';
        if (ptMatch[2]) acc = /#|sustenido/i.test(ptMatch[2]) ? '#' : 'b';
        const combinedKey = acc ? NOTE_MAP[`${baseNote}${acc}`.toUpperCase()] || baseNote : baseNote;
        hints.key = combinedKey;
        hints.scale = ptMatch[3] && /^m(in|enor)?$/i.test(ptMatch[3]) ? 'minor' : 'major';
      }
    }
  }

  return hints;
}

/**
 * Cleans YouTube video title and channel author into a clean lyrics search query.
 * @param {string} rawTitle
 * @param {string} rawAuthor
 * @returns {{ artist: string, track: string, query: string }}
 */
export function cleanYouTubeTrackQuery(rawTitle, rawAuthor = '') {
  let cleaned = String(rawTitle || '')
    .replace(/\([^)]*(?:ao vivo|live|official|clipe|video|audio|lyric|letra|visualizer|hd|4k|session|acústico|acustico)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*(?:ao vivo|live|official|clipe|video|audio|lyric|letra|visualizer|hd|4k|session)[^\]]*\]/gi, ' ')
    .replace(/\b(?:feat\.?|ft\.?|part\.?)\s+[^-|–]+/gi, ' ')
    .replace(/\|.*$/, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const cleanAuthor = String(rawAuthor || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/\b(VEVO|Oficial|Official|Music)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  let artist = cleanAuthor;
  let track = cleaned;

  const dashParts = cleaned.split(/\s+[-–—]\s+/);
  if (dashParts.length >= 2 && dashParts[0].trim() && dashParts[1].trim()) {
    artist = dashParts[0].trim();
    track = dashParts.slice(1).join(' ').trim();
  }

  const query = [artist, track].filter(Boolean).join(' ').trim();
  return { artist, track, query };
}

/**
 * Parses synchronized LRC lyrics (`[mm:ss.xx] line`) into timed lyric entries.
 * @param {string} lrcText
 * @param {number} fallbackDuration
 * @returns {Array<{ time: number, endTime: number, text: string }>}
 */
export function parseLrcLyrics(lrcText, fallbackDuration = 240) {
  if (!lrcText || typeof lrcText !== 'string') return [];
  const entries = [];
  const lineRe = /^\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/;

  for (const rawLine of lrcText.replace(/\r\n/g, '\n').split('\n')) {
    const m = rawLine.trim().match(lineRe);
    if (!m) continue;
    const mins = Number(m[1]);
    const secs = Number(m[2]);
    const frac = m[3] ? Number(`0.${m[3]}`) : 0;
    const text = m[4].trim();
    if (!text) continue;

    const time = Number((mins * 60 + secs + frac).toFixed(2));
    entries.push({ time, endTime: time + 4, text });
  }

  entries.sort((a, b) => a.time - b.time);
  for (let i = 0; i < entries.length; i++) {
    entries[i].endTime = i + 1 < entries.length
      ? Math.max(entries[i].time + 0.5, entries[i + 1].time)
      : Math.max(entries[i].time + 4, Number(fallbackDuration) || entries[i].time + 4);
  }
  return entries;
}

/**
 * Distributes plain lyrics lines evenly across song duration.
 * @param {string} plainText
 * @param {number} duration
 * @returns {Array<{ time: number, endTime: number, text: string }>}
 */
export function distributePlainLyrics(plainText, duration = 240) {
  if (!plainText || typeof plainText !== 'string') return [];
  const lines = plainText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^\[.*\]$/.test(l));

  if (!lines.length) return [];
  const totalDur = Math.max(lines.length * 3, Number(duration) || lines.length * 4);
  const step = totalDur / lines.length;

  return lines.map((text, idx) => ({
    time: Number((idx * step).toFixed(2)),
    endTime: Number(((idx + 1) * step).toFixed(2)),
    text,
  }));
}

/**
 * Extracts lyrics block from a YouTube video description when marked by Letra/Lyrics headers.
 * @param {string} description
 * @param {number} duration
 * @returns {Array<{ time: number, endTime: number, text: string }>}
 */
export function extractLyricsFromDescription(description, duration = 240) {
  if (!description || typeof description !== 'string') return [];
  const norm = description.replace(/\r\n/g, '\n');
  const marker = norm.match(/(?:^|\n)\s*(?:letra|lyrics)\s*:?\s*\n([\s\S]+)/i);
  if (!marker) return [];

  const lines = [];
  for (const raw of marker[1].split('\n')) {
    const line = raw.trim();
    if (!line) {
      if (lines.length >= 6) continue;
      continue;
    }
    if (/^(?:https?:\/\/|#|inscreva|siga|instagram|facebook|spotify|ficha técnica|produção|composição)/i.test(line)) {
      break;
    }
    lines.push(line);
    if (lines.length >= 120) break;
  }

  if (lines.length < 4) return [];
  return distributePlainLyrics(lines.join('\n'), duration);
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
