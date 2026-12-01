import {
  detectChordFromChroma,
  detectKeyFromChordsAndChroma,
  estimateBpmFromOnsets,
  estimateMeterFromOnsets,
  smoothChordSequence,
} from '../../domain/services/MusicTheoryService.js';
import { FftProcessor } from './FftProcessor.js';

/**
 * Lightweight zero-AI client-side DSP analyzer.
 * Anti-aliased decimation to ~11025 Hz, Constant-Q weighted 2048-point FFT @ 4 fps,
 * and RMS energy flux @ 16 fps for BPM/meter + combined chord/chromagram key inference.
 */
export class BrowserAudioAnalyzer {
  constructor() {
    this.fftSize = 2048;
    this.fft = new FftProcessor(this.fftSize);
  }

  /**
   * Analyzes an AudioBuffer-like object ({ sampleRate, length, numberOfChannels, getChannelData }).
   * @param {AudioBuffer} audioBuffer
   * @returns {Promise<{ key: string, scale: 'major'|'minor', confidence: number, bpm: number, meter: string, chords: Array }>}
   */
  async analyze(audioBuffer) {
    const srcRate = audioBuffer.sampleRate;
    const decimation = Math.max(1, Math.floor(srcRate / 11025));
    const effRate = srcRate / decimation;
    const mono = this._decimateToMono(audioBuffer, decimation);

    // 1. Fast time-domain RMS energy onset envelope @ 16 fps for BPM and meter
    const onsetFps = 16;
    const onsetHop = Math.max(1, Math.floor(effRate / onsetFps));
    const onsets = [];
    let prevRms = 0;

    for (let pos = 0; pos + onsetHop <= mono.length; pos += onsetHop) {
      let sumSq = 0;
      for (let i = 0; i < onsetHop; i++) {
        const v = mono[pos + i];
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / onsetHop);
      onsets.push(Math.max(0, rms - prevRms));
      prevRms = rms;
    }

    const actualOnsetRate = effRate / onsetHop;
    const bpm = estimateBpmFromOnsets(onsets, actualOnsetRate);
    const meter = estimateMeterFromOnsets(onsets, bpm, actualOnsetRate);

    // 2. Chromagram & chord detection @ 4 fps (250ms hop) in [65 Hz, 1600 Hz] with Constant-Q weighting
    const chromaHop = Math.max(1, Math.floor(effRate * 0.25));
    const avgChroma = new Array(12).fill(0);
    const chordFrames = [];

    const binFreq = effRate / this.fftSize;
    const minBin = Math.max(1, Math.floor(65 / binFreq));
    const maxBin = Math.min((this.fftSize >> 1) - 1, Math.ceil(1600 / binFreq));
    const bassMaxBin = Math.min(maxBin, Math.ceil(220 / binFreq));

    const frame = new Float32Array(this.fftSize);
    let stepCounter = 0;

    for (let pos = 0; pos + this.fftSize <= mono.length; pos += chromaHop) {
      frame.set(mono.subarray(pos, pos + this.fftSize));
      const mags = this.fft.computeMagnitude(frame);

      const chroma = new Array(12).fill(0);
      const bassChroma = new Array(12).fill(0);

      for (let bin = minBin; bin <= maxBin; bin++) {
        const mag = mags[bin];
        if (mag <= 1e-6) continue;
        const freq = bin * binFreq;
        const energy = (mag * mag) / freq;
        const midi = Math.round(69 + 12 * Math.log2(freq / 440));
        const pc = ((midi % 12) + 12) % 12;
        chroma[pc] += energy;
        if (bin <= bassMaxBin) {
          bassChroma[pc] += energy;
        }
      }

      const frameEnergy = chroma.reduce((a, b) => a + b, 0);
      if (frameEnergy > 1e-8) {
        for (let i = 0; i < 12; i++) {
          avgChroma[i] += chroma[i] / frameEnergy;
        }
      }

      const timeSec = pos / effRate;
      const detected = detectChordFromChroma(chroma, bassChroma);
      chordFrames.push({
        time: Number(timeSec.toFixed(2)),
        endTime: Number((timeSec + chromaHop / effRate).toFixed(2)),
        chord: detected.chord,
        notes: detected.notes,
      });

      stepCounter += 1;
      if (stepCounter % 80 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    const chords = smoothChordSequence(chordFrames, 2);
    const keyResult = detectKeyFromChordsAndChroma(chords, avgChroma);

    return {
      key: keyResult.key,
      scale: keyResult.scale,
      confidence: keyResult.confidence,
      bpm,
      meter,
      chords,
    };
  }

  _decimateToMono(audioBuffer, decimation) {
    const srcLen = audioBuffer.length;
    const channels = audioBuffer.numberOfChannels;
    const outLen = Math.floor(srcLen / decimation);
    const mono = new Float32Array(outLen);

    const chData = [];
    for (let c = 0; c < channels; c++) {
      chData.push(audioBuffer.getChannelData(c));
    }

    if (decimation === 1) {
      for (let i = 0; i < outLen; i++) {
        let sum = 0;
        for (let c = 0; c < channels; c++) sum += chData[c][i];
        mono[i] = sum / channels;
      }
      return mono;
    }

    // Boxcar block averaging acts as a fast anti-aliasing low-pass filter before downsampling
    const norm = 1 / (decimation * channels);
    for (let i = 0; i < outLen; i++) {
      const start = i * decimation;
      let sum = 0;
      for (let k = 0; k < decimation; k++) {
        const idx = start + k;
        for (let c = 0; c < channels; c++) {
          sum += chData[c][idx];
        }
      }
      mono[i] = sum * norm;
    }
    return mono;
  }
}
