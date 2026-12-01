import { NOTES } from '../../domain/constants/music.js';

/**
 * Sample-free additive/convolver ambient pad synthesizer with deterministic crossfades.
 */
export class PadEngine {
  /**
   * @param {{ audioContextManager: import('./AudioContextManager.js').AudioContextManager, onAllTailsRetired?: () => void }} deps
   */
  constructor({ audioContextManager, onAllTailsRetired }) {
    this.audio = audioContextManager;
    this.onAllTailsRetired = onAllTailsRetired || (() => {});

    this.active = false;
    this.key = 'C';
    this.scale = 'major';
    this.padTone = 'ambient';
    this.fadeSeconds = 3;

    this.voices = [];
    this.tails = [];
    this.roomImpulse = null;
  }

  isActive() {
    return this.active;
  }

  hasVoices() {
    return this.voices.length > 0;
  }

  getTailCount() {
    return this.tails.length;
  }

  setConfig({ key, scale, padTone, fadeSeconds } = {}) {
    if (key && NOTES.includes(key)) this.key = key;
    if (scale) this.scale = scale;
    if (padTone) this.padTone = padTone;
    if (fadeSeconds !== undefined) {
      this.fadeSeconds = Math.min(10, Math.max(0.5, Number(fadeSeconds) || 3));
    }
  }

  setActive(on, config = {}) {
    this.setConfig(config);
    this.active = Boolean(on);
    this.changePad();
  }

  changePad(config = {}) {
    this.setConfig(config);
    const ctx = this.audio.getContext();
    if (!ctx) return;

    const t = ctx.currentTime;
    const f = this.fadeSeconds;

    for (const v of this.voices) {
      this._retireVoice(v, t, f);
    }
    this.voices = [];

    if (!this.active) return;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.connect(this.audio.padFilter);

    const root = 130.8128 * Math.pow(2, NOTES.indexOf(this.key) / 12);
    const intervals = this.scale === 'neutral'
      ? [0, 7, 12]
      : [0, this.scale === 'minor' ? 3 : 4, 7, 12];
    const os = [];
    const nodes = [];

    const layer = (freq, amp, type, detune, rate, depth) => {
      const o = ctx.createOscillator();
      const a = ctx.createGain();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      a.gain.value = amp;
      o.connect(a).connect(g);
      o.start(t);
      os.push(o);
      nodes.push(a);
      a._ambientAudio = true;

      if (depth) {
        const lfo = ctx.createOscillator();
        const mod = ctx.createGain();
        lfo.frequency.value = rate;
        mod.gain.value = amp * depth;
        lfo.connect(mod).connect(a.gain);
        lfo.start(t);
        os.push(lfo);
        nodes.push(mod);
      }
    };

    if (this.padTone === 'classic') {
      for (const sem of intervals) {
        for (const det of [-5, 5]) {
          layer(root * Math.pow(2, sem / 12), 0.34 / intervals.length, sem === 0 ? 'sine' : 'triangle', det, 0, 0);
        }
      }
    } else if (this.padTone === 'organic') {
      layer(root / 2, 0.075, 'sine', 0, 0.11, 0.12);
      for (const [i, sem] of intervals.entries()) {
        const freq = root * Math.pow(2, sem / 12);
        const w = sem === 0 || sem === 7 ? 1 : 0.72;
        layer(freq, (0.30 * w) / intervals.length, 'sine', -2 - i, 0.09 + i * 0.027, 0.19);
        layer(freq, (0.23 * w) / intervals.length, 'triangle', 3 + i, 0.14 + i * 0.019, 0.20);
        layer(freq * 2, (0.065 * w) / intervals.length, 'sine', -4 + i, 0.21 + i * 0.031, 0.32);
      }
    } else {
      layer(root / 2, 0.045, 'sine', 0, 0.073, 0.16);
      for (const [i, sem] of intervals.entries()) {
        const hz = root * Math.pow(2, sem / 12);
        const w = sem === 0 || sem === 7 ? 1 : 0.65;
        const a = w / intervals.length;
        layer(hz, 0.22 * a, 'sine', -4 - i, 0.079 + i * 0.017, 0.24);
        layer(hz, 0.19 * a, 'triangle', 5 + i, 0.113 + i * 0.029, 0.30);
        layer(hz, 0.075 * a, 'sine', 1 - i, 0.173 + i * 0.021, 0.35);
        layer(hz * 2, 0.045 * a, 'sine', -3 + i, 0.057 + i * 0.033, 0.45);
        layer(hz * 3, 0.012 * a, 'sine', 2 - i, 0.127 + i * 0.019, 0.45);
      }

      const room = ctx.createConvolver();
      const wet = ctx.createGain();
      room.buffer = this._getRoomImpulse(ctx);
      wet.gain.value = 0.28;
      for (const n of nodes.slice()) {
        if (n._ambientAudio) n.connect(room);
      }
      room.connect(wet).connect(g);
      nodes.push(room, wet);
    }

    this.voices.push({
      g,
      os,
      nodes,
      env: { from: 0, to: 1, start: t, end: t + f },
    });
    g.gain.linearRampToValueAtTime(1, t + f);
  }

