/**
 * Application layer port contracts (Dependency Inversion Principle).
 * Concrete infrastructure implementations satisfy these interfaces.
 */

/**
 * @typedef {Object} SongRepository
 * @property {() => Array<object>|null} loadAll
 * @property {(songs: Array<object>) => boolean} saveAll
 */

/**
 * @typedef {Object} SettingsRepository
 * @property {() => boolean} getDoubleClickMode
 * @property {(doubled: boolean) => void} setDoubleClickMode
 * @property {() => string|null} getClickTone
 * @property {(tone: string) => void} setClickTone
 */

/**
 * @typedef {Object} AudioStore
 * @property {(songId: string, arrayBuffer: ArrayBuffer) => Promise<void>} saveTrack
 * @property {(songId: string) => Promise<ArrayBuffer|null>} loadTrack
 * @property {(songId: string) => Promise<void>} deleteTrack
 */

/**
 * @typedef {Object} AudioContextPort
 * @property {() => Promise<void>} ensureReady
 * @property {(route: 'L'|'R', stemRoute?: 'stereo'|'pad') => void} setRouting
 * @property {(settings: { clickVol: number, padVol: number, brightness: number, stemMasterVol?: number }) => void} setVolumes
 * @property {() => number} getCurrentTime
 * @property {() => boolean} isReady
 * @property {(cb: (state: string) => void) => void} onStateChange
 */

export const PORTS_VERSION = 2;
