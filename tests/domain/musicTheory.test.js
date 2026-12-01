import assert from 'node:assert/strict';
import test from 'node:test';
import {
  detectChordFromChroma,
  detectKeyFromChromagram,
  estimateBpmFromOnsets,
  estimateMeterFromOnsets,
  smoothChordSequence,
} from '../../src/domain/services/MusicTheoryService.js';

test('detectKeyFromChromagram identifies G major and A minor accurately', () => {
  // G major pitch classes: G(7), A(9), B(11), C(0), D(2), E(4), F#(6)
  const gMajorChroma = [3, 0, 4, 0, 2, 0, 2, 6, 0, 3, 0, 4];
  const gRes = detectKeyFromChromagram(gMajorChroma);
  assert.equal(gRes.key, 'G');
  assert.equal(gRes.scale, 'major');

  // A minor pitch classes: A(9), B(11), C(0), D(2), E(4), F(5), G(7)
  const aMinorChroma = [4, 0, 2, 0, 4, 3, 0, 2, 0, 6, 0, 2];
  const aRes = detectKeyFromChromagram(aMinorChroma);
  assert.equal(aRes.key, 'A');
  assert.equal(aRes.scale, 'minor');
});

test('detectChordFromChroma identifies triads, minor chords, and slash bass chords', () => {
  // C major: C(0), E(4), G(7)
  const cChroma = [10, 0, 0, 0, 8, 0, 0, 9, 0, 0, 0, 0];
  const cDet = detectChordFromChroma(cChroma);
  assert.equal(cDet.chord, 'C');
  assert.deepEqual(cDet.notes, ['C', 'E', 'G']);

  // Cmaj7: C(0), E(4), G(7), B(11)
  const cmaj7Chroma = [10, 0, 0, 0, 8, 0, 0, 8, 0, 0, 0, 7];
  const cmaj7Det = detectChordFromChroma(cmaj7Chroma);
  assert.equal(cmaj7Det.chord, 'Cmaj7');
  assert.deepEqual(cmaj7Det.notes, ['C', 'E', 'G', 'B']);

  // D/F#: D(2), F#(6), A(9) with strong F# in bass
  const dChroma = [0, 0, 9, 0, 0, 0, 8, 0, 0, 8, 0, 0];
  const fSharpBass = [0, 0, 2, 0, 0, 0, 12, 0, 0, 0, 0, 0];
  const slashDet = detectChordFromChroma(dChroma, fSharpBass);
  assert.equal(slashDet.chord, 'D/F#');
  assert.deepEqual(slashDet.notes, ['D', 'F#', 'A']);
});

test('smoothChordSequence suppresses single-frame glitches and merges consecutive chords', () => {
  const frames = [
    { time: 0.0, endTime: 0.5, chord: 'G', notes: ['G', 'B', 'D'] },
    { time: 0.5, endTime: 1.0, chord: 'C', notes: ['C', 'E', 'G'] }, // single glitch
    { time: 1.0, endTime: 1.5, chord: 'G', notes: ['G', 'B', 'D'] },
    { time: 1.5, endTime: 2.0, chord: 'D', notes: ['D', 'F#', 'A'] },
    { time: 2.0, endTime: 2.5, chord: 'D', notes: ['D', 'F#', 'A'] },
  ];
  const smoothed = smoothChordSequence(frames, 2);
  assert.equal(smoothed.length, 2);
  assert.equal(smoothed[0].chord, 'G');
  assert.equal(smoothed[1].chord, 'D');
});

test('estimateBpmFromOnsets and estimateMeterFromOnsets recover 120 BPM 4/4 pulse', () => {
  const frameRate = 8; // 8 fps
  const totalFrames = 8 * 16; // 16s
  const onsets = new Array(totalFrames).fill(0.05);

  // 120 BPM = 2 beats/sec = every 4 frames, strong accent every 4 beats (16 frames)
  for (let i = 0; i < totalFrames; i += 4) {
    const beatInBar = (i / 4) % 4;
    onsets[i] = beatInBar === 0 ? 1.0 : 0.6;
  }

  const bpm = estimateBpmFromOnsets(onsets, frameRate);
  assert.ok(Math.abs(bpm - 120) <= 1, `Expected ~120 BPM, got ${bpm}`);

  const meter = estimateMeterFromOnsets(onsets, bpm, frameRate);
  assert.equal(meter, '4/4');
});
