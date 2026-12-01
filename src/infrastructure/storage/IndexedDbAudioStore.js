const DB_NAME = 'worship-live-tracks-db';
const DB_VERSION = 1;
const STORE_NAME = 'tracks';

/**
 * Lightweight IndexedDB store persisting ONE compressed audio ArrayBuffer per songId
 * instead of 6 uncompressed WAV copies.
 */
export class IndexedDbAudioStore {
  constructor() {
    this.dbPromise = null;
  }

  _open() {
    if (this.dbPromise) return this.dbPromise;
    if (typeof indexedDB === 'undefined') {
      return Promise.resolve(null);
    }
    this.dbPromise = new Promise((resolve) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    return this.dbPromise;
  }

  async saveTrack(songId, arrayBuffer) {
    const db = await this._open();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(arrayBuffer, songId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  async loadTrack(songId) {
    const db = await this._open();
    if (!db) return null;
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(songId);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  }

  async deleteTrack(songId) {
    const db = await this._open();
    if (!db) return;
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(songId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }
}
