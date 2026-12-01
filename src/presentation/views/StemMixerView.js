import { STEM_DEFINITIONS } from '../../domain/constants/music.js';
import { formatTimestamp } from '../../domain/entities/ChordSheet.js';
import { byId, createBtn, createEl } from '../utils/dom.js';

export class StemMixerView {
  constructor({
    onPlayPause,
    onStop,
    onSeek,
    onToggleLoop,
    onMasterVolChange,
    onStemVolumeChange,
    onToggleMute,
    onToggleSolo,
    onResetMix,
    onLoadLocalAudio,
    onStartLiveCapture,
    onStopLiveCapture,
  }) {
    this.panel = byId('stemMixerPanel');
    this.engineInfoEl = byId('stemEngineInfo');
    this.noAudioBox = byId('stemNoAudioBox');
    this.transportBar = byId('stemTransportBar');
    this.syncCheckbox = byId('syncStemsWithPlay');
    this.resetBtn = byId('resetStemMix');
    this.playPauseBtn = byId('stemPlayPause');
    this.stopBtn = byId('stemStop');
    this.stopLiveBtn = byId('stemStopLive');
    this.loopBtn = byId('stemLoop');
    this.seekInput = byId('stemSeek');
    this.timeEl = byId('stemTime');
    this.masterVolInput = byId('stemMasterVol');
    this.gridEl = byId('stemsGrid');

    this.callbacks = {
      onSeek,
      onStemVolumeChange,
      onToggleMute,
      onToggleSolo,
    };

    this.seeking = false;
    this.strips = new Map();

    this.playPauseBtn.addEventListener('click', onPlayPause);
    this.stopBtn.addEventListener('click', onStop);
    this.stopLiveBtn.addEventListener('click', onStopLiveCapture);
    this.loopBtn.addEventListener('click', onToggleLoop);
    this.resetBtn.addEventListener('click', onResetMix);
    this.masterVolInput.addEventListener('input', () => onMasterVolChange(Number(this.masterVolInput.value)));

    byId('stemLoadLocalAudio')?.addEventListener('click', onLoadLocalAudio);
    byId('stemLiveTabCapture')?.addEventListener('click', onStartLiveCapture);

    this.seekInput.addEventListener('pointerdown', () => {
      this.seeking = true;
    });
    this.seekInput.addEventListener('pointerup', () => {
      this.seeking = false;
      this.callbacks.onSeek(Number(this.seekInput.value));
    });
    this.seekInput.addEventListener('change', () => {
      this.seeking = false;
      this.callbacks.onSeek(Number(this.seekInput.value));
    });

    this._buildStrips();
  }

  isSyncWithPlayEnabled() {
    return this.syncCheckbox.checked;
  }

  getMasterVolume() {
    return Number(this.masterVolInput.value);
  }

  _buildStrips() {
    this.gridEl.replaceChildren();
    this.strips.clear();

    for (const def of STEM_DEFINITIONS) {
      const strip = createEl('div', { className: 'stem-strip', dataset: { stem: def.id } });

      const nameEl = createEl('span', { className: 'stem-name', text: def.label });
      nameEl.style.borderLeft = `3px solid ${def.color}`;
      nameEl.style.paddingLeft = '6px';

      const valEl = createEl('span', { className: 'stem-value', text: '100%' });
      const header = createEl('div', { className: 'stem-header' }, nameEl, valEl);

      const meterFill = createEl('div', { className: 'stem-meter-fill' });
      const meter = createEl('div', { className: 'stem-meter' }, meterFill);

      const fader = createEl('input', {
        type: 'range',
        className: 'stem-fader',
        attrs: {
          min: 0,
          max: 150,
          value: 100,
          'aria-label': `Volume ${def.label}`,
        },
      });
      fader.addEventListener('input', () => {
        const pct = Number(fader.value);
        valEl.textContent = `${pct}%`;
        this.callbacks.onStemVolumeChange(def.id, pct / 100);
      });

      const muteBtn = createBtn('M', 'mute', () => this.callbacks.onToggleMute(def.id), {
        title: `Silenciar ${def.label}`,
        'aria-label': `Mute ${def.label}`,
      });
      const soloBtn = createBtn('S', 'solo', () => this.callbacks.onToggleSolo(def.id), {
        title: `Solar ${def.label}`,
        'aria-label': `Solo ${def.label}`,
      });

      const actions = createEl('div', { className: 'stem-actions' }, muteBtn, soloBtn);
      strip.append(header, meter, fader, actions);
      this.gridEl.append(strip);

      this.strips.set(def.id, { strip, valEl, meterFill, fader, muteBtn, soloBtn });
    }
  }

  render({ visible, hasAudio, liveCapture, playing, loop, duration, currentTime, channels }) {
    this.panel.hidden = !visible;
    if (!visible) return;

    const showPrompt = !hasAudio && !liveCapture;
    this.noAudioBox.hidden = !showPrompt;
    this.transportBar.hidden = showPrompt;
    this.gridEl.hidden = showPrompt;

    if (liveCapture) {
      this.engineInfoEl.textContent = 'Captura ao vivo ativa • separando 6 instrumentos da aba em tempo real (0% a 150%)';
    } else if (hasAudio) {
      this.engineInfoEl.textContent = 'Zero IA • 1 único buffer roteado em 6 faixas DSP ao vivo (0% minimizar a 150% acentuar)';
    } else {
      this.engineInfoEl.textContent = 'Anexe o áudio da música ou capture a aba do YouTube ao vivo para separar os instrumentos';
    }

    this.playPauseBtn.hidden = liveCapture;
    this.stopBtn.hidden = liveCapture;
    this.loopBtn.hidden = liveCapture;
    this.seekInput.hidden = liveCapture;
    this.timeEl.hidden = liveCapture;
    this.stopLiveBtn.hidden = !liveCapture;

    this.playPauseBtn.textContent = playing ? '⏸ Pausar faixas' : '▶ Tocar faixas';
    this.playPauseBtn.classList.toggle('active', playing);
    this.loopBtn.classList.toggle('active', loop);
    this.loopBtn.setAttribute('aria-pressed', String(loop));

    this.seekInput.max = String(Math.max(1, duration));
    if (!this.seeking) {
      this.seekInput.value = String(currentTime);
    }
    this.timeEl.textContent = `${formatTimestamp(currentTime)} / ${formatTimestamp(duration)}`;

    for (const ch of channels) {
      const ui = this.strips.get(ch.id);
      if (!ui) continue;
      ui.strip.hidden = !ch.available;
      ui.strip.classList.toggle('muted', ch.muted);
      ui.strip.classList.toggle('soloed', ch.solo);
      ui.muteBtn.classList.toggle('active', ch.muted);
      ui.soloBtn.classList.toggle('active', ch.solo);

      const pct = Math.round(ch.volume * 100);
      ui.fader.value = String(pct);
      ui.valEl.textContent = `${pct}%`;
    }
  }

  updateLiveProgress({ currentTime, duration, levels, liveCapture = false }) {
    if (this.panel.hidden) return;
    if (!liveCapture) {
      if (!this.seeking) {
        this.seekInput.value = String(currentTime);
      }
      this.timeEl.textContent = `${formatTimestamp(currentTime)} / ${formatTimestamp(duration)}`;
    }

    for (const [id, ui] of this.strips.entries()) {
      const lvl = Math.max(0, Math.min(1, levels?.[id] || 0));
      ui.meterFill.style.width = `${Math.round(lvl * 100)}%`;
    }
  }
}
