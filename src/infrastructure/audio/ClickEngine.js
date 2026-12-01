/**
 * High-precision Web Audio metronome engine using a 25ms lookahead timer and 150ms scheduling horizon.
 * Supports 5 synthesized timbres and normal (x1) / doubled (x2) beat subdivisions.
 */
export class ClickEngine {
  /**
   * @param {{ audioContextManager: import('./AudioContextManager.js').AudioContextManager, onLateStop?: () => void }} deps
   */
  constructor({ audioContextManager, onLateStop }) {
    this.audio = audioContextManager;
    this.onLateStop = onLateStop || (() => {});

    this.active = false;
    this.doubled = true;
    this.requestedDouble = true;
    this.bpm = 72;
    this.meter = '4/4';
    this.tone = 'digital';

    this.noiseBuffer = null;
    this.clickGroup = null;
    this.clicks = [];
    this.visualQueue = [];
    this.nextTime = 0;
    this.stepIndex = 0;
    this.timerId = null;
  }

  isActive() {
    return this.active;
  }

  isDoubled() {
    return this.doubled;
  }

  getRequestedDouble() {
    return this.requestedDouble;
  }

  setRequestedDouble(value) {
    this.requestedDouble = Boolean(value);
    if (!this.active) {
      this.doubled = this.requestedDouble;
    }
  }

  setTone(tone) {
    this.tone = tone;
  }

  popVisualBeats(currentTime) {
    const ready = [];
    while (this.visualQueue.length && this.visualQueue[0][0] <= currentTime) {
      ready.push(this.visualQueue.shift());
    }
    return ready;
  }

  start({ bpm, meter, tone, ramp = 0 }) {
    const ctx = this.audio.getContext();
    if (!ctx) return;

    this.bpm = Number(bpm);
    this.meter = meter || '4/4';
    if (tone) this.tone = tone;

    this.clickGroup = ctx.createGain();
    this.clickGroup.connect(this.audio.clickBus);
    if (ramp) {
      this.clickGroup.gain.setValueAtTime(0, ctx.currentTime);
      this.clickGroup.gain.linearRampToValueAtTime(1, ctx.currentTime + ramp);
    }

    this.active = true;
    this.doubled = this.requestedDouble;
    this.stepIndex = 0;
    this.nextTime = ctx.currentTime + 0.06;
    this.timerId = setInterval(() => this._schedule(), 25);
    this._schedule();
  }

  stop() {
    this.active = false;
    this.doubled = this.requestedDouble;
    clearInterval(this.timerId);
    this.timerId = null;

    for (const osc of this.clicks) {
      try {
        osc.stop();
      } catch {}
    }
    this.clicks = [];
    if (this.clickGroup) {
      this.clickGroup.disconnect();
      this.clickGroup = null;
    }
    this.visualQueue = [];
  }

  async fadeStop() {
    if (!this.active) return;
    const ctx = this.audio.getContext();
    const group = this.clickGroup;
    if (ctx && group) {
      const t = ctx.currentTime;
      group.gain.cancelScheduledValues(t);
      group.gain.setTargetAtTime(0, t, 0.045);
    }
    await new Promise((r) => setTimeout(r, 180));
  }

  async fadeLingeringClicks() {
    const ctx = this.audio.getContext();
    if (!ctx || !this.clicks.length) return;
    const t = ctx.currentTime;
    this.audio.clickBus.gain.cancelScheduledValues(t);
    this.audio.clickBus.gain.setTargetAtTime(0, t, 0.035);
    await new Promise((r) => setTimeout(r, 180));
  }

  previewTone(tone, startAt) {
    const t = startAt ?? this.audio.getCurrentTime() + 0.03;
    this._tick(t, true, false, tone);
    this._tick(t + 0.35, false, false, tone);
    this._tick(t + 0.7, false, true, tone);
    this._tick(t + 1.05, false, false, tone);
  }

  testSingleTick(tone) {
    const t = this.audio.getCurrentTime() + 0.02;
    this._tick(t, true, false, tone);
  }

  _schedule() {
    if (!this.active) return;
    const ctx = this.audio.getContext();
    const [numerator, denominator] = this.meter.split('/').map(Number);
    const compound = denominator === 8;
    const step = 60 / this.bpm / (compound ? 3 : 1) / 2;

    if (this.nextTime < ctx.currentTime - 0.05) {
      this.stop();
      this.onLateStop();
      return;
    }

    while (this.nextTime < ctx.currentTime + 0.15) {
      if (this.stepIndex === 0 && this.doubled !== this.requestedDouble) {
        this.doubled = this.requestedDouble;
      }
      const extra = this.stepIndex % 2 !== 0;
      const beat = Math.floor(this.stepIndex / 2);
      if (!extra || this.doubled) {
        this._tick(this.nextTime, this.stepIndex === 0, extra || (compound && beat % 3 !== 0), this.tone);
        if (!extra) {
          this.visualQueue.push([this.nextTime, beat, numerator]);
        }
      }
      this.stepIndex = (this.stepIndex + 1) % (numerator * 2);
      this.nextTime += step;
    }
  }

  _tick(time, accent, sub = false, style = this.tone) {
    const ctx = this.audio.getContext();
    if (!ctx) return;

    const level = sub ? 0.20 : accent ? 0.8 : 0.5;
    const targetBus = this.clickGroup || this.audio.clickBus;

    const voice = (freq, amp, dur, type = 'sine', isNoise = false) => {
      const osc = isNoise ? ctx.createBufferSource() : ctx.createOscillator();
      const gain = ctx.createGain();
      let filterNode;

      if (isNoise) {
        if (!this.noiseBuffer) {
          this.noiseBuffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.1), ctx.sampleRate);
          const data = this.noiseBuffer.getChannelData(0);
          for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        }
        osc.buffer = this.noiseBuffer;
        filterNode = ctx.createBiquadFilter();
        filterNode.type = 'bandpass';
        filterNode.frequency.value = freq;
        filterNode.Q.value = 0.8;
        osc.connect(filterNode).connect(gain);
      } else {
        osc.type = type;
        osc.frequency.value = freq;
        osc.connect(gain);
      }

      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(level * amp, time + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.001, time + dur);
      gain.connect(targetBus);
      osc.start(time);
      osc.stop(time + dur + 0.005);

      this.clicks.push(osc);
      osc.onended = () => {
        this.clicks = this.clicks.filter((x) => x !== osc);
        osc.disconnect();
        gain.disconnect();
        if (filterNode) filterNode.disconnect();
      };
    };

    if (style === 'wood') {
      const f = accent ? 1700 : sub ? 1000 : 1250;
      voice(f, 0.65, 0.033);
      voice(f * 1.57, 0.22, 0.017);
      voice(2500, 0.12, 0.012, 'sine', true);
    } else if (style === 'rim') {
      voice(accent ? 2350 : 1650, 0.65, 0.028, 'sine', true);
      voice(accent ? 1050 : 780, 0.24, 0.022);
      voice(3100, 0.11, 0.012);
    } else if (style === 'cow') {
      const f = accent ? 790 : sub ? 480 : 620;
      voice(f, 0.40, 0.065, 'square');
      voice(f * 1.48, 0.25, 0.048, 'square');
    } else if (style === 'soft') {
      voice(accent ? 1100 : sub ? 500 : 750, 0.65, 0.038);
    } else {
      voice(accent ? 1500 : sub ? 700 : 1050, 1, 0.055);
    }
  }
}
