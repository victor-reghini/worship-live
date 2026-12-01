import { MAX_BPM, MIN_BPM } from '../../domain/constants/music.js';
import { isAudioBusy, isEditLocked } from '../../domain/entities/PlaybackState.js';

/**
 * Coordinates stage-safe playback across ClickEngine, PadEngine, StemMixerEngine, and WakeLock.
 */
export class PlaybackUseCases {
  constructor({
    audioContextManager,
    clickEngine,
    padEngine,
    stemMixerEngine,
    wakeLock,
    onStateChange,
    onStatus,
  }) {
    this.audio = audioContextManager;
    this.click = clickEngine;
    this.pad = padEngine;
    this.stems = stemMixerEngine;
    this.wakeLock = wakeLock;
    this.onStateChange = onStateChange || (() => {});
    this.onStatus = onStatus || (() => {});

    this.liveIndex = -1;
    this.switching = false;
    this.smoothStopping = false;
    this.generation = 0;
    this.testUntil = 0;
  }

  isBpmValid(bpm) {
    const n = Number(bpm);
    return Number.isFinite(n) && n >= MIN_BPM && n <= MAX_BPM;
  }

  isEditLocked() {
    return isEditLocked({
      clickOn: this.click.isActive(),
      padOn: this.pad.isActive(),
      switching: this.switching,
      tailCount: this.pad.getTailCount(),
    });
  }

  isAudioBusy() {
    const now = this.audio.isReady() ? this.audio.getCurrentTime() : 0;
    return isAudioBusy({
      clickOn: this.click.isActive(),
      padOn: this.pad.isActive(),
      tailCount: this.pad.getTailCount(),
      isTesting: this.audio.isReady() && now < this.testUntil,
    });
  }

  async enableAudio() {
    void this.wakeLock?.acquire?.();
    await this.audio.ensureReady();
    this.onStatus('Áudio ativo');
    this.onStateChange();
  }

  async toggleClick({ bpm, meter, tone, selectedIndex }) {
    await this.enableAudio();
    if (this.click.isActive()) {
      this.click.stop();
    } else {
      if (!this.isBpmValid(bpm)) {
        this.onStatus('Informe BPM entre 30 e 250');
        return;
      }
      this.click.start({ bpm: Number(bpm), meter, tone, ramp: 0 });
    }
    this.liveIndex = selectedIndex;
    this.onStateChange();
  }

  async togglePad({ key, scale, padTone, fadeSeconds, selectedIndex }) {
    await this.enableAudio();
    const nextOn = !this.pad.isActive();
    this.pad.setActive(nextOn, { key, scale, padTone, fadeSeconds });
    this.liveIndex = selectedIndex;
    this.onStatus(nextOn ? 'Pad entrando / ativo' : 'Pad em fade-out');
    this.onStateChange();
  }

  async playSong(index, song, { padTone, fadeSeconds, clickTone, syncStems = false, onSelectSong }) {
    if (this.switching) return;
    const token = ++this.generation;
    this.switching = true;
    this.onStateChange();

    try {
      await this.enableAudio();
      if (token !== this.generation) return;

      const stopping = this.liveIndex === index && (this.click.isActive() || this.pad.isActive());
      if (stopping && this.pad.isActive()) {
        this.pad.setActive(false, { key: song.key, scale: song.scale, padTone, fadeSeconds });
      }
      if (stopping && this.stems?.isPlaying?.()) {
        this.stems.stop();
      }
      await this.click.fadeStop();
      if (token !== this.generation) return;
      this.click.stop();

      if (stopping) {
        this.liveIndex = -1;
        this.onStatus('Música encerrada — pad em fade-out');
        return;
      }

      const wasPad = this.pad.isActive();
      onSelectSong(index);
      this.liveIndex = index;
      if (!wasPad) {
        this.pad.setActive(true, { key: song.key, scale: song.scale, padTone, fadeSeconds });
      }
      this.click.start({ bpm: Number(song.bpm), meter: song.meter, tone: clickTone, ramp: 0.18 });
      if (syncStems && this.stems?.hasStems?.()) {
        this.stems.play(0);
      }
      this.onStatus(`Em reprodução: ${song.name}`);
    } catch (err) {
      this.onStatus(err.message || 'Erro ao reproduzir');
    } finally {
      if (token === this.generation) {
        this.switching = false;
        this.onStateChange();
      }
    }
  }

  async startBothSpontaneous({ selectedIndex, bpm, meter, clickTone, key, scale, padTone, fadeSeconds }) {
    if (selectedIndex >= 0 || this.switching || !this.isBpmValid(bpm)) return;
    await this.enableAudio();
    if (selectedIndex >= 0 || this.switching) return;

    if (!this.pad.isActive()) {
      this.pad.setActive(true, { key, scale, padTone, fadeSeconds });
    }
    if (!this.click.isActive()) {
      this.click.start({ bpm: Number(bpm), meter, tone: clickTone, ramp: 0.18 });
    }
    this.liveIndex = -1;
    this.onStateChange();
  }

  async stopAllSmooth(volumes) {
    if (!this.audio.isReady()) {
      this.stems?.stop?.();
      this.onStatus('Tudo parado');
      return;
    }
    if (this.smoothStopping) return;

    const token = ++this.generation;
    this.smoothStopping = true;
    this.switching = true;
    this.liveIndex = -1;

    try {
      if (this.pad.isActive() || this.pad.hasVoices()) {
        this.pad.setActive(false);
      }
      if (this.stems?.isPlaying?.()) {
        this.stems.stop();
      }
      if (this.click.isActive()) {
        await this.click.fadeStop();
      } else {
        await this.click.fadeLingeringClicks();
      }
      if (token !== this.generation) return;

      this.click.stop();
      this.audio.setVolumes(volumes);
      this.onStatus(this.pad.getTailCount() ? 'Click parado — pad em fade-out' : 'Tudo parado');
    } finally {
      if (token === this.generation) {
        this.smoothStopping = false;
        this.switching = false;
        this.onStateChange();
      }
    }
  }

  panicStop(volumes) {
    this.smoothStopping = false;
    this.generation += 1;
    this.switching = false;
    this.liveIndex = -1;
    this.click.stop();
    this.pad.panic();
    this.stems?.stop?.();
    this.testUntil = 0;
    if (this.audio.isReady()) {
      this.audio.setVolumes(volumes);
    }
    this.onStatus('Tudo parado');
    this.onStateChange();
  }

  async previewClickTone(tone) {
    await this.enableAudio();
    if (this.isAudioBusy()) return;
    const t = this.audio.getCurrentTime() + 0.03;
    this.testUntil = t + 1.4;
    this.click.previewTone(tone, t);
    this.onStateChange();
  }

  async testClickRoute(tone) {
    await this.enableAudio();
    this.testUntil = this.audio.getCurrentTime() + 0.25;
    this.click.testSingleTick(tone);
    this.onStateChange();
  }

  async testPadRoute() {
    await this.enableAudio();
    this.testUntil = this.audio.getCurrentTime() + 1.2;
    this.pad.testTone();
    this.onStateChange();
  }

  handleVisibilityChange(isHidden) {
    if (isHidden) {
      if (this.click.isActive()) {
        this.click.stop();
        this.onStatus('Click parado: tela bloqueada ou aplicativo em segundo plano. Reinicie o click.');
        this.onStateChange();
      }
      void this.wakeLock?.release?.();
    } else {
      void this.wakeLock?.acquire?.();
    }
  }
}
