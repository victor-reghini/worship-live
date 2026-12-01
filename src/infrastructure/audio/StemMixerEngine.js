import { STEM_DEFINITIONS } from '../../domain/constants/music.js';

/**
 * Zero-copy real-time 6-stem multitrack player.
 * Stores ONE single AudioBuffer per track and splits it in real time through native C++
 * Web Audio Mid/Side + BiquadFilter buses, eliminating ~250MB of WAV copies per song.
 */
export class StemMixerEngine {
  /**
   * @param {{ audioContextManager: import('./AudioContextManager.js').AudioContextManager, onEnded?: () => void }} deps
   */
  constructor({ audioContextManager, onEnded }) {
    this.audio = audioContextManager;
    this.onEnded = onEnded || (() => {});

    this.trackBuffer = null;
    this.activeSource = null;
    this.inputGain = null;
    this.splitter = null;
    this.midBus = null;
    this.sideBus = null;
    this.isMonoGraph = false;

    this.channels = new Map();
    this.playing = false;
    this.loop = false;
    this.duration = 0;
    this.offset = 0;
    this.startedAtCtxTime = 0;
    this.playGeneration = 0;

    for (const def of STEM_DEFINITIONS) {
      this.channels.set(def.id, {
        id: def.id,
        label: def.label,
        volume: 1.0,
        muted: false,
        solo: false,
        gainNode: null,
        analyser: null,
        meterData: null,
      });
    }
  }

  hasStems() {
    return Boolean(this.trackBuffer);
  }

  isPlaying() {
    return this.playing;
  }

  getDuration() {
    return this.duration;
  }

  getCurrentTime() {
    if (!this.playing || !this.audio.isReady()) {
      return this.offset;
    }
    const elapsed = Math.max(0, this.audio.getCurrentTime() - this.startedAtCtxTime);
    const pos = this.offset + elapsed;
    if (this.duration > 0 && this.loop) {
      return pos % this.duration;
    }
    return Math.min(this.duration, pos);
  }

  getChannelStates() {
    const available = this.hasStems();
    return Array.from(this.channels.values()).map((c) => ({
      id: c.id,
      label: c.label,
      available,
      volume: c.volume,
      muted: c.muted,
      solo: c.solo,
    }));
  }

  /**
   * Loads a single AudioBuffer to be split in real time across the 6 instrument strips.
   * @param {AudioBuffer} audioBuffer
   */
  loadTrackBuffer(audioBuffer) {
    this.stop();
    this.trackBuffer = audioBuffer || null;
    this.duration = audioBuffer ? audioBuffer.duration : 0;
    this.offset = 0;
  }

  clear() {
    this.stop();
    this.trackBuffer = null;
    this.duration = 0;
    this.offset = 0;
  }

  setLoop(enabled) {
    this.loop = Boolean(enabled);
    if (this.activeSource) {
      this.activeSource.loop = this.loop;
    }
  }

  setVolume(stemId, normalizedGain) {
    const ch = this.channels.get(stemId);
    if (!ch) return;
    ch.volume = Math.max(0, Math.min(1.5, Number(normalizedGain)));
    this._applyGains();
  }

  toggleMute(stemId) {
    const ch = this.channels.get(stemId);
    if (!ch) return;
    ch.muted = !ch.muted;
    this._applyGains();
  }

  toggleSolo(stemId) {
    const ch = this.channels.get(stemId);
    if (!ch) return;
    ch.solo = !ch.solo;
    this._applyGains();
  }

  resetMix() {
    for (const ch of this.channels.values()) {
      ch.volume = 1.0;
      ch.muted = false;
      ch.solo = false;
    }
    this._applyGains();
  }

