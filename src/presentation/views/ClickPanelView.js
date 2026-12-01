import { MAX_BPM, MIN_BPM } from '../../domain/constants/music.js';
import { byId } from '../utils/dom.js';

export class ClickPanelView {
  constructor({
    onToggleClick,
    onTapTempo,
    onClickModeChange,
    onClickToneChange,
    onPreviewTone,
    onVolumeChange,
    onBpmOrMeterInput,
  }) {
    this.currentEl = byId('current');
    this.bpmInput = byId('bpm');
    this.tapBtn = byId('tap');
    this.meterSelect = byId('meter');
    this.normalBtn = byId('normalClick');
    this.doubleBtn = byId('double');
    this.effectiveEl = byId('effective');
    this.beatEl = byId('beat');
    this.toneSelect = byId('clickTone');
    this.previewBtn = byId('previewTone');
    this.clickBtn = byId('click');
    this.volumeInput = byId('cv');

    this.clickBtn.addEventListener('click', onToggleClick);
    this.tapBtn.addEventListener('click', onTapTempo);
    this.normalBtn.addEventListener('click', () => onClickModeChange(false));
    this.doubleBtn.addEventListener('click', () => onClickModeChange(true));
    this.toneSelect.addEventListener('change', () => onClickToneChange(this.toneSelect.value));
    this.previewBtn.addEventListener('click', () => onPreviewTone(this.toneSelect.value));
    this.volumeInput.addEventListener('input', () => onVolumeChange(Number(this.volumeInput.value)));
    this.bpmInput.addEventListener('input', onBpmOrMeterInput);
    this.meterSelect.addEventListener('change', onBpmOrMeterInput);
  }

  getBpm() {
    return this.bpmInput.value;
  }

  setBpm(value) {
    this.bpmInput.value = value ?? '';
  }

  isBpmValid() {
    const v = Number(this.bpmInput.value);
    return Number.isFinite(v) && v >= MIN_BPM && v <= MAX_BPM;
  }

  getMeter() {
    return this.meterSelect.value;
  }

  setMeter(meter) {
    this.meterSelect.value = meter || '4/4';
  }

  getTone() {
    return this.toneSelect.value;
  }

  setTone(tone) {
    if ([...this.toneSelect.options].some((o) => o.value === tone)) {
      this.toneSelect.value = tone;
    }
  }

  getVolume() {
    return Number(this.volumeInput.value);
  }

  setCurrentTitle(title) {
    this.currentEl.textContent = title;
  }

  setBeatVisual(beatIndex, totalBeats) {
    if (beatIndex < 0) {
      this.beatEl.textContent = '—';
      return;
    }
    this.beatEl.textContent = Array.from({ length: totalBeats }, (_, j) => (j === beatIndex ? '●' : '○')).join('');
  }

  updateEffectiveDisplay({ clickOn, doubled, requestedDouble }) {
    const v = Number(this.bpmInput.value);
    const pending = clickOn && doubled !== requestedDouble;

    for (const [btn, on] of [[this.normalBtn, !requestedDouble], [this.doubleBtn, requestedDouble]]) {
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    }

    const actual = clickOn ? doubled : requestedDouble;
    const compound = this.meterSelect.value.endsWith('/8');
    this.effectiveEl.textContent = this.isBpmValid()
      ? `Click ${actual ? 'dobrado ×2' : 'normal ×1'} · ${(v * (actual ? 2 : 1)).toLocaleString('pt-BR')} BPM${compound ? ' (referência do pulso)' : ''}${pending ? ` → ×${requestedDouble ? 2 : 1} no próximo compasso` : ''}`
      : 'Informe o BPM';
  }

  syncState({ clickOn, busy, switching, hasEditor }) {
    this.clickBtn.textContent = clickOn ? 'Parar click' : 'Iniciar click';
    this.clickBtn.classList.toggle('active', clickOn);
    this.clickBtn.disabled = switching || hasEditor;

    this.meterSelect.disabled = clickOn;
    this.bpmInput.disabled = clickOn;
    this.tapBtn.disabled = clickOn;
    this.previewBtn.disabled = busy || hasEditor;
    if (!clickOn) {
      this.beatEl.textContent = '—';
    }
  }
}
