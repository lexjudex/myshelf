import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCounters, counterChanges, recordCounters, bump, tvText, counterText, updateText, activityTotal } from '../src/lib/counters.js';
import { computeStats, statYears } from '../src/lib/stats.js';
import { progressOf } from '../src/lib/types.js';

const NOW = '2026-12-02T20:00:00.000Z';

test('cleanCounters keeps only the counters that fit the type', () => {
  assert.deepEqual(cleanCounters({ type: 'boardgame', plays: '12', hoursPlayed: 3 }), { type: 'boardgame', plays: 12 });
  assert.deepEqual(cleanCounters({ type: 'videogame', hoursPlayed: '10.3', plays: 2 }), { type: 'videogame', hoursPlayed: 10.25 });
  assert.deepEqual(cleanCounters({ type: 'tv', progress: { at: 3, season: '2' } }), { type: 'tv', progress: { at: 3, season: 2 } });
  assert.deepEqual(cleanCounters({ type: 'book', progress: { at: 3, season: 2 } }), { type: 'book', progress: { at: 3 } });
  assert.deepEqual(cleanCounters({ type: 'boardgame', plays: '' }), { type: 'boardgame' });
});

test('counterChanges sees plays, hours and episodes going up or down', () => {
  assert.deepEqual(counterChanges({ plays: 3 }, { type: 'boardgame', plays: 5 }), [{ k: 'plays', n: 2 }]);
  assert.deepEqual(counterChanges({ hoursPlayed: 2 }, { type: 'videogame', hoursPlayed: 1.5 }), [{ k: 'hours', n: -0.5 }]);
  assert.deepEqual(counterChanges({ progress: { season: 1, at: 3 } }, { type: 'tv', progress: { season: 1, at: 5 } }), [{ k: 'episodes', n: 2 }]);
  assert.deepEqual(counterChanges({ progress: { season: 1, at: 10 } }, { type: 'tv', progress: { season: 2, at: 1 } }), [{ k: 'episodes', n: 1 }]);
  assert.deepEqual(counterChanges({}, { type: 'tv', progress: { at: 1 } }), [{ k: 'episodes', n: 0 }]);
  assert.deepEqual(counterChanges({ plays: 3 }, { type: 'boardgame', plays: 3 }), []);
});

test('recordCounters logs by day, takes mistakes back and stamps progressAt', () => {
  const before = { type: 'boardgame', plays: 2, activity: [{ d: '2026-11-30', k: 'plays', n: 2 }] };
  const after = recordCounters(before, { type: 'boardgame', plays: 4 }, { today: '2026-12-02', now: NOW });
  assert.deepEqual(after.activity, [{ d: '2026-11-30', k: 'plays', n: 2 }, { d: '2026-12-02', k: 'plays', n: 2 }]);
  assert.equal(after.progressAt, NOW);
  const again = recordCounters(after, { type: 'boardgame', plays: 5 }, { today: '2026-12-02', now: NOW });
  assert.deepEqual(again.activity.at(-1), { d: '2026-12-02', k: 'plays', n: 3 });
  const undone = recordCounters(again, { type: 'boardgame', plays: 1 }, { today: '2026-12-02', now: '2026-12-03T00:00:00Z' });
  assert.deepEqual(undone.activity, [{ d: '2026-11-30', k: 'plays', n: 1 }]);
  assert.equal(undone.progressAt, NOW, 'taking plays back is not news');
  // New entries bring their totals along without counting them as today's.
  const fresh = recordCounters(null, { type: 'boardgame', plays: 30 }, { now: NOW });
  assert.equal(fresh.activity, undefined);
  assert.equal(fresh.progressAt, undefined);
  // Unchanged edits keep the old stamp.
  const same = recordCounters({ type: 'videogame', hoursPlayed: 3, progressAt: 'x' }, { type: 'videogame', hoursPlayed: 3 }, { now: NOW });
  assert.equal(same.progressAt, 'x');
});

test('bump: one more play, more hours, next episode and season', () => {
  assert.deepEqual(bump({ type: 'boardgame', plays: 4 }, 'plays'), { plays: 5 });
  assert.deepEqual(bump({ type: 'boardgame' }, 'plays', -1), { plays: 0 });
  assert.deepEqual(bump({ type: 'videogame', hoursPlayed: 1.5 }, 'hours', 0.5), { hoursPlayed: 2 });
  assert.deepEqual(bump({ type: 'tv', progress: { season: 1, at: 4 } }, 'episode'), { progress: { season: 1, at: 5 } });
  assert.deepEqual(bump({ type: 'tv', progress: { season: 1, at: 8, of: 8 } }, 'episode').progress.season, 2);
  assert.deepEqual(bump({ type: 'tv', progress: { season: 2, at: 5 } }, 'season').progress, { season: 3, at: 1, of: undefined });
  assert.equal(bump({ type: 'book' }, 'plays'), null);
});

test('text for item pages and feeds', () => {
  assert.equal(tvText({ type: 'tv', progress: { season: 2, at: 5 } }), 'Season 2, episode 5');
  assert.equal(progressOf({ type: 'tv', status: 'in-progress', details: { episodes: 40 }, progress: { season: 2, at: 5 } }).pct, null);
  assert.equal(counterText({ type: 'boardgame', plays: 1 }), 'Played once');
  assert.equal(counterText({ type: 'boardgame', plays: 12 }), 'Played 12 times');
  assert.equal(counterText({ type: 'videogame', hoursPlayed: 42.5 }), '42.5 hours played');
  assert.equal(updateText({ type: 'tv', status: 'finished', progress: { at: 3 } }), null);
});

test('stats count plays and hours: totals all time, logged amounts per year', () => {
  const e = (data) => ({ id: data.title, data: { status: 'in-progress', details: {}, ...data }, body: '' });
  const items = [
    e({ type: 'boardgame', title: 'Catan', plays: 12, activity: [{ d: '2025-05-01', k: 'plays', n: 3 }, { d: '2026-01-02', k: 'plays', n: 4 }] }),
    e({ type: 'boardgame', title: 'Azul', plays: 2 }),
    e({ type: 'videogame', title: 'Zelda', hoursPlayed: 40, activity: [{ d: '2026-02-01', k: 'hours', n: 2.5 }] }),
    e({ type: 'tv', title: 'Show', activity: [{ d: '2026-03-01', k: 'episodes', n: 6 }], details: { episodes: 20 } }),
  ];
  const all = computeStats(items, null);
  assert.equal(all.plays, 14);
  assert.equal(all.gameHours, 40);
  assert.equal(all.mostPlayed[0].e.id, 'Catan');
  const y = computeStats(items, 2026);
  assert.equal(y.plays, 4);
  assert.equal(y.gameHours, 2.5);
  assert.equal(y.episodes, 6);
  assert.deepEqual(statYears(items), [2026, 2025]);
  assert.equal(activityTotal(items[0].data, 'plays', 2025), 3);
});

test('campaign progress shows on Played legacy games until the campaign is done', () => {
  const g = (status, progress) => ({ type: 'boardgame', legacy: true, status, progress });
  assert.equal(progressOf(g('finished', { at: 4, of: 12, unit: 'chapters' })).text, '4 of 12 chapters');
  assert.equal(progressOf(g('finished', { at: 12, of: 12 })), null);
  assert.equal(progressOf(g('want', { at: 4, of: 12 })), null);
  assert.equal(progressOf({ type: 'book', status: 'finished', progress: { at: 100 }, details: { pages: 300 } }), null);
});
