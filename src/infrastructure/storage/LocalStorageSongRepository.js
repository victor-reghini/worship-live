const STORAGE_KEY = 'worship-live-v1-1';

export class LocalStorageSongRepository {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
  }

  loadAll() {
    try {
      const raw = this.storage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  saveAll(songs) {
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(songs));
      return true;
    } catch {
      return false;
    }
  }
}
