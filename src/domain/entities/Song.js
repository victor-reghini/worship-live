import { DEFAULT_SONGS, MAX_BPM, METERS, MIN_BPM, NOTES, SCALES } from '../constants/music.js';

/**
 * Generates a deterministic or random song identifier when none is provided.
 * @returns {string}
 */
export function generateSongId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `song-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Validates whether a song object satisfies all core Worship Live constraints.
 * Backward compatible with v1.1 plain song objects.
 * @param {unknown} song
 * @returns {boolean}
 */
export function isValidSong(song) {
  if (!song || typeof song !== 'object') return false;
  if (typeof song.name !== 'string') return false;
  const trimmedName = song.name.trim();
  if (!trimmedName || trimmedName.length > 160) return false;
  if (!NOTES.includes(song.key)) return false;
  if (!SCALES.includes(song.scale)) return false;
  const bpm = Number(song.bpm);
  if (!Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) return false;
  if (!METERS.includes(song.meter)) return false;
  return true;
}

/**
 * Creates a normalized Song entity preserving optional rich fields (stems, chordSheet, source).
 * @param {object} data
 * @returns {object}
 */
export function createSong(data) {
  const normalized = {
    name: String(data?.name ?? '').trim(),
    key: NOTES.includes(data?.key) ? data.key : 'C',
    scale: SCALES.includes(data?.scale) ? data.scale : 'major',
    bpm: String(data?.bpm ?? '70'),
    meter: METERS.includes(data?.meter) ? data.meter : '4/4',
  };

  if (data?.id) normalized.id = String(data.id);
  if (data?.source && typeof data.source === 'object') normalized.source = { ...data.source };
  if (Array.isArray(data?.stems)) normalized.stems = data.stems.map((s) => ({ ...s }));
  if (data?.chordSheet && typeof data.chordSheet === 'object') normalized.chordSheet = { ...data.chordSheet };
  if (data?.separationEngine) normalized.separationEngine = String(data.separationEngine);

  return normalized;
}

/**
 * Formats a concise display label for key + mode, e.g. "Bm", "C (5)", "Bb".
 * @param {{ key: string, scale: string }} song
 * @returns {string}
 */
export function formatSongKeyLabel(song) {
  if (!song) return '';
  if (song.scale === 'minor') return `${song.key}m`;
  if (song.scale === 'neutral') return `${song.key} (5)`;
  return song.key;
}

/**
 * Returns a fresh copy of the default songs list.
 * @returns {Array<object>}
 */
export function getDefaultSongs() {
  return DEFAULT_SONGS.map((song) => createSong(song));
}
