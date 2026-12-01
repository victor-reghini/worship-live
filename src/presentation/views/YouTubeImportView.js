import { byId } from '../utils/dom.js';

export class YouTubeImportView {
  constructor({ onImportYouTube, onImportLocalFile, onCheckCapabilities }) {
    this.panel = byId('youtubeImportPanel');
    this.closeBtn = byId('closeImportPanel');
    this.capBanner = byId('importCapabilityBanner');
    this.tabYoutube = byId('tabYoutube');
    this.tabLocal = byId('tabLocalFile');
    this.ytForm = byId('youtubeImportForm');
    this.ytUrlInput = byId('ytUrl');
    this.ytSubmitBtn = byId('ytSubmit');
    this.localPanel = byId('localFilePanel');
    this.localFileInput = byId('localAudioFile');
    this.localSubmitBtn = byId('localAudioSubmit');

    this.optPad = byId('optImportPad');
    this.optStems = byId('optImportStems');
    this.optChordSheet = byId('optImportChordSheet');

    this.progressBox = byId('importProgressBox');
    this.progressFill = byId('importProgressFill');
    this.progressText = byId('importProgressText');
    this.errorBox = byId('importError');

    this.onCheckCapabilities = onCheckCapabilities;
    this.busy = false;

    this.closeBtn.addEventListener('click', () => this.hide());
    this.tabYoutube.addEventListener('click', () => this._switchTab('youtube'));
    this.tabLocal.addEventListener('click', () => this._switchTab('local'));

    this.ytForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (this.busy) return;
      const url = this.ytUrlInput.value.trim();
      if (!url) {
        this.showError('Cole um link válido do YouTube.');
        return;
      }
      await this._runImport(() => onImportYouTube(url, this.getOptions(), (p) => this.setProgress(p)));
    });

    this.localSubmitBtn.addEventListener('click', async () => {
      if (this.busy) return;
      const file = this.localFileInput.files?.[0];
      if (!file) {
        this.showError('Selecione um arquivo de áudio (MP3, WAV, M4A ou OGG).');
        return;
      }
      await this._runImport(() => onImportLocalFile(file, this.getOptions(), (p) => this.setProgress(p)));
    });
  }

  getOptions() {
    return {
      importPad: this.optPad.checked,
      importStems: this.optStems.checked,
      importChordSheet: this.optChordSheet.checked,
    };
  }

  async open() {
    this.panel.hidden = false;
    this.errorBox.hidden = true;
    this.panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    this.ytUrlInput.focus();
    await this.refreshCapabilities();
  }

  hide() {
    if (this.busy) return;
    this.panel.hidden = true;
  }

  async refreshCapabilities() {
    this.capBanner.textContent = 'Verificando recursos…';
    this.capBanner.classList.remove('warn');
    const caps = await this.onCheckCapabilities();
    if (!caps.backendOnline) {
      this.capBanner.textContent = caps.reason || 'Servidor offline. Use "Arquivo local (Offline DSP)" ou publique no Netlify / execute "npm start".';
      this.capBanner.classList.add('warn');
      return;
    }

    this.capBanner.textContent = 'Zero IA • DSP em tempo real • Pronto para Netlify (metadados/legendas YouTube + áudio leve ou anexo local)';
  }

  _switchTab(tab) {
    const isYt = tab === 'youtube';
    this.tabYoutube.classList.toggle('active', isYt);
    this.tabYoutube.setAttribute('aria-selected', String(isYt));
    this.tabLocal.classList.toggle('active', !isYt);
    this.tabLocal.setAttribute('aria-selected', String(!isYt));
    this.ytForm.hidden = !isYt;
    this.localPanel.hidden = isYt;
    this.errorBox.hidden = true;
  }

  async _runImport(fn) {
    this.busy = true;
    this._syncBusy();
    this.errorBox.hidden = true;
    this.progressBox.hidden = false;
    this.setProgress({ percent: 5, message: 'Iniciando…' });

    try {
      await fn();
      this.ytUrlInput.value = '';
      this.localFileInput.value = '';
      this.progressBox.hidden = true;
      this.panel.hidden = true;
    } catch (err) {
      this.showError(err.message || 'Erro ao importar faixa.');
    } finally {
      this.busy = false;
      this._syncBusy();
    }
  }

  setProgress({ percent = 0, message = '' }) {
    this.progressBox.hidden = false;
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    this.progressFill.style.width = `${clamped}%`;
    this.progressText.textContent = `${clamped}% — ${message}`;
  }

  showError(message) {
    this.errorBox.textContent = message;
    this.errorBox.hidden = false;
  }

  _syncBusy() {
    this.ytSubmitBtn.disabled = this.busy;
    this.localSubmitBtn.disabled = this.busy;
    this.closeBtn.disabled = this.busy;
  }
}
