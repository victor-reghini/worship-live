import { STEM_DEFINITIONS } from '../../domain/constants/music.js';
import { createChordSheet } from '../../domain/entities/ChordSheet.js';
import { createSong, generateSongId } from '../../domain/entities/Song.js';

export class ImportTrackUseCase {
  /**
   * @param {{
   *   youtubeClient: object,
   *   audioContextManager: object,
   *   audioAnalyzer: object,
   *   audioStore: object,
   *   stemMixer: object
   * }} deps
   */
  constructor({
    youtubeClient,
    audioContextManager,
    audioAnalyzer,
    audioStore,
    stemMixer,
  }) {
    this.youtubeClient = youtubeClient;
    this.audioContextManager = audioContextManager;
    this.audioAnalyzer = audioAnalyzer;
    this.audioStore = audioStore;
    this.stemMixer = stemMixer;
  }

  async checkCapabilities() {
    return this.youtubeClient.getCapabilities();
  }

  /**
   * Imports metadata + timed lyrics from YouTube serverless endpoint, attempts lightweight audio fetch,
   * and analyzes key/BPM/meter/chords in the browser with zero AI.
   * Gracefully falls back to lyrics + hints if YouTube blocks cloud/serverless audio streams.
   */
  async importFromYouTube(url, options = { importStems: true, importChordSheet: true }, onProgress = () => {}) {
    onProgress({ stage: 'metadata', percent: 15, message: 'Buscando título, dicas musicais e legendas do YouTube…' });
    const meta = await this.youtubeClient.fetchMetadata(url);

    const songId = generateSongId();
    const timedLyrics = Array.isArray(meta.timedLyrics) ? meta.timedLyrics : [];
    const hints = meta.hints || {};

    let analysis = null;
    let audioAttached = false;
    let notice = null;

    if (options.importStems || options.importChordSheet) {
      try {
        onProgress({ stage: 'audio', percent: 42, message: 'Baixando stream de áudio leve do YouTube…' });
        const rawBytes = await this.youtubeClient.fetchAudioArrayBuffer(meta.videoId);

        onProgress({ stage: 'decoding', percent: 65, message: 'Decodificando áudio no navegador…' });
        await this.audioContextManager.ensureReady();
        const audioBuffer = await this.audioContextManager.decodeAudioData(rawBytes);

        if (options.importStems) {
          await this.audioStore?.saveTrack?.(songId, rawBytes);
          this.stemMixer.loadTrackBuffer(audioBuffer);
          audioAttached = true;
        }

        onProgress({ stage: 'analyzing', percent: 85, message: 'Detectando tom, compasso, BPM e acordes (DSP)…' });
        analysis = await this.audioAnalyzer.analyze(audioBuffer);
      } catch (err) {
        audioAttached = false;
        notice = err.message || 'Áudio do YouTube indisponível neste servidor; letra e dados importados. Anexe um arquivo local para habilitar o mixer.';
        this.stemMixer.clear();
      }
    }

    const keyPending = !analysis?.key && !hints.key;
    const key = analysis?.key || hints.key || 'C';
    const scale = analysis?.scale || hints.scale || 'major';
    const bpm = String(analysis?.bpm || hints.bpm || '72');
    const meter = analysis?.meter || hints.meter || '4/4';

    const chordSheet = options.importChordSheet
      ? createChordSheet({
          title: meta.title || 'Música do YouTube',
          key,
          scale,
          bpm: Number(bpm),
          meter,
          chords: analysis?.chords || [],
          timedLyrics,
        })
      : null;

    const stemsMeta = audioAttached ? STEM_DEFINITIONS.map((d) => ({ id: d.id, label: d.label })) : [];

    const song = createSong({
      id: songId,
      name: meta.title || 'Música do YouTube',
      key,
      scale,
      bpm,
      meter,
      separationEngine: audioAttached ? 'realtime-dsp' : 'none',
      source: {
        type: 'youtube',
        url,
        videoId: meta.videoId || '',
        duration: Number(meta.duration) || 0,
        lyricsSource: meta.lyricsSource || 'none',
        audioAttached,
        keyPending,
      },
      stems: stemsMeta,
      chordSheet,
    });

    onProgress({ stage: 'done', percent: 100, message: audioAttached ? 'Importação completa!' : 'Letra e metadados importados!' });
    return { song, audioAttached, notice };
  }

