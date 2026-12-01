import { ChordSheetUseCases } from './application/use-cases/ChordSheetUseCases.js';
import { ImportTrackUseCase } from './application/use-cases/ImportTrackUseCase.js';
import { PlaybackUseCases } from './application/use-cases/PlaybackUseCases.js';
import { PlaylistUseCases } from './application/use-cases/PlaylistUseCases.js';
import { TapTempoUseCase } from './application/use-cases/TapTempoUseCase.js';
import { detectKeyFromChordsAndChroma } from './domain/services/MusicTheoryService.js';
import { AudioContextManager } from './infrastructure/audio/AudioContextManager.js';
import { BrowserAudioAnalyzer } from './infrastructure/audio/BrowserAudioAnalyzer.js';
import { ClickEngine } from './infrastructure/audio/ClickEngine.js';
import { PadEngine } from './infrastructure/audio/PadEngine.js';
import { StemMixerEngine } from './infrastructure/audio/StemMixerEngine.js';
import { IndexedDbAudioStore } from './infrastructure/storage/IndexedDbAudioStore.js';
import { LocalStorageSettingsRepository } from './infrastructure/storage/LocalStorageSettingsRepository.js';
import { LocalStorageSongRepository } from './infrastructure/storage/LocalStorageSongRepository.js';
import { ScreenWakeLockAdapter } from './infrastructure/wakeLock/ScreenWakeLockAdapter.js';
import { YouTubeBackendClient } from './infrastructure/youtube/YouTubeBackendClient.js';
import { ChordSheetView } from './presentation/views/ChordSheetView.js';
import { ClickPanelView } from './presentation/views/ClickPanelView.js';
import { ModeView } from './presentation/views/ModeView.js';
import { PadPanelView } from './presentation/views/PadPanelView.js';
import { PlaylistView } from './presentation/views/PlaylistView.js';
import { RoutingView } from './presentation/views/RoutingView.js';
import { StatusBarView } from './presentation/views/StatusBarView.js';
import { StemMixerView } from './presentation/views/StemMixerView.js';
import { YouTubeImportView } from './presentation/views/YouTubeImportView.js';

/**
 * Composition Root — wires Domain, Application, Infrastructure, and Presentation with Dependency Injection.
 * Uses an on-demand animation loop so CPU usage stays at 0% when idle.
 */
