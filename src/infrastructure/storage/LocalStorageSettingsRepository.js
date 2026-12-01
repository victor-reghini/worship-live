const CLICK_MODE_KEY = 'worship-live-click-mode';
const CLICK_TONE_KEY = 'worship-live-click-tone';

export class LocalStorageSettingsRepository {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
  }

  getDoubleClickMode() {
    try {
      return this.storage.getItem(CLICK_MODE_KEY) !== '1';
    } catch {
      return true;
    }
  }

  setDoubleClickMode(doubled) {
    try {
      this.storage.setItem(CLICK_MODE_KEY, doubled ? '2' : '1');
    } catch {}
  }

  getClickTone() {
    try {
      return this.storage.getItem(CLICK_TONE_KEY);
    } catch {
      return null;
    }
  }

  setClickTone(tone) {
    try {
      this.storage.setItem(CLICK_TONE_KEY, tone);
    } catch {}
  }
}
