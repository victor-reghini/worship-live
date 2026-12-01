import assert from 'node:assert/strict';
import test from 'node:test';
import {
  alignChordsWithLyrics,
  createChordSheet,
  formatChordSheetText,
  parsePlainTextChordSheet,
  transposeChord,
  transposeChordSheet,
} from '../../src/domain/entities/ChordSheet.js';

test('transposeChord handles sharps, flats, qualities, and slash basses', () => {
  assert.equal(transposeChord('C', 2), 'D');
  assert.equal(transposeChord('D/F#', 2), 'E/Ab');
  assert.equal(transposeChord('Em7', -2), 'Dm7');
  assert.equal(transposeChord('Bb', 1), 'B');
});

test('alignChordsWithLyrics aligns chords over timed lyrics lines', () => {
  const chords = [
    { time: 0.0, endTime: 2.0, chord: 'G', notes: ['G', 'B', 'D'] },
    { time: 4.0, endTime: 6.0, chord: 'D/F#', notes: ['D', 'F#', 'A'] },
    { time: 6.0, endTime: 8.0, chord: 'Em7', notes: ['E', 'G', 'B', 'D'] },
  ];
  const lyrics = [
    { time: 4.0, endTime: 8.0, text: 'Santo és Senhor poderoso Deus' },
  ];
  const lines = alignChordsWithLyrics(chords, lyrics);
  assert.equal(lines.length, 2); // Intro + 1 lyric line
  assert.ok(lines[0].chordsLine.includes('G'));
  assert.ok(lines[1].chordsLine.includes('D/F#'));
  assert.ok(lines[1].chordsLine.includes('Em7'));
  assert.equal(lines[1].lyricLine, 'Santo és Senhor poderoso Deus');
});

test('transposeChordSheet updates key, chords, lines, and rawText', () => {
  const sheet = createChordSheet({
    title: 'Teste',
    key: 'G',
    scale: 'major',
    bpm: 72,
    meter: '4/4',
    chords: [
      { time: 0, endTime: 2, chord: 'G', notes: ['G', 'B', 'D'] },
      { time: 2, endTime: 4, chord: 'C', notes: ['C', 'E', 'G'] },
    ],
  });

  const up2 = transposeChordSheet(sheet, 2);
  assert.equal(up2.key, 'A');
  assert.equal(up2.chords[0].chord, 'A');
  assert.equal(up2.chords[1].chord, 'D');
  assert.ok(up2.rawText.includes('Tom: A'));

  const text = formatChordSheetText(up2);
  const parsed = parsePlainTextChordSheet(text, up2);
  assert.ok(parsed.lines.length >= 1);
});
