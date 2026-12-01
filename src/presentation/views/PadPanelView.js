import { NOTES } from '../../domain/constants/music.js';
import { byId, createBtn } from '../utils/dom.js';

export class PadPanelView {
  constructor({
    onSelectKey,
    onScaleChange,
    onPadToneChange,
    onTogglePad,
    onVolumeOrBrightnessChange,
  }) {
    this.toneEl = byId('tone');
    this.keysEl = byId('keys');
    this.scaleSelect = byId('scale');
    this.fadeInput = byId('fade');
    this.padToneSelect = byId('padTone');
    this.brightInput = byId('bright');
    this.volumeInput = byId('pv');
    this.padBtn = byId('pad');

    this.currentKey = 'C';
    this._renderKeyButtons(onSelectKey);

    this.scaleSelect.addEventListener('change', () => onScaleChange(this.scaleSelect.value));
    this.padToneSelect.addEventListener('change', () => onPadToneChange(this.padToneSelect.value));
    this.padBtn.addEventListener('click', onTogglePad);
    this.brightInput.addEventListener('input', onVolumeOrBrightnessChange);
    this.volumeInput.addEventListener('input', onVolumeOrBrightnessChange);
  }

  _renderKeyButtons(onSelectKey) {
    this.keysEl.replaceChildren();
    for (const note of NOTES) {
      const btn = createBtn(note, '', () => onSelectKey(note));
      this.keysEl.append(btn);
    }
  }

  getKey() {
    return this.currentKey;
  }

  getScale() {
    return this.scaleSelect.value;
  }

  getPadTone() {
    return this.padToneSelect.value;
  }

  getFadeSeconds() {
    return Math.min(10, Math.max(0.5, Number(this.fadeInput.value) || 3));
  }

  getBrightness() {
    return Number(this.brightInput.value);
  }

  getVolume() {
    return Number(this.volumeInput.value);
  }

  setKeyAndScale(key, scale) {
    if (NOTES.includes(key)) this.currentKey = key;
    if (scale) this.scaleSelect.value = scale;
    this.display();
  }

  display() {
    const scale = this.scaleSelect.value;
    this.toneEl.textContent = this.currentKey + (scale === 'minor' ? 'm' : scale === 'neutral' ? ' (5)' : '');
    this.keysEl.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('active', btn.textContent === this.currentKey);
    });
  }

  syncState({ padOn, switching, hasEditor }) {
    this.padBtn.textContent = padOn ? 'Parar pad (fade)' : 'Iniciar pad';
    this.padBtn.classList.toggle('active', padOn);
    this.padBtn.disabled = switching || hasEditor;
  }
}
