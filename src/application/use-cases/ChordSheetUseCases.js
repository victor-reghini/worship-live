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
   * Formats chord sheet as plain text for clipboard or .txt download.
   * @param {object} song
   * @returns {string}
   */
  exportAsText(song) {
    if (!song?.chordSheet) return '';
    return song.chordSheet.rawText || formatChordSheetText(song.chordSheet);
  }
}
