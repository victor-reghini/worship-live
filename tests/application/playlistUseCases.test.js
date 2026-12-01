import assert from 'node:assert/strict';
import test from 'node:test';
import { PlaylistUseCases } from '../../src/application/use-cases/PlaylistUseCases.js';

function createMemoryRepo(initial = null) {
  let stored = initial;
  return {
    loadAll: () => stored,
    saveAll: (songs) => {
      stored = songs;
      return true;
    },
  };
}

test('PlaylistUseCases loads defaults and handles CRUD + reorder + JSON export/import', () => {
  const repo = createMemoryRepo();
  const uc = new PlaylistUseCases({ songRepository: repo });

  let songs = uc.loadSongs();
  assert.equal(songs.length, 6);

  const addRes = uc.saveSong(songs, -1, {
    name: 'Nova Canção',
    key: 'G',
    scale: 'major',
    bpm: '75',
    meter: '4/4',
  });
  assert.equal(addRes.ok, true);
  songs = addRes.songs;
  assert.equal(songs.length, 7);

  const reordered = uc.reorder(songs, 6, 0, false, 6, -1);
  assert.equal(reordered.songs[0].name, 'Nova Canção');
  assert.equal(reordered.selectedIndex, 0);

  const json = uc.exportJson(reordered.songs);
  const imported = uc.importJson(json, json.length);
  assert.equal(imported.ok, true);
  assert.equal(imported.songs.length, 7);

  const invalid = uc.importJson('{"songs":[{"name":""}]}', 25);
  assert.equal(invalid.ok, false);
});
