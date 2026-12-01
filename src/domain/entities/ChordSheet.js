import { NOTE_ALIASES, NOTES } from '../constants/music.js';

/**
 * Normalizes a note name (e.g., Db -> C#, G# -> Ab) into the canonical 12-note set.
 * @param {string} note
 * @returns {string|null}
 */
export function normalizeNoteName(note) {
  if (typeof note !== 'string') return null;
  const trimmed = note.trim();
  if (NOTES.includes(trimmed)) return trimmed;
  return NOTE_ALIASES[trimmed] ?? null;
}

/**
 * Transposes a single note name by a number of semitones.
 * @param {string} note
 * @param {number} semitones
 * @returns {string}
 */
export function transposeNote(note, semitones) {
  const canonical = normalizeNoteName(note);
  if (!canonical) return note;
  const idx = NOTES.indexOf(canonical);
  const shifted = ((idx + semitones) % 12 + 12) % 12;
  return NOTES[shifted];
}

/**
 * Transposes a chord symbol (including slash bass like "D/F#") by semitones.
 * @param {string} chord
 * @param {number} semitones
 * @returns {string}
 */
export function transposeChord(chord, semitones) {
  if (typeof chord !== 'string' || !chord.trim() || semitones === 0) return chord;
  const parts = chord.trim().split('/');
  const mainMatch = parts[0].match(/^([A-G][#b]?)(.*)$/);
  if (!mainMatch) return chord;

  const transposedRoot = transposeNote(mainMatch[1], semitones);
  const quality = mainMatch[2] ?? '';

  if (parts.length > 1 && parts[1]) {
    const bassMatch = parts[1].match(/^([A-G][#b]?)(.*)$/);
    if (bassMatch) {
      const transposedBass = transposeNote(bassMatch[1], semitones);
      return `${transposedRoot}${quality}/${transposedBass}${bassMatch[2] ?? ''}`;
    }
  }

  return `${transposedRoot}${quality}`;
}

/**
 * Formats seconds as mm:ss.
 * @param {number} seconds
 * @returns {string}
 */
export function formatTimestamp(seconds) {
  const safe = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Aligns detected timed chords against timed lyrics lines, or builds a structured measure grid if lyrics are absent.
 * @param {Array<{ time: number, endTime?: number, chord: string, notes?: string[] }>} chords
 * @param {Array<{ time: number, endTime?: number, text: string }>} timedLyrics
 * @param {{ bpm?: number, meter?: string }} options
 * @returns {Array<{ time: number, endTime: number, chordsLine: string, lyricLine: string, tokens: Array<{ time: number, chord: string, notes: string[], col: number }> }>}
 */
export function alignChordsWithLyrics(chords = [], timedLyrics = [], options = {}) {
  const cleanChords = chords
    .filter((c) => c && c.chord)
    .map((c) => ({
      time: Number(c.time) || 0,
      endTime: Number(c.endTime) || (Number(c.time) || 0) + 2,
      chord: String(c.chord),
      notes: Array.isArray(c.notes) ? c.notes : [],
    }))
    .sort((a, b) => a.time - b.time);

  const cleanLyrics = (timedLyrics || [])
    .filter((l) => l && typeof l.text === 'string' && l.text.trim())
    .map((l) => ({
      time: Number(l.time) || 0,
      endTime: Number(l.endTime) || (Number(l.time) || 0) + 4,
      text: l.text.trim(),
    }))
    .sort((a, b) => a.time - b.time);

  if (!cleanLyrics.length) {
    return buildChordOnlyLines(cleanChords, options);
  }

  const lines = [];
  let cursor = 0;

  // Include intro chords appearing before the first lyric line
  const firstLyricTime = cleanLyrics[0].time;
  const introChords = [];
  while (cursor < cleanChords.length && cleanChords[cursor].time < Math.max(0, firstLyricTime - 0.35)) {
    introChords.push(cleanChords[cursor]);
    cursor += 1;
  }
  if (introChords.length) {
    lines.push(...buildChordOnlyLines(introChords, { ...options, sectionLabel: '[Intro / Instrumental]' }));
  }

  for (let i = 0; i < cleanLyrics.length; i++) {
    const lyric = cleanLyrics[i];
    const nextTime = i + 1 < cleanLyrics.length ? cleanLyrics[i + 1].time : Math.max(lyric.endTime, lyric.time + 6);
    const windowChords = [];

    while (cursor < cleanChords.length && cleanChords[cursor].time < nextTime - 0.2) {
      windowChords.push(cleanChords[cursor]);
      cursor += 1;
    }

    // Carry the active chord at the start of the line if none started right inside the window
    if (!windowChords.length && cleanChords.length) {
      const activeBefore = [...cleanChords].reverse().find((c) => c.time <= lyric.time + 0.15);
      if (activeBefore) {
        windowChords.push({ ...activeBefore, time: lyric.time });
      }
    }

    const duration = Math.max(0.5, nextTime - lyric.time);
    const textLen = Math.max(lyric.text.length, 16);
    const { chordsLine, tokens } = placeChordsOverText(windowChords, lyric.time, duration, textLen);

    lines.push({
      time: lyric.time,
      endTime: nextTime,
      chordsLine,
      lyricLine: lyric.text,
      tokens,
    });
  }

  return lines;
}

function placeChordsOverText(windowChords, lineStart, duration, textLen) {
  let line = '';
  const tokens = [];

  for (const item of windowChords) {
    const ratio = Math.max(0, Math.min(0.95, (item.time - lineStart) / duration));
    let targetCol = Math.round(ratio * textLen);
    if (line.length > 0 && targetCol <= line.length) {
      targetCol = line.length + 2;
    }
    const pad = Math.max(0, targetCol - line.length);
    line += ' '.repeat(pad);
    tokens.push({
      time: item.time,
      chord: item.chord,
      notes: item.notes ?? [],
      col: line.length,
    });
    line += item.chord;
  }

  return { chordsLine: line, tokens };
}

function buildChordOnlyLines(chords, options = {}) {
  if (!chords.length) return [];
  const perLine = 4;
  const lines = [];

  for (let i = 0; i < chords.length; i += perLine) {
    const slice = chords.slice(i, i + perLine);
    const start = slice[0].time;
    const end = slice[slice.length - 1].endTime;
    let line = '';
    const tokens = [];

    for (let j = 0; j < slice.length; j++) {
      const token = slice[j];
      if (j > 0) line += '   ';
      line += '| ';
      tokens.push({
        time: token.time,
        chord: token.chord,
        notes: token.notes ?? [],
        col: line.length,
      });
      line += token.chord.padEnd(5, ' ');
    }
    line += ' |';

    lines.push({
      time: start,
      endTime: end,
      chordsLine: line,
      lyricLine: i === 0 && options.sectionLabel ? options.sectionLabel : '',
      tokens,
    });
  }

  return lines;
}

/**
 * Creates a normalized ChordSheet entity.
 * @param {object} data
 * @returns {object}
 */
export function createChordSheet(data = {}) {
  const key = normalizeNoteName(data.key) ?? 'C';
  const scale = ['major', 'minor', 'neutral'].includes(data.scale) ? data.scale : 'major';
  const bpm = Number(data.bpm) || 70;
  const meter = String(data.meter || '4/4');
  const chords = Array.isArray(data.chords) ? data.chords : [];
  const timedLyrics = Array.isArray(data.timedLyrics) ? data.timedLyrics : [];
  const lines = Array.isArray(data.lines) && data.lines.length
    ? data.lines
    : alignChordsWithLyrics(chords, timedLyrics, { bpm, meter });

  return {
    title: String(data.title || ''),
    key,
    scale,
    bpm,
    meter,
    transposeOffset: Number(data.transposeOffset) || 0,
    chords,
    timedLyrics,
    lines,
    rawText: typeof data.rawText === 'string' && data.rawText.trim()
      ? data.rawText
      : formatChordSheetText({ title: data.title, key, scale, bpm, meter, lines }),
  };
}

/**
 * Transposes an entire ChordSheet by deltaSemitones, returning a new immutable object.
 * @param {object} sheet
 * @param {number} deltaSemitones
 * @returns {object}
 */
export function transposeChordSheet(sheet, deltaSemitones) {
  if (!sheet || !deltaSemitones) return sheet;
  const nextKey = transposeNote(sheet.key || 'C', deltaSemitones);
  const nextChords = (sheet.chords || []).map((c) => ({
    ...c,
    chord: transposeChord(c.chord, deltaSemitones),
    notes: Array.isArray(c.notes) ? c.notes.map((n) => transposeNote(n, deltaSemitones)) : [],
  }));

  const nextLines = (sheet.lines || []).map((line) => {
    if (Array.isArray(line.tokens) && line.tokens.length) {
      let rebuilt = '';
      const nextTokens = [];
      for (const token of line.tokens) {
        const nextChord = transposeChord(token.chord, deltaSemitones);
        const pad = Math.max(rebuilt.length ? 2 : 0, (token.col || 0) - rebuilt.length);
        rebuilt += ' '.repeat(pad);
        nextTokens.push({
          ...token,
          chord: nextChord,
          notes: Array.isArray(token.notes) ? token.notes.map((n) => transposeNote(n, deltaSemitones)) : [],
          col: rebuilt.length,
        });
        rebuilt += nextChord;
      }
      if (line.chordsLine?.includes('|')) {
        rebuilt = `| ${nextTokens.map((t) => t.chord.padEnd(5, ' ')).join('   | ')} |`;
      }
      return {
        ...line,
        chordsLine: rebuilt,
        tokens: nextTokens,
      };
    }
    return {
      ...line,
      chordsLine: transposeLineOfChords(line.chordsLine || '', deltaSemitones),
    };
  });

  const nextSheet = {
    ...sheet,
    key: nextKey,
    transposeOffset: (Number(sheet.transposeOffset) || 0) + deltaSemitones,
    chords: nextChords,
    lines: nextLines,
  };
  nextSheet.rawText = formatChordSheetText(nextSheet);
  return nextSheet;
}

function transposeLineOfChords(line, deltaSemitones) {
  return line.replace(/\b([A-G][#b]?(?:m|maj7|m7|7|sus4|sus2|dim|5)?(?:\/[A-G][#b]?)?)\b/g, (token) =>
    transposeChord(token, deltaSemitones)
  );
}

/**
 * Formats a ChordSheet into readable plain text with chords over lyrics.
 * @param {object} sheet
 * @returns {string}
 */
export function formatChordSheetText(sheet) {
  if (!sheet) return '';
  const scaleSuffix = sheet.scale === 'minor' ? 'm' : sheet.scale === 'neutral' ? ' (5)' : '';
  const header = [
    sheet.title ? `${sheet.title}` : null,
    `Tom: ${sheet.key || 'C'}${scaleSuffix} | Compasso: ${sheet.meter || '4/4'} | BPM: ${sheet.bpm || ''}`,
    '',
  ].filter((x) => x !== null);

  const body = [];
  for (const line of sheet.lines || []) {
    const stamp = `[${formatTimestamp(line.time)}]`;
    if (line.chordsLine) body.push(`${stamp} ${line.chordsLine}`);
    if (line.lyricLine) body.push(`        ${line.lyricLine}`);
    body.push('');
  }

  return [...header, ...body].join('\n').trimEnd();
}

/**
 * Parses manually edited plain-text chord sheet back into lines while preserving metadata.
 * @param {string} rawText
 * @param {object} existingSheet
 * @returns {object}
 */
export function parsePlainTextChordSheet(rawText, existingSheet = {}) {
  const textLines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
  const parsedLines = [];
  const chordLineRegex = /^\s*(?:\[(\d{1,2}):(\d{2})\]\s*)?(.+)$/;
  const isPureChordLine = (str) => {
    const cleaned = str.replace(/\[\d{1,2}:\d{2}\]/g, '').replace(/[|\s]/g, '');
    if (!cleaned) return false;
    const tokens = str.replace(/\[\d{1,2}:\d{2}\]/g, '').replace(/\|/g, ' ').trim().split(/\s+/);
    return tokens.length > 0 && tokens.every((t) => /^[A-G][#b]?(?:m|maj7|m7|7|sus4|sus2|dim|add9|5)?(?:\/[A-G][#b]?)?$/.test(t));
  };

  let lastTime = 0;
  for (let i = 0; i < textLines.length; i++) {
    const raw = textLines[i];
    if (!raw.trim()) continue;
    if (/^Tom:\s*/i.test(raw.trim()) || (i === 0 && existingSheet.title && raw.trim() === existingSheet.title.trim())) {
      continue;
    }

    const match = raw.match(chordLineRegex);
    let time = lastTime;
    let content = raw;
    if (match && match[1] !== undefined) {
      time = Number(match[1]) * 60 + Number(match[2]);
      content = match[3];
      lastTime = time;
    }

    if (isPureChordLine(raw)) {
      const nextRaw = textLines[i + 1];
      let lyricLine = '';
      if (nextRaw && nextRaw.trim() && !isPureChordLine(nextRaw) && !/^\[\d{1,2}:\d{2}\]/.test(nextRaw.trim())) {
        lyricLine = nextRaw.trim();
        i += 1;
      }
      parsedLines.push({
        time,
        endTime: time + 4,
        chordsLine: content.trimEnd(),
        lyricLine,
        tokens: [],
      });
    } else {
      parsedLines.push({
        time,
        endTime: time + 4,
        chordsLine: '',
        lyricLine: content.trim(),
        tokens: [],
      });
    }
    lastTime += 4;
  }

  return {
    ...existingSheet,
    lines: parsedLines.length ? parsedLines : existingSheet.lines || [],
    rawText: String(rawText || ''),
  };
}