  play(startOffset = null) {
    if (!this.trackBuffer || !this.audio.isReady()) return;
    const ctx = this.audio.getContext();

    if (startOffset !== null) {
      this.offset = Math.max(0, Math.min(this.duration, Number(startOffset) || 0));
    } else if (this.duration > 0 && this.offset >= this.duration - 0.05) {
      this.offset = 0;
    }

    this._stopSourceOnly();
    const mono = this.trackBuffer.numberOfChannels < 2;
    this._ensureDspGraph(ctx, mono);
    this._applyGains();

    const gen = ++this.playGeneration;
    const startAt = ctx.currentTime + 0.03;
    this.startedAtCtxTime = startAt;
    this.playing = true;

    const src = ctx.createBufferSource();
    src.buffer = this.trackBuffer;
    src.loop = this.loop;
    src.connect(this.inputGain);

    const safeOffset = Math.min(this.offset, Math.max(0, this.trackBuffer.duration - 0.01));
    src.start(startAt, safeOffset);
    this.activeSource = src;

    src.onended = () => {
      if (gen !== this.playGeneration || this.loop || !this.playing) return;
      this.playing = false;
      this.offset = 0;
      this.activeSource = null;
      this.onEnded();
    };
  }

  pause() {
    if (!this.playing) return;
    this.offset = this.getCurrentTime();
    this.playing = false;
    this.playGeneration += 1;
    this._stopSourceOnly();
  }

  stop() {
    this.playing = false;
    this.playGeneration += 1;
    this.offset = 0;
    this._stopSourceOnly();
  }

  seek(seconds) {
    const clamped = Math.max(0, Math.min(this.duration, Number(seconds) || 0));
    const wasPlaying = this.playing;
    this.offset = clamped;
    if (wasPlaying) {
      this.play(clamped);
    }
  }

