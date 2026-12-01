import { createSong, getDefaultSongs, isValidSong } from '../../domain/entities/Song.js';

export class PlaylistUseCases {
  /**
   * @param {{ songRepository: { loadAll: () => Array|null, saveAll: (songs: Array) => boolean }, audioStore?: { deleteTrack?: (id: string) => Promise<void> } }} deps
   */
  constructor({ songRepository, audioStore = null }) {
    this.songRepository = songRepository;
    this.audioStore = audioStore;
  }

  loadSongs() {
    const stored = this.songRepository.loadAll();
    if (Array.isArray(stored) && stored.every(isValidSong)) {
      return stored.map((s) => createSong(s));
    }
    return [];
  }

  /**
   * Appends built-in example songs without duplicating songs that already exist by normalized name.
   * @param {Array<object>} currentSongs
   * @returns {{ songs: Array<object>, addedCount: number, firstAddedIndex: number, saved: boolean }}
   */
  loadExampleSongs(currentSongs = []) {
    const existingNames = new Set(
      currentSongs.map((s) => String(s?.name || '').trim().toLowerCase())
    );
    const examples = getDefaultSongs().filter(
      (ex) => !existingNames.has(ex.name.trim().toLowerCase())
    );

    if (!examples.length) {
      return {
        songs: currentSongs,
        addedCount: 0,
        firstAddedIndex: currentSongs.length ? 0 : -1,
        saved: true,
      };
    }

    const firstAddedIndex = currentSongs.length;
    const nextSongs = [...currentSongs, ...examples];
    const saved = this.persist(nextSongs);
    return {
      songs: nextSongs,
      addedCount: examples.length,
      firstAddedIndex,
      saved,
    };
  }

  persist(songs) {
    return this.songRepository.saveAll(songs);
  }

  saveSong(songs, index, data) {
    const existing = index >= 0 ? songs[index] : null;
    const candidate = createSong({
      ...existing,
      ...data,
      name: String(data?.name ?? '').trim(),
    });

    if (!isValidSong(candidate)) {
      return {
        ok: false,
        songs,
        index,
        saved: false,
        error: 'Confira nome, BPM e tonalidade.',
      };
    }

    const nextSongs = [...songs];
    let nextIndex = index;
    if (index < 0) {
      nextSongs.push(candidate);
      nextIndex = nextSongs.length - 1;
    } else {
      nextSongs[index] = candidate;
    }

    const saved = this.persist(nextSongs);
    return { ok: true, songs: nextSongs, index: nextIndex, saved };
  }

  deleteSong(songs, index, selectedIndex) {
    const nextSongs = [...songs];
    const [removed] = nextSongs.splice(index, 1);
    if (removed?.id && this.audioStore?.deleteTrack) {
      void this.audioStore.deleteTrack(removed.id).catch(() => {});
    }

    const plannedEmpty = nextSongs.length === 0;
    const selectedSong = songs[selectedIndex];
    const nextSelectedIndex = selectedSong === removed
      ? Math.min(index, nextSongs.length - 1)
      : nextSongs.indexOf(selectedSong);

    this.persist(nextSongs);
    return { songs: nextSongs, nextSelectedIndex, plannedEmpty };
  }

  reorder(songs, from, to, after, selectedIndex, liveIndex) {
    if (from === to || from < 0 || to < 0 || from >= songs.length || to >= songs.length) {
      return { songs, selectedIndex, liveIndex, saved: true };
    }
    const nextSongs = [...songs];
    const selectedSong = nextSongs[selectedIndex];
    const liveSong = nextSongs[liveIndex];
    const [moved] = nextSongs.splice(from, 1);
    const pos = to + (after ? 1 : 0) - (from < to || (from === to && after) ? 1 : 0);
    nextSongs.splice(Math.max(0, pos), 0, moved);

    const saved = this.persist(nextSongs);
    return {
      songs: nextSongs,
      selectedIndex: nextSongs.indexOf(selectedSong),
      liveIndex: nextSongs.indexOf(liveSong),
      saved,
    };
  }

  exportJson(songs) {
    return JSON.stringify({ version: 2, songs }, null, 2);
  }

  importJson(rawText, byteSize = 0) {
    if (byteSize > 5_000_000) {
      return { ok: false, error: 'Arquivo muito grande' };
    }
    let data;
    try {
      data = JSON.parse(rawText);
    } catch {
      return { ok: false, error: 'JSON inválido' };
    }
    if (!data || !Array.isArray(data.songs) || !data.songs.length || data.songs.length > 500 || !data.songs.every(isValidSong)) {
      return { ok: false, error: 'Repertório inválido' };
    }
    const normalized = data.songs.map((s) => createSong(s));
    const saved = this.persist(normalized);
    return { ok: true, songs: normalized, saved };
  }
}