  /**
   * Imports a local audio file (MP3, WAV, M4A, OGG) 100% client-side with zero AI and zero WAV duplication.
   */
  async importFromLocalFile(file, options = { importStems: true, importChordSheet: true }, onProgress = () => {}) {
    if (!file) throw new Error('Selecione um arquivo de áudio');

    const songId = generateSongId();
    const { audioBuffer, analysis } = await this._decodeAndAnalyzeFile(file, songId, options.importStems, onProgress);

    const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 160) || 'Áudio importado';
    const chordSheet = options.importChordSheet
      ? createChordSheet({
          title: cleanName,
          key: analysis.key,
          scale: analysis.scale,
          bpm: analysis.bpm,
          meter: analysis.meter,
          chords: analysis.chords,
          timedLyrics: [],
        })
      : null;

    const stemsMeta = options.importStems ? STEM_DEFINITIONS.map((d) => ({ id: d.id, label: d.label })) : [];

    const song = createSong({
      id: songId,
      name: cleanName,
      key: analysis.key,
      scale: analysis.scale,
      bpm: String(analysis.bpm),
      meter: analysis.meter,
      separationEngine: options.importStems ? 'realtime-dsp' : 'none',
      source: {
        type: 'local-file',
        fileName: file.name,
        duration: Math.round(audioBuffer.duration),
        audioAttached: options.importStems,
      },
      stems: stemsMeta,
      chordSheet,
    });

    onProgress({ stage: 'done', percent: 100, message: 'Faixa analisada e pronta!' });
    return { song, audioAttached: options.importStems, notice: null };
  }

  /**
   * Attaches a local audio file to an existing song (e.g. imported from YouTube with lyrics),
   * aligning newly detected chords against the song's existing timed lyrics.
   */
  async attachLocalAudioToSong(song, file, onProgress = () => {}) {
    if (!song || !file) throw new Error('Música ou arquivo inválido');
    const songId = song.id || generateSongId();

    const { audioBuffer, analysis } = await this._decodeAndAnalyzeFile(file, songId, true, onProgress);

    const existingLyrics = song.chordSheet?.timedLyrics || [];
    const chordSheet = createChordSheet({
      title: song.name,
      key: analysis.key,
      scale: analysis.scale,
      bpm: analysis.bpm,
      meter: analysis.meter,
      chords: analysis.chords,
      timedLyrics: existingLyrics,
    });

    const updated = createSong({
      ...song,
      id: songId,
      key: analysis.key,
      scale: analysis.scale,
      bpm: String(analysis.bpm),
      meter: analysis.meter,
      separationEngine: 'realtime-dsp',
      source: {
        ...(song.source || {}),
        fileName: file.name,
        duration: Math.round(audioBuffer.duration),
        audioAttached: true,
        keyPending: false,
      },
      stems: STEM_DEFINITIONS.map((d) => ({ id: d.id, label: d.label })),
      chordSheet,
    });

    onProgress({ stage: 'done', percent: 100, message: 'Áudio anexado e cifra sincronizada!' });
    return updated;
  }

  /**
   * Loads the single persisted audio track from IndexedDB into the real-time 6-stem mixer.
   */
  async loadStoredTrackForSong(song) {
    if (!song?.id || !this.audioStore) {
      this.stemMixer.clear();
      return false;
    }

    const rawBytes = await this.audioStore.loadTrack(song.id);
    if (!rawBytes) {
      this.stemMixer.clear();
      return false;
    }

    await this.audioContextManager.ensureReady();
    const decoded = await this.audioContextManager.decodeAudioData(rawBytes);
    this.stemMixer.loadTrackBuffer(decoded);
    return true;
  }

  async _decodeAndAnalyzeFile(file, songId, storeForMixer, onProgress) {
    onProgress({ stage: 'decoding', percent: 20, message: 'Decodificando áudio no navegador…' });
    await this.audioContextManager.ensureReady();
    const rawBuffer = await file.arrayBuffer();
    const audioBuffer = await this.audioContextManager.decodeAudioData(rawBuffer);

    if (storeForMixer) {
      await this.audioStore?.saveTrack?.(songId, rawBuffer);
      this.stemMixer.loadTrackBuffer(audioBuffer);
    }

    onProgress({ stage: 'analyzing', percent: 65, message: 'Detectando tom, compasso, BPM e acordes (DSP)…' });
    const analysis = await this.audioAnalyzer.analyze(audioBuffer);

    return { audioBuffer, analysis };
  }
}
