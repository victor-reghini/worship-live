import { MAX_BPM, MIN_BPM } from '../../domain/constants/music.js';

export class TapTempoUseCase {
  /**
   * @param {{ maxTaps?: number, resetWindowMs?: number }} options
   */
  constructor({ maxTaps = 6, resetWindowMs = 2100 } = {}) {
    this.maxTaps = maxTaps;
    this.resetWindowMs = resetWindowMs;
    this.taps = [];
  }

  /**
   * Registers a tap timestamp (ms) and returns the computed BPM when at least 2 taps exist.
   * @param {number} timestampMs
   * @returns {number|null}
   */
  tap(timestampMs) {
    if (this.taps.length && timestampMs - this.taps[this.taps.length - 1] > this.resetWindowMs) {
      this.taps = [];
    }
    this.taps.push(timestampMs);
    this.taps = this.taps.slice(-this.maxTaps);

    if (this.taps.length < 2) {
      return null;
    }

    const span = this.taps[this.taps.length - 1] - this.taps[0];
    if (span <= 0) return null;

    const raw = Math.round((60000 * (this.taps.length - 1)) / span);
    return Math.min(MAX_BPM, Math.max(MIN_BPM, raw));
  }

  reset() {
    this.taps = [];
  }
}
