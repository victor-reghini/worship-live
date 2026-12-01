import assert from 'node:assert/strict';
import test from 'node:test';
import { TapTempoUseCase } from '../../src/application/use-cases/TapTempoUseCase.js';

test('TapTempoUseCase computes BPM accurately and resets after pause', () => {
  const tap = new TapTempoUseCase();
  assert.equal(tap.tap(0), null);
  assert.equal(tap.tap(500), 120);
  assert.equal(tap.tap(1000), 120);

  // Gap > 2100ms resets history
  assert.equal(tap.tap(4000), null);
  assert.equal(tap.tap(4600), 100);
});
