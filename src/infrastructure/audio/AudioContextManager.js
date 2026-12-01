/**
 * Manages the shared Web Audio API AudioContext, routing merger (L/R), pad lowpass filter,
 * and stem bus with soft dynamics compression to prevent clipping when boosting stems.
 */
export class AudioContextManager {
  constructor() {
    this.ctx = null;
    this.clickBus = null;
    this.padBus = null;
    this.stemBus = null;
    this.stemCompressor = null;
    this.padFilter = null;
    this.merger = null;

    this.route = 'L';
    this.stemRoute = 'stereo';
    this.volumes = {
      clickVol: 80,
      padVol: 80,
      brightness: 25,
      stemMasterVol: 100,
    };
    this.stateListeners = new Set();
  }

  isReady() {
    return Boolean(this.ctx);
  }

  getContext() {
    return this.ctx;
  }

  getCurrentTime() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  getSampleRate() {
    return this.ctx ? this.ctx.sampleRate : 44100;
  }

  onStateChange(listener) {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  async ensureReady() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new Ctx();

      this.clickBus = this.ctx.createGain();
      this.padBus = this.ctx.createGain();
      for (const bus of [this.clickBus, this.padBus]) {
        bus.channelCount = 1;
        bus.channelCountMode = 'explicit';
      }

      this.padFilter = this.ctx.createBiquadFilter();
      this.padFilter.type = 'lowpass';
      this.padFilter.Q.value = 0.4;
      this.padFilter.connect(this.padBus);

      this.stemBus = this.ctx.createGain();
      this.stemCompressor = this.ctx.createDynamicsCompressor();
      this.stemCompressor.threshold.value = -8;
      this.stemCompressor.knee.value = 12;
      this.stemCompressor.ratio.value = 3;
      this.stemCompressor.attack.value = 0.005;
      this.stemCompressor.release.value = 0.15;
      this.stemBus.connect(this.stemCompressor);

      this.merger = this.ctx.createChannelMerger(2);
      this.merger.connect(this.ctx.destination);

      this.setRouting(this.route, this.stemRoute);
      this.setVolumes(this.volumes);

      this.ctx.onstatechange = () => {
        for (const fn of this.stateListeners) {
          fn(this.ctx.state);
        }
      };
    }

    await this.ctx.resume();
  }

  /**
   * Routes click to L or R, pad to the opposite mono channel, and stems to stereo or pad channel.
   * @param {'L'|'R'} clickRoute
   * @param {'stereo'|'pad'} stemRoute
   */
  setRouting(clickRoute = 'L', stemRoute = 'stereo') {
    this.route = clickRoute === 'R' ? 'R' : 'L';
    this.stemRoute = stemRoute === 'pad' ? 'pad' : 'stereo';
    if (!this.ctx) return;

    this.clickBus.disconnect();
    this.padBus.disconnect();
    this.stemCompressor.disconnect();

    const clickLeft = this.route === 'L';
    const clickChannel = clickLeft ? 0 : 1;
    const padChannel = clickLeft ? 1 : 0;

    this.clickBus.connect(this.merger, 0, clickChannel);
    this.padBus.connect(this.merger, 0, padChannel);

    if (this.stemRoute === 'pad') {
      // Mono sum into the Pad channel so click stays 100% isolated on stage
      const monoSum = this.ctx.createGain();
      monoSum.channelCount = 1;
      monoSum.channelCountMode = 'explicit';
      this.stemCompressor.connect(monoSum);
      monoSum.connect(this.merger, 0, padChannel);
    } else {
      this.stemCompressor.connect(this.ctx.destination);
    }
  }

  setVolumes({ clickVol, padVol, brightness, stemMasterVol } = {}) {
    this.volumes = {
      clickVol: clickVol ?? this.volumes.clickVol,
      padVol: padVol ?? this.volumes.padVol,
      brightness: brightness ?? this.volumes.brightness,
      stemMasterVol: stemMasterVol ?? this.volumes.stemMasterVol,
    };
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    this.clickBus.gain.setTargetAtTime(Number(this.volumes.clickVol) / 100, now, 0.03);
    this.padBus.gain.setTargetAtTime(Number(this.volumes.padVol) / 100, now, 0.03);
    this.stemBus.gain.setTargetAtTime(Number(this.volumes.stemMasterVol) / 100, now, 0.03);

    const b = Number(this.volumes.brightness);
    const cutoff = 450 + (800 * Math.min(25, b)) / 25 + (750 * Math.max(0, b - 25)) / 75;
    this.padFilter.frequency.setTargetAtTime(cutoff, now, 0.1);
  }

  async decodeAudioData(arrayBuffer) {
    await this.ensureReady();
    // Clone buffer because decodeAudioData detaches the passed ArrayBuffer
    const copy = arrayBuffer.slice(0);
    return this.ctx.decodeAudioData(copy);
  }
}