  testTone() {
    const ctx = this.audio.getContext();
    if (!ctx) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const t = ctx.currentTime;
    o.frequency.value = 261.63;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.30, t + 0.15);
    g.gain.linearRampToValueAtTime(0, t + 1);
    o.connect(g).connect(this.audio.padFilter);
    o.start(t);
    o.stop(t + 1);
    this.voices.push({ g, os: [o], nodes: [] });
    o.onended = () => {
      this.voices = this.voices.filter((v) => v.g !== g);
      g.disconnect();
    };
  }

  panic() {
    this.active = false;
    for (const v of [...this.voices, ...this.tails]) {
      try {
        v.g.disconnect();
        for (const o of v.os) {
          try {
            o.stop();
          } catch {}
          o.disconnect();
        }
        for (const n of v.nodes || []) n.disconnect();
      } catch {}
    }
    this.voices = [];
    this.tails = [];
  }

  _envelope(voice, t) {
    const e = voice.env;
    if (!e) return 1;
    return e.from + (e.to - e.from) * Math.max(0, Math.min(1, (t - e.start) / (e.end - e.start || 0.001)));
  }

  _retireVoice(voice, t, f) {
    const g = voice.g.gain;
    const level = this._envelope(voice, t);
    g.cancelScheduledValues(t);
    g.setValueAtTime(level, t);
    g.linearRampToValueAtTime(0, t + f);
    voice.env = { from: level, to: 0, start: t, end: t + f };
    this.tails.push(voice);

    let remaining = voice.os.length;
    for (const o of voice.os) {
      o.onended = () => {
        o.disconnect();
        remaining -= 1;
        if (remaining === 0) {
          voice.g.disconnect();
          for (const n of voice.nodes || []) n.disconnect();
          this.tails = this.tails.filter((x) => x !== voice);
          if (!this.active && !this.tails.length) {
            this.onAllTailsRetired();
          }
        }
      };
      try {
        o.stop(t + f + 0.05);
      } catch {
        remaining -= 1;
      }
    }
  }

  _getRoomImpulse(ctx) {
    if (this.roomImpulse) return this.roomImpulse;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 2.8);
    this.roomImpulse = ctx.createBuffer(1, len, sr);
    const d = this.roomImpulse.getChannelData(0);
    let low = 0;
    let seed = 78321;
    for (let i = 0; i < len; i++) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const n = seed / 2147483648 - 1;
      low += 0.19 * (n - low);
      const x = i / sr;
      d[i] = low * Math.min(1, x / 0.035) * Math.exp(-x * 2.6);
    }
    return this.roomImpulse;
  }
}
