import assert from 'node:assert/strict';
import test from 'node:test';
import { createSong, formatSongKeyLabel, getDefaultSongs, isValidSong } from '../../src/domain/entities/Song.js';

test('default songs are all valid', () => {
  const defaults = getDefaultSongs();
  assert.equal(defaults.length, 6);
  for (const s of defaults) {
    assert.equal(isValidSong(s), true);
  }
});

test('isValidSong validates constraints and rejects bad data', () => {
  assert.equal(isValidSong({ name: 'Teste', key: 'G', scale: 'major', bpm: '120', meter: '4/4' }), true);
  assert.equal(isValidSong({ name: '', key: 'G', scale: 'major', bpm: '120', meter: '4/4' }), false);
  assert.equal(isValidSong({ name: 'X', key: 'H', scale: 'major', bpm: '120', meter: '4/4' }), false);
  assert.equal(isValidSong({ name: 'X', key: 'C', scale: 'major', bpm: '20', meter: '4/4' }), false);
  assert.equal(isValidSong({ name: 'X', key: 'C', scale: 'major', bpm: '260', meter: '4/4' }), false);
  assert.equal(isValidSong({ name: 'X', key: 'C', scale: 'major', bpm: '120', meter: '7/8' }), false);
});

test('formatSongKeyLabel formats major, minor, and neutral properly', () => {
  assert.equal(formatSongKeyLabel({ key: 'G', scale: 'major' }), 'G');
  assert.equal(formatSongKeyLabel({ key: 'B', scale: 'minor' }), 'Bm');
  assert.equal(formatSongKeyLabel({ key: 'C', scale: 'neutral' }), 'C (5)');
});

test('createSong preserves optional stems and chordSheet fields', () => {
  const song = createSong({
    id: 'abc-1',
    name: 'Oceans',
    key: 'D',
    scale: 'major',
    bpm: '66',
    meter: '4/4',
    stems: [{ id: 'vocals', storedOffline: true }],
    chordSheet: { key: 'D', lines: [] },
  });
  assert.equal(song.id, 'abc-1');
  assert.equal(song.stems.length, 1);
  assert.equal(song.chordSheet.key, 'D');
});
