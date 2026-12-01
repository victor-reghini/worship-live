import assert from 'node:assert/strict';
import test from 'node:test';
import { BrowserAudioAnalyzer } from '../../src/infrastructure/audio/BrowserAudioAnalyzer.js';

function synthProgressionBuffer(chords) {
  const sampleRate = 22050;
  const durationSec = 8; // 4 chords x 2 seconds each at 120 BPM (4 beats per bar = 2s/bar)
  const length = sampleRate * durationSec;
  const data = new Float32Array(length);

  // Add percussive beat pulses at 120 BPM (every 0.5s), accented on bar downbeats (every 2.0s)
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const barIdx = Math.min(3, Math.floor(t / 2));
    const freqs = chords[barIdx];

    let harmonic = 0;
    for (let k = 0; k < freqs.length; k++) {
      harmonic += Math.sin(2 * Math.PI * freqs[k] * t) * (k === 0 ? 0.35 : 0.2);
    }

    const beatPos = t % 0.5;
    const isDownbeat = (t % 2.0) < 0.5;
    const pulseEnv = beatPos < 0.06 ? Math.exp(-beatPos * 55) * (isDownbeat ? 0.9 : 0.5) : 0;

    data[i] = harmonic * 0.4 + pulseEnv * Math.sin(2 * Math.PI * 90 * beatPos);
  }

  return {
    sampleRate,
    length,
    numberOfChannels: 1,
    getChannelData: () => data,
  };
}

test('BrowserAudioAnalyzer detects C major key, BPM, meter, and chord progression quickly with zero AI', async () => {
  const analyzer = new BrowserAudioAnalyzer();
  const buffer = synthProgressionBuffer([
    [130.81, 261.63, 329.63, 392.00], // C
    [196.00, 293.66, 392.00, 493.88], // G
    [110.00, 220.00, 261.63, 329.63], // Am
    [174.61, 261.63, 349.23, 440.00], // F
  ]);

  const t0 = performance.now();
  const result = await analyzer.analyze(buffer);
  const elapsedMs = performance.now() - t0;

  assert.ok(elapsedMs < 1000, `Expected analysis < 1000ms, took ${elapsedMs.toFixed(1)}ms`);
  assert.equal(result.key, 'C');
  assert.equal(result.scale, 'major');
  assert.ok(Math.abs(result.bpm - 120) <= 2, `Expected ~120 BPM, got ${result.bpm}`);
  assert.equal(result.meter, '4/4');

  const detectedSymbols = result.chords.map((c) => c.chord);
  assert.ok(detectedSymbols.includes('C'), `Expected C in ${detectedSymbols}`);
  assert.ok(detectedSymbols.includes('G'), `Expected G in ${detectedSymbols}`);
  assert.ok(detectedSymbols.includes('Am'), `Expected Am in ${detectedSymbols}`);
  assert.ok(detectedSymbols.includes('F'), `Expected F in ${detectedSymbols}`);
});

test('BrowserAudioAnalyzer detects G major progression (G, C, Em, D) accurately', async () => {
  const analyzer = new BrowserAudioAnalyzer();
  const buffer = synthProgressionBuffer([
    [98.00, 196.00, 246.94, 293.66], // G
    [130.81, 261.63, 329.63, 392.00], // C
    [82.41, 164.81, 196.00, 246.94], // Em
    [146.83, 293.66, 369.99, 440.00], // D
  ]);

  const result = await analyzer.analyze(buffer);
  assert.equal(result.key, 'G');
  assert.equal(result.scale, 'major');

  const detectedSymbols = result.chords.map((c) => c.chord);
  assert.ok(detectedSymbols.includes('G'), `Expected G in ${detectedSymbols}`);
  assert.ok(detectedSymbols.includes('C'), `Expected C in ${detectedSymbols}`);
  assert.ok(detectedSymbols.includes('Em'), `Expected Em in ${detectedSymbols}`);
  assert.ok(detectedSymbols.includes('D'), `Expected D in ${detectedSymbols}`);
});
