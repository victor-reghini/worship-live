import {
  alignChordsWithLyrics,
  createChordSheet,
  formatChordSheetText,
  parsePlainTextChordSheet,
  transposeChordSheet,
} from '../../domain/entities/ChordSheet.js';

export class ChordSheetUseCases {
  /**
   * Transposes a song's chord sheet and updates the song metadata.
   * @param {object} song
   * @param {number} semitones
   * @returns {object} updated song copy
   */
  transposeSongSheet(song, semitones) {
    if (!song?.chordSheet) return song;
    const transposed = transposeChordSheet(song.chordSheet, semitones);
    return {
      ...song,
      key: transposed.key,
      scale: transposed.scale,
      chordSheet: transposed,
    };
  }

  /**
   * Saves manually edited chord sheet text back onto the song.
   * @param {object} song
   * @param {string} rawText
   * @returns {object} updated song copy
   */
  saveManualText(song, rawText) {
    const existing = song?.chordSheet || createChordSheet({
      title: song?.name || '',
      key: song?.key || 'C',
      scale: song?.scale || 'major',
      bpm: Number(song?.bpm) || 72,
      meter: song?.meter || '4/4',
    });
    const updatedSheet = parsePlainTextChordSheet(rawText, existing);
    return {
      ...song,
      chordSheet: updatedSheet,
    };
  }

  /**
   * Aligns user-pasted plain lyrics evenly across detected chords in the song's duration.
   * @param {object} song
   * @param {string} lyricsText
   * @returns {object} updated song copy
   */
  alignUserLyrics(song, lyricsText) {
    if (!song?.chordSheet) return song;
    const rawLines = String(lyricsText || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (!rawLines.length) return song;

    const chords = song.chordSheet.chords || [];
    const totalDuration = Number(song.source?.duration)
      || (chords.length ? Math.max(...chords.map((c) => c.endTime || c.time + 2)) : rawLines.length * 4);
    const step = totalDuration / rawLines.length;

    const timedLyrics = rawLines.map((text, idx) => ({
      time: idx * step,
      endTime: (idx + 1) * step,
      text,
    }));

    const lines = alignChordsWithLyrics(chords, timedLyrics, {
      bpm: Number(song.bpm) || 72,
      meter: song.meter || '4/4',
    });

    const nextSheet = createChordSheet({
      ...song.chordSheet,
      timedLyrics,
      lines,
    });
    nextSheet.rawText = formatChordSheetText(nextSheet);

    return {
      ...song,
      chordSheet: nextSheet,
    };
  }

  /**
   * Resets detected chords on a song while keeping its timed lyrics and metadata intact.
   * @param {object} song
   * @returns {object}
   */
  clearChordsKeepingLyrics(song) {
    if (!song) return song;
    const base = song.chordSheet || createChordSheet({
      title: song.name || '',
      key: song.key || 'C',
      scale: song.scale || 'major',
      bpm: Number(song.bpm) || 72,
      meter: song.meter || '4/4',
      timedLyrics: [],
    });

    const nextSheet = createChordSheet({
      ...base,
      title: song.name || base.title,
      key: base.key || song.key || 'C',
      scale: base.scale || song.scale || 'major',
      bpm: Number(song.bpm) || base.bpm || 72,
      meter: song.meter || base.meter || '4/4',
      chords: [],
      timedLyrics: Array.isArray(base.timedLyrics) ? base.timedLyrics : [],
      lines: [],
    });

    return {
      ...song,
      chordSheet: nextSheet,
    };
  }

  /**
   * Appends or extends a detected live chord in the song's chord sheet and realigns lines/rawText.
   * @param {object} song
   * @param {{ time: number, chord: string, notes?: string[] }} entry
   * @returns {{ song: object, changed: boolean }}
   */
  appendLiveChord(song, { time, chord, notes = [] }) {
    if (!song || !chord || chord === 'N.C.') {
      return { song, changed: false };
    }

    const base = song.chordSheet || createChordSheet({
      title: song.name || '',
      key: song.key || 'C',
      scale: song.scale || 'major',
      bpm: Number(song.bpm) || 72,
      meter: song.meter || '4/4',
      timedLyrics: [],
    });

    const t = Math.max(0, Number((Number(time) || 0).toFixed(2)));
    const nextChords = Array.isArray(base.chords) ? base.chords.map((c) => ({ ...c })) : [];
    const last = nextChords[nextChords.length - 1];

    if (last && last.chord === chord) {
      last.endTime = Math.max(Number(last.endTime) || t, Number((t + 0.5).toFixed(2)));
      const nextSheet = {
        ...base,
        chords: nextChords,
      };
      return {
        song: { ...song, chordSheet: nextSheet },
        changed: false,
      };
    }

    if (last) {
      last.endTime = Math.max(Number(last.endTime) || t, t);
    }

    nextChords.push({
      time: t,
      endTime: Number((t + 1.0).toFixed(2)),
      chord: String(chord),
      notes: Array.isArray(notes) ? [...notes] : [],
    });

    const bpm = Number(song.bpm) || base.bpm || 72;
    const meter = song.meter || base.meter || '4/4';
    const timedLyrics = Array.isArray(base.timedLyrics) ? base.timedLyrics : [];
    const lines = alignChordsWithLyrics(nextChords, timedLyrics, { bpm, meter });

    const nextSheet = createChordSheet({
      ...base,
      bpm,
      meter,
      chords: nextChords,
      timedLyrics,
      lines,
    });
    nextSheet.rawText = formatChordSheetText(nextSheet);

    return {
      song: { ...song, chordSheet: nextSheet },
      changed: true,
    };
  }

  /**
   * Updates the detected key and scale on both the song and its chord sheet.
   * @param {object} song
   * @param {{ key: string, scale: 'major'|'minor'|'neutral' }} detected
   * @returns {object}
   */
  updateDetectedKey(song, { key, scale }) {
    if (!song || !key) return song;
    const nextScale = scale || song.scale || 'major';
    const baseSheet = song.chordSheet || createChordSheet({
      title: song.name || '',
      key,
      scale: nextScale,
      bpm: Number(song.bpm) || 72,
      meter: song.meter || '4/4',
    });

    const nextSheet = {
      ...baseSheet,
      key,
      scale: nextScale,
    };
    nextSheet.rawText = formatChordSheetText(nextSheet);

    return {
      ...song,
      key,
      scale: nextScale,
      source: song.source ? { ...song.source, keyPending: false } : song.source,
      chordSheet: nextSheet,
    };
  }

  /**
   * Formats chord sheet as plain text for clipboard or .txt download.
   * @param {object} song
   * @returns {string}
   */
  exportAsText(song) {
    if (!song?.chordSheet) return '';
    return song.chordSheet.rawText || formatChordSheetText(song.chordSheet);
  }
}