function bootstrap() {
  const songRepository = new LocalStorageSongRepository();
  const settingsRepository = new LocalStorageSettingsRepository();
  const audioStore = new IndexedDbAudioStore();
  const youtubeClient = new YouTubeBackendClient();

  const audioContextManager = new AudioContextManager();
  const audioAnalyzer = new BrowserAudioAnalyzer();

  let songs = [];
  let selectedIndex = -1;
  let editorIndex = null;
  let lastPlannedSong = null;
  let plannedEmpty = false;
  let rafId = null;
  let lastMeterUpdateMs = 0;
  let lastChordDetectMs = 0;
  let liveCaptureStartMs = 0;
  let livePendingChord = null;
  let livePendingCount = 0;
  let liveRecordedCount = 0;
  let liveChromaSum = new Array(12).fill(0);

  let statusBarView;
  let modeView;
  let playlistView;
  let clickView;
  let padView;
  let routingView;
  let youtubeImportView;
  let stemMixerView;
  let chordSheetView;

  const setStatus = (msg) => statusBarView?.setStatus(msg);

  const clickEngine = new ClickEngine({
    audioContextManager,
    onLateStop: () => {
      setStatus('Click interrompido por atraso de processamento. Reinicie.');
      syncAll();
    },
  });

  const padEngine = new PadEngine({
    audioContextManager,
    onAllTailsRetired: () => {
      if (!padEngine.isActive() && !padEngine.getTailCount()) {
        setStatus(clickEngine.isActive() ? 'Pad parado' : 'Tudo parado');
      }
      syncAll();
    },
  });

  const applyLiveKeyEstimate = () => {
    if (selectedIndex < 0 || !songs[selectedIndex]) return null;
    const chords = songs[selectedIndex].chordSheet?.chords || [];
    const hasChroma = liveChromaSum.some((v) => v > 0);
    if (chords.length < 2 && !hasChroma) return null;

    const estimated = detectKeyFromChordsAndChroma(chords, liveChromaSum);
    songs[selectedIndex] = chordSheetUseCases.updateDetectedKey(songs[selectedIndex], estimated);
    padView.setKeyAndScale(estimated.key, estimated.scale);
    if (padEngine.isActive()) {
      padEngine.changePad({
        key: estimated.key,
        scale: estimated.scale,
        padTone: padView.getPadTone(),
        fadeSeconds: padView.getFadeSeconds(),
      });
    }
    return estimated;
  };

  const finalizeLiveCaptureSession = () => {
    if (!liveCaptureStartMs) return;
    liveCaptureStartMs = 0;
    livePendingChord = null;
    livePendingCount = 0;
    const estimated = applyLiveKeyEstimate();
    if (selectedIndex >= 0 && songs[selectedIndex] && !chordSheetView.isEditing()) {
      chordSheetView.render(songs[selectedIndex], false);
    }
    if (liveRecordedCount > 0 || estimated) {
      playlistUseCases.persist(songs);
      const keyLabel = estimated ? ` · Tom: ${estimated.key}${estimated.scale === 'minor' ? 'm' : ''}` : '';
      setStatus(`Captura encerrada — ${liveRecordedCount} ${liveRecordedCount === 1 ? 'acorde adicionado' : 'acordes adicionados'}${keyLabel}`);
    } else {
      setStatus('Captura ao vivo encerrada');
    }
    liveRecordedCount = 0;
    liveChromaSum = new Array(12).fill(0);
  };

  const stemMixerEngine = new StemMixerEngine({
    audioContextManager,
    onEnded: () => {
      finalizeLiveCaptureSession();
      syncAll();
    },
  });

  const wakeLock = new ScreenWakeLockAdapter({
    isEnabled: () => statusBarView?.isKeepScreenEnabled() ?? true,
    onMessage: (msg, state) => statusBarView?.setScreenLockMessage(msg, state),
  });

  const playlistUseCases = new PlaylistUseCases({ songRepository, audioStore });
  const tapTempoUseCase = new TapTempoUseCase();
  const chordSheetUseCases = new ChordSheetUseCases();
  const playbackUseCases = new PlaybackUseCases({
    audioContextManager,
    clickEngine,
    padEngine,
    stemMixerEngine,
    wakeLock,
    onStateChange: () => syncAll(),
    onStatus: setStatus,
  });

  const importTrackUseCase = new ImportTrackUseCase({
    youtubeClient,
    audioContextManager,
    audioAnalyzer,
    audioStore,
    stemMixer: stemMixerEngine,
  });

  audioContextManager.onStateChange((state) => {
    setStatus(`Áudio: ${state}`);
    statusBarView?.setAudioReady(state === 'running');
  });

  const getCurrentVolumes = () => ({
    clickVol: clickView.getVolume(),
    padVol: padView.getVolume(),
    brightness: padView.getBrightness(),
    stemMasterVol: stemMixerView.getMasterVolume(),
  });

  function ensureRenderLoop() {
    const needsLoop = clickEngine.isActive()
      || stemMixerEngine.isPlaying()
      || stemMixerEngine.isLiveCapture()
      || padEngine.getTailCount() > 0;
    if (needsLoop && rafId === null) {
      rafId = requestAnimationFrame(renderTick);
    }
  }

  function renderTick(nowMs) {
    rafId = null;

    if (audioContextManager.isReady()) {
      const readyBeats = clickEngine.popVisualBeats(audioContextManager.getCurrentTime());
      for (const [, beatIdx, totalBeats] of readyBeats) {
        clickView.setBeatVisual(beatIdx, totalBeats);
      }
      if (readyBeats.length) {
        syncAll();
      }
    }

    const stemActive = stemMixerEngine.isPlaying() || stemMixerEngine.isLiveCapture();
    if (stemActive && nowMs - lastMeterUpdateMs >= 50) {
      lastMeterUpdateMs = nowMs;
      const currentTime = stemMixerEngine.getCurrentTime();
      stemMixerView.updateLiveProgress({
        currentTime,
        duration: stemMixerEngine.getDuration(),
        levels: stemMixerEngine.getLevels(),
        liveCapture: stemMixerEngine.isLiveCapture(),
      });
      if (stemMixerEngine.isPlaying()) {
        chordSheetView.updateLiveTime(currentTime);
      }
    }

    if (stemMixerEngine.isLiveCapture() && nowMs - lastChordDetectMs >= 250) {
      lastChordDetectMs = nowMs;
      const detected = stemMixerEngine.detectLiveChord();
      if (detected && detected.chord !== 'N.C.') {
        if (Array.isArray(detected.chroma)) {
          for (let i = 0; i < 12; i++) {
            liveChromaSum[i] += detected.chroma[i] || 0;
          }
        }
        chordSheetView.showLiveDetectedChord(detected.chord, detected.notes);

        if (detected.chord === livePendingChord) {
          livePendingCount += 1;
        } else {
          livePendingChord = detected.chord;
          livePendingCount = 1;
        }

        if (livePendingCount >= 2 && selectedIndex >= 0 && songs[selectedIndex]) {
          const elapsedSec = Math.max(0, (nowMs - liveCaptureStartMs) / 1000);
          const res = chordSheetUseCases.appendLiveChord(songs[selectedIndex], {
            time: elapsedSec,
            chord: detected.chord,
            notes: detected.notes,
          });
          songs[selectedIndex] = res.song;
          if (res.changed) {
            liveRecordedCount += 1;
            if (liveRecordedCount >= 3) {
              applyLiveKeyEstimate();
            }
            playlistUseCases.persist(songs);
            if (!chordSheetView.isEditing()) {
              chordSheetView.render(songs[selectedIndex], false);
              chordSheetView.updateLiveTime(elapsedSec);
              chordSheetView.showLiveDetectedChord(detected.chord, detected.notes);
            }
            syncAll();
          }
        }
      }
    }

    ensureRenderLoop();
  }

  function syncAll() {
    const clickOn = clickEngine.isActive();
    const padOn = padEngine.isActive();
    const switching = playbackUseCases.switching;
    const editLocked = playbackUseCases.isEditLocked();
    const busy = playbackUseCases.isAudioBusy();
    const hasEditor = editorIndex !== null;
    const free = selectedIndex < 0 && !plannedEmpty;

    statusBarView.setAudioReady(audioContextManager.isReady());
    statusBarView.setExamplesLocked(editLocked || hasEditor);
    modeView.sync({
      free,
      clickOn,
      padOn,
      switching,
      hasEditor,
      plannedEmpty,
      bpmValid: clickView.isBpmValid(),
    });
    clickView.updateEffectiveDisplay({
      clickOn,
      doubled: clickEngine.isDoubled(),
      requestedDouble: clickEngine.getRequestedDouble(),
    });
    clickView.syncState({ clickOn, busy, switching, hasEditor });
    padView.syncState({ padOn, switching, hasEditor });
    routingView.syncLocks({ busy, hasEditor });

    playlistView.render({
      songs,
      selectedIndex,
      liveIndex: playbackUseCases.liveIndex,
      clickOn,
      padOn,
      switching,
      editLocked,
      editorIndex,
    });

    const currentSong = selectedIndex >= 0 ? songs[selectedIndex] : null;
    stemMixerView.render({
      visible: stemMixerEngine.hasAudioSource() || currentSong?.source?.type === 'youtube',
      hasAudio: stemMixerEngine.hasStems(),
      liveCapture: stemMixerEngine.isLiveCapture(),
      playing: stemMixerEngine.isPlaying(),
      loop: stemMixerEngine.loop,
      duration: stemMixerEngine.getDuration(),
      currentTime: stemMixerEngine.getCurrentTime(),
      channels: stemMixerEngine.getChannelStates(),
    });

    ensureRenderLoop();
  }

  async function selectSong(index) {
    if (clickEngine.isActive()) return;
    if (index < 0 && selectedIndex >= 0) {
      lastPlannedSong = songs[selectedIndex];
    }
    selectedIndex = index;
    if (index < 0) {
      playbackUseCases.liveIndex = -1;
    } else {
      plannedEmpty = false;
    }

    const requestedDouble = settingsRepository.getDoubleClickMode();
    clickEngine.setRequestedDouble(requestedDouble);

    const song = songs[index];
    clickView.setCurrentTitle(song ? song.name : 'Click espontâneo');
    clickView.setBpm(song ? song.bpm : '');
    clickView.setMeter(song ? song.meter : '4/4');

    if (song) {
      if (!playbackUseCases.switching && padEngine.isActive()) {
        playbackUseCases.liveIndex = index;
      }
      const changed = padView.getKey() !== song.key || padView.getScale() !== song.scale;
      padView.setKeyAndScale(song.key, song.scale);
      if (padEngine.isActive() && changed) {
        padEngine.changePad({
          key: song.key,
          scale: song.scale,
          padTone: padView.getPadTone(),
          fadeSeconds: padView.getFadeSeconds(),
        });
      }
      const loaded = await importTrackUseCase.loadStoredTrackForSong(song);
      chordSheetView.render(song, loaded);
    } else {
      chordSheetView.render(null, false);
      stemMixerEngine.clear();
    }

    syncAll();
  }

  statusBarView = new StatusBarView({
    onEnableAudio: () => playbackUseCases.enableAudio().catch((e) => setStatus(e.message)),
    onPanicSmooth: () => playbackUseCases.stopAllSmooth(getCurrentVolumes()),
    onWakeLockToggle: (enabled) => {
      if (enabled) void wakeLock.acquire();
      else {
        void wakeLock.release();
        statusBarView.setScreenLockMessage('Proteção desativada', 'idle');
      }
    },
    onLoadExamples: () => {
      if (playbackUseCases.isEditLocked() || editorIndex !== null) return;
      const res = playlistUseCases.loadExampleSongs(songs);
      songs = res.songs;
      plannedEmpty = songs.length === 0;
      if (res.addedCount > 0) {
        void selectSong(res.firstAddedIndex >= 0 ? res.firstAddedIndex : 0);
        setStatus(`${res.addedCount} músicas de exemplo carregadas`);
      } else {
        syncAll();
        setStatus('As músicas de exemplo já estão no repertório');
      }
    },
  });

  modeView = new ModeView({
    onSelectPlanned: () => {
      if (selectedIndex >= 0 || plannedEmpty || clickEngine.isActive() || playbackUseCases.switching || editorIndex !== null) {
        return;
      }
      if (!songs.length) {
        setStatus('Adicione uma música para voltar ao repertório');
        plannedEmpty = true;
        syncAll();
        return;
      }
      const idx = songs.indexOf(lastPlannedSong);
      void selectSong(idx < 0 ? 0 : idx);
      setStatus('Repertório selecionado');
    },
    onSelectFree: () => {
      if (selectedIndex < 0 && !plannedEmpty) return;
      plannedEmpty = false;
      void selectSong(-1);
      setStatus(padEngine.isActive() ? 'Modo espontâneo — pad mantido' : 'Modo espontâneo — configure click e/ou pad');
      modeView.scrollToFreeBanner();
    },
    onFocusSetup: (inputId, panelId, both) => modeView.focusSetup(inputId, panelId, both),
    onStartBoth: () => {
      void playbackUseCases.startBothSpontaneous({
        selectedIndex,
        bpm: clickView.getBpm(),
        meter: clickView.getMeter(),
        clickTone: clickView.getTone(),
        key: padView.getKey(),
        scale: padView.getScale(),
        padTone: padView.getPadTone(),
        fadeSeconds: padView.getFadeSeconds(),
      }).catch((e) => setStatus(e.message));
    },
  });

  playlistView = new PlaylistView({
    onSelectSong: (i) => { void selectSong(i); },
    onPlaySong: (i) => {
      const song = songs[i];
      if (!song) return;
      void playbackUseCases.playSong(i, song, {
        padTone: padView.getPadTone(),
        fadeSeconds: padView.getFadeSeconds(),
        clickTone: clickView.getTone(),
        syncStems: stemMixerView.isSyncWithPlayEnabled(),
        onSelectSong: (idx) => {
          selectedIndex = idx;
          clickView.setCurrentTitle(song.name);
          clickView.setBpm(song.bpm);
          clickView.setMeter(song.meter);
          padView.setKeyAndScale(song.key, song.scale);
          chordSheetView.render(song, stemMixerEngine.hasStems());
        },
      });
    },
    onReorder: (from, to, after) => {
      if (playbackUseCases.isEditLocked() || editorIndex !== null) return;
      const res = playlistUseCases.reorder(songs, from, to, after, selectedIndex, playbackUseCases.liveIndex);
      songs = res.songs;
      selectedIndex = res.selectedIndex;
      playbackUseCases.liveIndex = res.liveIndex;
      setStatus(res.saved ? 'Ordem salva' : 'Ordem alterada; exporte para guardar');
      syncAll();
    },
    onSaveSong: (i, data) => {
      const res = playlistUseCases.saveSong(songs, i, data);
      if (!res.ok) return res;
      songs = res.songs;
      editorIndex = null;
      void selectSong(res.index);
      setStatus(res.saved ? 'Repertório salvo' : 'Mantido nesta sessão; exporte para guardar');
      return res;
    },
    onDeleteSong: (i) => {
      const res = playlistUseCases.deleteSong(songs, i, selectedIndex);
      songs = res.songs;
      plannedEmpty = res.plannedEmpty;
      editorIndex = null;
      playbackUseCases.liveIndex = -1;
      void selectSong(res.nextSelectedIndex);
    },
    onOpenEditor: (i) => {
      if (playbackUseCases.isEditLocked() || editorIndex !== null) return;
      editorIndex = i;
      syncAll();
      playlistView.focusEditor();
    },
    onCancelEditor: () => {
      editorIndex = null;
      syncAll();
    },
    onExportJson: () => {
      const blob = new Blob([playlistUseCases.exportJson(songs)], { type: 'application/json' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = 'worship-live-repertorio.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 1000);
    },
    onImportJsonFile: {
      canImport: () => {
        if (clickEngine.isActive() || padEngine.isActive() || playbackUseCases.switching) {
          setStatus('Pare os sons antes de importar');
          return false;
        }
        return true;
      },
      handleFile: async (file) => {
        const res = playlistUseCases.importJson(await file.text(), file.size);
        if (!res.ok) {
          setStatus(res.error);
          return;
        }
        if (clickEngine.isActive() || padEngine.isActive() || playbackUseCases.switching) return;
        if (!confirm('Substituir o repertório atual?')) return;
        songs = res.songs;
        playbackUseCases.liveIndex = -1;
        await selectSong(0);
        setStatus(res.saved ? 'Repertório importado e salvo' : 'Importado nesta sessão; exporte para guardar');
      },
    },
    onOpenYoutubeImport: () => {
      if (playbackUseCases.isEditLocked() || editorIndex !== null) return;
      void youtubeImportView.open();
    },
  });

  clickView = new ClickPanelView({
    onToggleClick: () => {
      void playbackUseCases.toggleClick({
        bpm: clickView.getBpm(),
        meter: clickView.getMeter(),
        tone: clickView.getTone(),
        selectedIndex,
      }).catch((e) => setStatus(e.message));
    },
    onTapTempo: () => {
      const bpm = tapTempoUseCase.tap(performance.now());
      if (bpm !== null) {
        clickView.setBpm(String(bpm));
        syncAll();
      }
    },
    onClickModeChange: (doubled) => {
      settingsRepository.setDoubleClickMode(doubled);
      clickEngine.setRequestedDouble(doubled);
      syncAll();
    },
    onClickToneChange: (tone) => {
      settingsRepository.setClickTone(tone);
      clickEngine.setTone(tone);
    },
    onPreviewTone: (tone) => {
      void playbackUseCases.previewClickTone(tone).catch((e) => setStatus(e.message));
    },
    onVolumeChange: () => audioContextManager.setVolumes(getCurrentVolumes()),
    onBpmOrMeterInput: () => syncAll(),
  });

  padView = new PadPanelView({
    onSelectKey: (note) => {
      if (padView.getKey() === note) return;
      padView.setKeyAndScale(note, padView.getScale());
      if (padEngine.isActive()) {
        padEngine.changePad({
          key: note,
          scale: padView.getScale(),
          padTone: padView.getPadTone(),
          fadeSeconds: padView.getFadeSeconds(),
        });
      }
    },
    onScaleChange: (scale) => {
      padView.display();
      if (padEngine.isActive()) {
        padEngine.changePad({
          key: padView.getKey(),
          scale,
          padTone: padView.getPadTone(),
          fadeSeconds: padView.getFadeSeconds(),
        });
      }
    },
    onPadToneChange: (padTone) => {
      if (padEngine.isActive()) {
        padEngine.changePad({
          key: padView.getKey(),
          scale: padView.getScale(),
          padTone,
          fadeSeconds: padView.getFadeSeconds(),
        });
      }
    },
    onTogglePad: () => {
      void playbackUseCases.togglePad({
        key: padView.getKey(),
        scale: padView.getScale(),
        padTone: padView.getPadTone(),
        fadeSeconds: padView.getFadeSeconds(),
        selectedIndex,
      }).catch((e) => setStatus(e.message));
    },
    onVolumeOrBrightnessChange: () => audioContextManager.setVolumes(getCurrentVolumes()),
  });

  routingView = new RoutingView({
    onRoutingChange: (clickRoute, stemRoute) => audioContextManager.setRouting(clickRoute, stemRoute),
    onTestClick: () => {
      void playbackUseCases.testClickRoute(clickView.getTone()).catch((e) => setStatus(e.message));
    },
    onTestPad: () => {
      void playbackUseCases.testPadRoute().catch((e) => setStatus(e.message));
    },
  });

  const handleImportedResult = async (result, options) => {
    const savedRes = playlistUseCases.saveSong(songs, -1, result.song);
    if (!savedRes.ok) throw new Error(savedRes.error);
    songs = savedRes.songs;
    plannedEmpty = false;
    selectedIndex = savedRes.index;

    const importedSong = songs[selectedIndex];
    clickView.setCurrentTitle(importedSong.name);
    clickView.setBpm(importedSong.bpm);
    clickView.setMeter(importedSong.meter);
    if (options.importPad) {
      padView.setKeyAndScale(importedSong.key, importedSong.scale);
      if (padEngine.isActive()) {
        padEngine.changePad({
          key: importedSong.key,
          scale: importedSong.scale,
          padTone: padView.getPadTone(),
          fadeSeconds: padView.getFadeSeconds(),
        });
      }
    }
    chordSheetView.render(importedSong, result.audioAttached);
    syncAll();
    setStatus(result.notice || `Importada: ${importedSong.name} (${importedSong.key}${importedSong.scale === 'minor' ? 'm' : ''} · ${importedSong.bpm} BPM)`);
  };

  youtubeImportView = new YouTubeImportView({
    onCheckCapabilities: () => importTrackUseCase.checkCapabilities(),
    onImportYouTube: async (url, options, onProgress) => {
      const res = await importTrackUseCase.importFromYouTube(url, options, onProgress);
      await handleImportedResult(res, options);
    },
    onImportLocalFile: async (file, options, onProgress) => {
      const res = await importTrackUseCase.importFromLocalFile(file, options, onProgress);
      await handleImportedResult(res, options);
    },
  });

  stemMixerView = new StemMixerView({
    onPlayPause: async () => {
      await playbackUseCases.enableAudio();
      if (stemMixerEngine.isPlaying()) stemMixerEngine.pause();
      else stemMixerEngine.play();
      syncAll();
    },
    onStop: () => {
      stemMixerEngine.stop();
      syncAll();
    },
    onSeek: (sec) => {
      stemMixerEngine.seek(sec);
      chordSheetView.updateLiveTime(sec);
    },
    onToggleLoop: () => {
      stemMixerEngine.setLoop(!stemMixerEngine.loop);
      syncAll();
    },
    onMasterVolChange: () => audioContextManager.setVolumes(getCurrentVolumes()),
    onStemVolumeChange: (id, gain) => stemMixerEngine.setVolume(id, gain),
    onToggleMute: (id) => {
      stemMixerEngine.toggleMute(id);
      syncAll();
    },
    onToggleSolo: (id) => {
      stemMixerEngine.toggleSolo(id);
      syncAll();
    },
    onResetMix: () => {
      stemMixerEngine.resetMix();
      syncAll();
    },
    onLoadLocalAudio: () => {
      document.getElementById('attachAudioFileInput')?.click();
    },
    onStartLiveCapture: async () => {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
        setStatus('Captura de aba não suportada neste navegador. Use "Carregar áudio local".');
        return;
      }
      try {
        await playbackUseCases.enableAudio();
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
        for (const videoTrack of stream.getVideoTracks()) {
          videoTrack.stop();
        }
        if (!stream.getAudioTracks().length) {
          for (const t of stream.getTracks()) t.stop();
          setStatus('Nenhum áudio compartilhado. Marque a opção "Compartilhar áudio da guia" ao selecionar a aba do YouTube.');
          return;
        }
        liveCaptureStartMs = performance.now();
        livePendingChord = null;
        livePendingCount = 0;
        liveRecordedCount = 0;
        liveChromaSum = new Array(12).fill(0);
        if (selectedIndex >= 0 && songs[selectedIndex]) {
          songs[selectedIndex] = chordSheetUseCases.clearChordsKeepingLyrics(songs[selectedIndex]);
          chordSheetView.render(songs[selectedIndex], false);
        }
        stemMixerEngine.startLiveStream(stream);
        setStatus('Captura ativa — separando 6 instrumentos e registrando acordes na cifra!');
        syncAll();
      } catch (err) {
        if (err?.name !== 'AbortError') {
          setStatus(err.message || 'Não foi possível capturar o áudio da aba.');
        }
      }
    },
    onStopLiveCapture: () => {
      stemMixerEngine.stopLiveStream();
      finalizeLiveCaptureSession();
      syncAll();
    },
  });

  chordSheetView = new ChordSheetView({
    onTranspose: (delta) => {
      if (selectedIndex < 0) return;
      const updated = chordSheetUseCases.transposeSongSheet(songs[selectedIndex], delta);
      songs[selectedIndex] = updated;
      playlistUseCases.persist(songs);
      chordSheetView.render(updated, stemMixerEngine.hasStems());
      syncAll();
    },
    onApplyKeyToPad: () => {
      if (selectedIndex < 0) return;
      const s = songs[selectedIndex];
      const nextKey = s.chordSheet?.key || s.key;
      const nextScale = s.chordSheet?.scale || s.scale;
      padView.setKeyAndScale(nextKey, nextScale);
      if (padEngine.isActive()) {
        padEngine.changePad({
          key: nextKey,
          scale: nextScale,
          padTone: padView.getPadTone(),
          fadeSeconds: padView.getFadeSeconds(),
        });
      }
      setStatus(`Pad atualizado para ${nextKey}`);
    },
    onSaveEdit: (rawText) => {
      if (selectedIndex < 0) return;
      songs[selectedIndex] = chordSheetUseCases.saveManualText(songs[selectedIndex], rawText);
      playlistUseCases.persist(songs);
      chordSheetView.render(songs[selectedIndex], stemMixerEngine.hasStems());
      setStatus('Cifra atualizada');
    },
    onAlignLyrics: (lyrics) => {
      if (selectedIndex < 0) return;
      songs[selectedIndex] = chordSheetUseCases.alignUserLyrics(songs[selectedIndex], lyrics);
      playlistUseCases.persist(songs);
      chordSheetView.render(songs[selectedIndex], stemMixerEngine.hasStems());
      setStatus('Acordes alinhados com a letra');
    },
    onCopy: async () => {
      if (selectedIndex < 0) return;
      const text = chordSheetUseCases.exportAsText(songs[selectedIndex]);
      try {
        await navigator.clipboard.writeText(text);
        setStatus('Cifra copiada para a área de transferência');
      } catch {
        setStatus('Não foi possível copiar automaticamente');
      }
    },
    onDownload: () => {
      if (selectedIndex < 0) return;
      const s = songs[selectedIndex];
      const text = chordSheetUseCases.exportAsText(s);
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const u = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = u;
      a.download = `${s.name.replace(/[^\w\s-]/g, '').trim() || 'cifra'}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(u), 1000);
    },
    onSeekToTime: (timeSec) => {
      if (stemMixerEngine.hasStems()) {
        stemMixerEngine.seek(timeSec);
        chordSheetView.updateLiveTime(timeSec);
      }
    },
    onAttachAudioFile: async (file) => {
      if (selectedIndex < 0) return;
      try {
        setStatus('Analisando áudio anexado e sincronizando cifra…');
        const updated = await importTrackUseCase.attachLocalAudioToSong(songs[selectedIndex], file);
        songs[selectedIndex] = updated;
        playlistUseCases.persist(songs);
        clickView.setBpm(updated.bpm);
        clickView.setMeter(updated.meter);
        padView.setKeyAndScale(updated.key, updated.scale);
        chordSheetView.render(updated, true);
        syncAll();
        setStatus(`Áudio anexado: ${updated.key}${updated.scale === 'minor' ? 'm' : ''} · ${updated.bpm} BPM`);
      } catch (err) {
        setStatus(err.message || 'Erro ao anexar áudio');
      }
    },
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      playbackUseCases.panicStop(getCurrentVolumes());
      finalizeLiveCaptureSession();
      editorIndex = null;
      syncAll();
    }
  });

  document.addEventListener('visibilitychange', () => {
    playbackUseCases.handleVisibilityChange(document.hidden);
  });

  document.addEventListener('click', () => {
    if (statusBarView.isKeepScreenEnabled()) {
      void wakeLock.acquire();
    }
  });

  window.addEventListener('pagehide', () => {
    void wakeLock.release();
  });

  window.addEventListener('pageshow', () => {
    void wakeLock.acquire();
  });

  songs = playlistUseCases.loadSongs();
  const savedTone = settingsRepository.getClickTone();
  if (savedTone) {
    clickView.setTone(savedTone);
    clickEngine.setTone(savedTone);
  }
  const savedDouble = settingsRepository.getDoubleClickMode();
  clickEngine.setRequestedDouble(savedDouble);

  plannedEmpty = !songs.length;
  void wakeLock.acquire();
  void selectSong(songs.length ? 0 : -1);
  padView.display();
}

bootstrap();
