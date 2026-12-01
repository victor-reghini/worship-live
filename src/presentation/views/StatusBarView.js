import { byId } from '../utils/dom.js';

export class StatusBarView {
  constructor({ onEnableAudio, onPanicSmooth, onWakeLockToggle, onLoadExamples }) {
    this.enableBtn = byId('enable');
    this.panicBtn = byId('panic');
    this.statusEl = byId('status');
    this.keepScreenInput = byId('keepScreen');
    this.screenStatusEl = byId('screenStatus');
    this.loadExamplesBtn = byId('loadExamples');

    this.enableBtn.addEventListener('click', onEnableAudio);
    this.panicBtn.addEventListener('click', onPanicSmooth);
    this.keepScreenInput.addEventListener('change', () => {
      onWakeLockToggle(this.keepScreenInput.checked);
    });
    if (this.loadExamplesBtn && onLoadExamples) {
      this.loadExamplesBtn.addEventListener('click', onLoadExamples);
    }
  }

  setStatus(message) {
    this.statusEl.textContent = message;
  }

  setAudioReady(ready) {
    this.enableBtn.textContent = ready ? 'Áudio ativo' : 'Ativar áudio';
  }

  setExamplesLocked(locked) {
    if (this.loadExamplesBtn) {
      this.loadExamplesBtn.disabled = Boolean(locked);
    }
  }

  isKeepScreenEnabled() {
    return this.keepScreenInput.checked;
  }

  setScreenLockMessage(message, state) {
    this.screenStatusEl.textContent = message;
    this.screenStatusEl.dataset.state = state;
  }
}
