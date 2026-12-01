/**
 * Pure domain rules governing stage safety locks and editability.
 */

/**
 * Returns true when playlist editing / reordering must be locked to avoid stage glitches.
 * @param {{ clickOn: boolean, padOn: boolean, switching: boolean, tailCount: number }} state
 * @returns {boolean}
 */
export function isEditLocked({ clickOn, padOn, switching, tailCount }) {
  return Boolean(clickOn || padOn || switching || tailCount > 0);
}

/**
 * Returns true when audio routing or tone preview must be locked.
 * @param {{ clickOn: boolean, padOn: boolean, tailCount: number, isTesting: boolean }} state
 * @returns {boolean}
 */
export function isAudioBusy({ clickOn, padOn, tailCount, isTesting }) {
  return Boolean(clickOn || padOn || tailCount > 0 || isTesting);
}
