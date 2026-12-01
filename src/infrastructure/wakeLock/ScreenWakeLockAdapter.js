/**
 * Screen Wake Lock adapter independent from the audio engine.
 */
export class ScreenWakeLockAdapter {
  constructor({ isEnabled, onMessage }) {
    this.isEnabled = isEnabled || (() => true);
    this.onMessage = onMessage || (() => {});
    this.lock = null;
    this.pending = false;
    this.epoch = 0;
  }

  async release() {
    this.epoch += 1;
    const current = this.lock;
    this.lock = null;
    if (current && !current.released) {
      try {
        await current.release();
      } catch {}
    }
  }

  async acquire() {
    if (!this.isEnabled()) {
      this.onMessage('Proteção desativada', 'idle');
      return;
    }
    if (!window.isSecureContext || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') {
      this.onMessage('Indisponível neste navegador — ajuste o bloqueio de tela do aparelho.', 'warning');
      return;
    }
    if (document.hidden || this.pending) return;
    if (this.lock && !this.lock.released) {
      this.onMessage('Tela protegida contra bloqueio automático', 'active');
      return;
    }

    this.pending = true;
    const epoch = this.epoch;
    this.onMessage('Solicitando proteção da tela…', 'idle');

    try {
      const lock = await navigator.wakeLock.request('screen');
      if (epoch !== this.epoch || document.hidden || !this.isEnabled()) {
        await lock.release();
        return;
      }
      this.lock = lock;
      lock.addEventListener('release', () => {
        if (this.lock !== lock) return;
        this.lock = null;
        if (this.isEnabled()) {
          this.onMessage('Proteção liberada pelo sistema — toque na tela para tentar novamente.', 'warning');
        }
      }, { once: true });
      this.onMessage('Tela protegida contra bloqueio automático', 'active');
    } catch {
      if (epoch === this.epoch && this.isEnabled()) {
        this.onMessage('Proteção não concedida — toque na tela ou ajuste o bloqueio do aparelho.', 'warning');
      }
    } finally {
      this.pending = false;
      if (epoch !== this.epoch && !document.hidden && this.isEnabled()) {
        void this.acquire();
      }
    }
  }
}
