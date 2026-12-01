import assert from 'node:assert/strict';
import test from 'node:test';
import { ChordSheetUseCases } from '../../src/application/use-cases/ChordSheetUseCases.js';

test('ChordSheetUseCases.clearChordsKeepingLyrics clears old chords while keeping lyrics', () => {
  const uc = new ChordSheetUseCases();
  const song = {
    name: 'Lugar Secreto',
    key: 'C',
    scale: 'major',
    bpm: '68',
    meter: '4/4',
    chordSheet: {
      title: 'Lugar Secreto',
      key: 'C',
      scale: 'major',
      bpm: 68,
      meter: '4/4',
      chords: [{ time: 0, endTime: 4, chord: 'C', notes: ['C', 'E', 'G'] }],
      timedLyrics: [{ time: 2, endTime: 8, text: 'Tu és tudo que eu mais quero' }],
      lines: [],
    },
  };

  const cleared = uc.clearChordsKeepingLyrics(song);
  assert.equal(cleared.chordSheet.chords.length, 0);
  assert.equal(cleared.chordSheet.timedLyrics.length, 1);
  assert.equal(cleared.chordSheet.timedLyrics[0].text, 'Tu és tudo que eu mais quero');
});

test('ChordSheetUseCases.appendLiveChord appends new chords, extends identical chords, and aligns lyrics', () => {
  const uc = new ChordSheetUseCases();
  let song = {
    name: 'Canção ao Vivo',
    key: 'G',
    scale: 'major',
    bpm: '72',
    meter: '4/4',
    chordSheet: {
      title: 'Canção ao Vivo',
      key: 'G',
      scale: 'major',
      bpm: 72,
      meter: '4/4',
      chords: [],
      timedLyrics: [
        { time: 1.0, endTime: 5.0, text: 'Santo és Senhor poderoso Deus' },
      ],
      lines: [],
    },
  };

  const r1 = uc.appendLiveChord(song, { time: 1.2, chord: 'G', notes: ['G', 'B', 'D'] });
  assert.equal(r1.changed, true);
  song = r1.song;
  assert.equal(song.chordSheet.chords.length, 1);
  assert.ok(song.chordSheet.rawText.includes('G'));

  // Repeating identical chord extends endTime without duplicating entry
  const r2 = uc.appendLiveChord(song, { time: 2.0, chord: 'G', notes: ['G', 'B', 'D'] });
  assert.equal(r2.changed, false);
  song = r2.song;
  assert.equal(song.chordSheet.chords.length, 1);
  assert.equal(song.chordSheet.chords[0].endTime, 2.5);

  // Changing chord appends and realigns over lyrics
  const r3 = uc.appendLiveChord(song, { time: 3.5, chord: 'D/F#', notes: ['D', 'F#', 'A'] });
  assert.equal(r3.changed, true);
  song = r3.song;
  assert.equal(song.chordSheet.chords.length, 2);
  assert.equal(song.chordSheet.chords[0].endTime, 3.5);
  assert.ok(song.chordSheet.lines.some((l) => l.chordsLine.includes('D/F#')));
  assert.ok(song.chordSheet.rawText.includes('D/F#'));
});
