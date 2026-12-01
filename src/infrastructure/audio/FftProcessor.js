/**
 * Pure JavaScript Radix-2 Cooley-Tukey FFT processor for client-side spectral & chroma analysis.
 */
export class FftProcessor {
  constructor(fftSize = 4096) {
    if ((fftSize & (fftSize - 1)) !== 0) {
      throw new Error('fftSize must be a power of 2');
    }
    this.size = fftSize;
    this.hannWindow = new Float32Array(fftSize);
    for (let i = 0; i < fftSize; i++) {
      this.hannWindow[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1)));
    }
    this.bitRev = new Uint32Array(fftSize);
    const bits = Math.log2(fftSize);
    for (let i = 0; i < fftSize; i++) {
      let x = i;
      let y = 0;
      for (let b = 0; b < bits; b++) {
        y = (y << 1) | (x & 1);
        x >>= 1;
      }
      this.bitRev[i] = y;
    }
  }

  /**
   * Computes magnitude spectrum (size / 2) for a windowed real signal slice.
   * @param {Float32Array} frame
   * @returns {Float32Array}
   */
  computeMagnitude(frame) {
    const n = this.size;
    const real = new Float32Array(n);
    const imag = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const r = this.bitRev[i];
      real[r] = (frame[i] || 0) * this.hannWindow[i];
    }

    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1;
      const angleStep = (-2 * Math.PI) / size;
      const wStepR = Math.cos(angleStep);
      const wStepI = Math.sin(angleStep);

      for (let i = 0; i < n; i += size) {
        let wr = 1;
        let wi = 0;
        for (let j = 0; j < half; j++) {
          const evenIdx = i + j;
          const oddIdx = evenIdx + half;
          const tr = wr * real[oddIdx] - wi * imag[oddIdx];
          const ti = wr * imag[oddIdx] + wi * real[oddIdx];
          real[oddIdx] = real[evenIdx] - tr;
          imag[oddIdx] = imag[evenIdx] - ti;
          real[evenIdx] += tr;
          imag[evenIdx] += ti;

          const nextWr = wr * wStepR - wi * wStepI;
          wi = wr * wStepI + wi * wStepR;
          wr = nextWr;
        }
      }
    }

    const mags = new Float32Array(n >> 1);
    for (let i = 0; i < mags.length; i++) {
      mags[i] = Math.hypot(real[i], imag[i]);
    }
    return mags;
  }
}
