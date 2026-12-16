import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseListen, fmtListen, toClock, progressOf, progressTotal } from '../src/lib/types.js';
import { normalizeItem } from '../server/markdown.js';

test('audiobook time: typed in any common way, shown as hours and minutes', () => {
  assert.equal(parseListen('3:20'), 200);
  assert.equal(parseListen('3h 20m'), 200);
  assert.equal(parseListen('3h'), 180);
  assert.equal(parseListen('45m'), 45);
  assert.equal(parseListen('1.5'), 90);
  assert.equal(parseListen(''), null);
  assert.equal(parseListen('soon'), null);
  assert.equal(fmtListen(200), '3h 20m');
  assert.equal(fmtListen(45), '45m');
  assert.equal(fmtListen(120), '2h');
  assert.equal(toClock(200), '3:20');
  assert.equal(toClock(5), '0:05');
});

test('audiobook progress: a book can count minutes instead of pages, and switch back', () => {
  const audio = { type: 'book', status: 'in-progress', details: { pages: 400 }, progress: { at: 200, of: 700, unit: 'minutes' } };
  assert.equal(progressTotal(audio), null); // the page count isn't its length
  assert.deepEqual(progressOf(audio), { at: 200, of: 700, pct: 29, text: '3h 20m of 11h 40m' });
  assert.equal(progressOf({ ...audio, progress: { at: 75, unit: 'minutes' } }).text, '1h 15m listened');
  assert.equal(progressOf({ ...audio, progress: { at: 100 } }).text, 'Page 100 of 400');
  assert.deepEqual(normalizeItem({ ...audio }).progress, { at: 200, of: 700, unit: 'minutes' });
  // Only books listen: anything else drops the unit.
  assert.equal(normalizeItem({ type: 'tv', status: 'in-progress', progress: { at: 3, unit: 'minutes' } }).progress.unit, undefined);
});
