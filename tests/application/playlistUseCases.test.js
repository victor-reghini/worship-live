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

test('PlaylistUseCases starts empty when storage is empty and loads examples on demand without duplicates', () => {
  const repo = createMemoryRepo();
  const uc = new PlaylistUseCases({ songRepository: repo });

  let songs = uc.loadSongs();
  assert.equal(songs.length, 0);

  // Add a custom song before loading examples
  const customRes = uc.saveSong(songs, -1, {
    name: 'Minha Música',
    key: 'G',
    scale: 'major',
    bpm: '74',
    meter: '4/4',
  });
  songs = customRes.songs;
  assert.equal(songs.length, 1);

  // Load examples
  const ex1 = uc.loadExampleSongs(songs);
  assert.equal(ex1.addedCount, 6);
  assert.equal(ex1.firstAddedIndex, 1);
  assert.equal(ex1.songs.length, 7);

  // Calling again does not duplicate existing songs
  const ex2 = uc.loadExampleSongs(ex1.songs);
  assert.equal(ex2.addedCount, 0);
  assert.equal(ex2.songs.length, 7);
});

test('PlaylistUseCases handles CRUD + reorder + JSON export/import', () => {
  const repo = createMemoryRepo();
  const uc = new PlaylistUseCases({ songRepository: repo });

  let songs = uc.loadExampleSongs([]).songs;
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