  /**
   * Returns instantaneous RMS meter levels (0..1) per stem id for UI VU meters.
   * @returns {Record<string, number>}
   */
  getLevels() {
    const levels = {};
    for (const [id, ch] of this.channels.entries()) {
      if (!this.playing || !ch.analyser || !ch.meterData) {
        levels[id] = 0;
        continue;
      }
      ch.analyser.getByteTimeDomainData(ch.meterData);
      let sumSq = 0;
      for (let i = 0; i < ch.meterData.length; i++) {
        const norm = (ch.meterData[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / ch.meterData.length);
      levels[id] = Math.min(1, rms * 2.4);
    }
    return levels;
  }

  _ensureDspGraph(ctx, mono) {
    if (this.inputGain && this.isMonoGraph === mono) return;

    this._teardownDspGraph();
    this.isMonoGraph = mono;

    this.inputGain = ctx.createGain();
    this.midBus = ctx.createGain();
    this.sideBus = ctx.createGain();

    if (mono) {
      // Safe mono fallback so vocals/guitar/other remain audible on mono files
      this.inputGain.connect(this.midBus);
      const monoSide = ctx.createGain();
      monoSide.gain.value = 0.7;
      this.inputGain.connect(monoSide);
      monoSide.connect(this.sideBus);
    } else {
      this.splitter = ctx.createChannelSplitter(2);
      this.inputGain.connect(this.splitter);

      const midL = ctx.createGain();
      const midR = ctx.createGain();
      midL.gain.value = 0.5;
      midR.gain.value = 0.5;
      this.splitter.connect(midL, 0);
      this.splitter.connect(midR, 1);
      midL.connect(this.midBus);
      midR.connect(this.midBus);

      const sideL = ctx.createGain();
      const sideR = ctx.createGain();
      sideL.gain.value = 0.5;
      sideR.gain.value = -0.5;
      this.splitter.connect(sideL, 0);
      this.splitter.connect(sideR, 1);
      sideL.connect(this.sideBus);
      sideR.connect(this.sideBus);
    }

    for (const ch of this.channels.values()) {
      ch.gainNode = ctx.createGain();
      ch.analyser = ctx.createAnalyser();
      ch.analyser.fftSize = 256;
      ch.meterData = new Uint8Array(ch.analyser.frequencyBinCount);
      ch.gainNode.connect(ch.analyser);
      ch.analyser.connect(this.audio.stemBus);
    }

    // 1. Bass: 2x cascaded lowpass @ 180 Hz
    const bassLp1 = ctx.createBiquadFilter();
    bassLp1.type = 'lowpass';
    bassLp1.frequency.value = 180;
    bassLp1.Q.value = 0.7;
    const bassLp2 = ctx.createBiquadFilter();
    bassLp2.type = 'lowpass';
    bassLp2.frequency.value = 180;
    bassLp2.Q.value = 0.7;
    this.inputGain.connect(bassLp1).connect(bassLp2).connect(this.channels.get('bass').gainNode);

    // 2. Drums: kick punch (95 Hz) + crisp snare/hi-hat transient band (3.2k–9.5k)
    const kickBp = ctx.createBiquadFilter();
    kickBp.type = 'bandpass';
    kickBp.frequency.value = 95;
    kickBp.Q.value = 1.4;
    const hatHp = ctx.createBiquadFilter();
    hatHp.type = 'highpass';
    hatHp.frequency.value = 3200;
    const hatLp = ctx.createBiquadFilter();
    hatLp.type = 'lowpass';
    hatLp.frequency.value = 9500;
    const drumsGain = this.channels.get('drums').gainNode;
    this.inputGain.connect(kickBp).connect(drumsGain);
    this.inputGain.connect(hatHp).connect(hatLp).connect(drumsGain);

    // 3. Vocals: Mid channel 280 Hz - 3800 Hz
    const voxHp = ctx.createBiquadFilter();
    voxHp.type = 'highpass';
    voxHp.frequency.value = 280;
    const voxLp = ctx.createBiquadFilter();
    voxLp.type = 'lowpass';
    voxLp.frequency.value = 3800;
    this.midBus.connect(voxHp).connect(voxLp).connect(this.channels.get('vocals').gainNode);

    // 4. Guitar / Violão: Side channel 220 Hz - 4600 Hz
    const gtrHp = ctx.createBiquadFilter();
    gtrHp.type = 'highpass';
    gtrHp.frequency.value = 220;
    const gtrLp = ctx.createBiquadFilter();
    gtrLp.type = 'lowpass';
    gtrLp.frequency.value = 4600;
    this.sideBus.connect(gtrHp).connect(gtrLp).connect(this.channels.get('guitar').gainNode);

    // 5. Piano / Teclado: Warm midrange bandpass @ 750 Hz
    const keysBp = ctx.createBiquadFilter();
    keysBp.type = 'bandpass';
    keysBp.frequency.value = 750;
    keysBp.Q.value = 0.55;
    this.inputGain.connect(keysBp).connect(this.channels.get('piano').gainNode);

    // 6. Other / Ambiente: Side highpass > 4200 Hz
    const othHp = ctx.createBiquadFilter();
    othHp.type = 'highpass';
    othHp.frequency.value = 4200;
    this.sideBus.connect(othHp).connect(this.channels.get('other').gainNode);
  }

  _teardownDspGraph() {
    for (const ch of this.channels.values()) {
      try { ch.gainNode?.disconnect(); } catch {}
      try { ch.analyser?.disconnect(); } catch {}
      ch.gainNode = null;
      ch.analyser = null;
      ch.meterData = null;
    }
    try { this.inputGain?.disconnect(); } catch {}
    try { this.splitter?.disconnect(); } catch {}
    try { this.midBus?.disconnect(); } catch {}
    try { this.sideBus?.disconnect(); } catch {}
    this.inputGain = null;
    this.splitter = null;
    this.midBus = null;
    this.sideBus = null;
  }

  _applyGains() {
    const ctx = this.audio.getContext();
    const anySolo = Array.from(this.channels.values()).some((c) => c.solo);

    for (const ch of this.channels.values()) {
      if (!ch.gainNode || !ctx) continue;
      const audible = !ch.muted && (!anySolo || ch.solo);
      const targetGain = audible ? ch.volume : 0;
      ch.gainNode.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.02);
    }
  }

  _stopSourceOnly() {
    if (this.activeSource) {
      this.activeSource.onended = null;
      try {
        this.activeSource.stop();
      } catch {}
      try {
        this.activeSource.disconnect();
      } catch {}
      this.activeSource = null;
    }
  }
}
