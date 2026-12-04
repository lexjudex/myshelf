import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recapPeriods, rangeText, recapPayload, buildRecap, recapImages } from '../src/lib/recap.js';
import { computeStats } from '../src/lib/stats.js';

const e = (data) => ({ id: data.title, data: { status: 'finished', rating: null, genres: [], details: {}, ...data }, body: '' });
const items = [
  e({ type: 'book', title: 'Dune', creator: 'Frank Herbert', dateFinished: '2026-11-10', rating: 4.5, details: { pages: '688' }, genres: ['Sci-fi'], shelfCover: '/img/dune.jpg' }),
  e({ type: 'book', title: 'Children of Dune', creator: 'Frank Herbert', dateFinished: '2026-11-28T23:30:00Z', rating: 4, details: { pages: 444 }, genres: ['Sci-fi'] }),
  e({ type: 'movie', title: 'Arrival', dateFinished: '2026-12-02', rating: 5, details: { runtime: 116 }, genres: ['Sci-fi'] }),
  e({ type: 'movie', title: 'Older', dateFinished: '2026-03-02', rating: 3, details: { runtime: 90 } }),
  e({ type: 'boardgame', title: 'Root', status: 'in-progress', plays: 9, activity: [{ d: '2026-11-20', k: 'plays', n: 2 }, { d: '2026-02-01', k: 'plays', n: 7 }] }),
  e({ type: 'book', title: 'Ancient', dateFinished: '2023-01-01', rating: 5 }),
  e({ type: 'movie', title: 'Someday', status: 'want' }),
];

test('recapPeriods', () => {
  const p = recapPeriods('2026-12-04');
  assert.deepEqual(p.map((x) => [x.key, x.from, x.to]), [
    ['month', '2026-11-05', '2026-12-04'],
    ['year', '2025-12-05', '2026-12-04'],
    ['last-month', '2026-11-01', '2026-11-30'],
    ['cal-year', '2026-01-01', '2026-12-04'],
  ]);
  const jan = recapPeriods('2027-01-15');
  assert.equal(jan[2].label, 'December 2026');
  assert.equal(jan[2].to, '2026-12-31');
  assert.deepEqual([jan[3].label, jan[3].to], ['2026', '2026-12-31']);
  assert.equal(recapPeriods('2028-03-10')[2].to, '2028-02-29', 'leap year');
});

test('rangeText', () => {
  assert.equal(rangeText('2026-11-01', '2026-11-30'), 'November 2026');
  assert.equal(rangeText('2026-01-01', '2026-12-31'), '2026');
  assert.equal(rangeText('2026-11-05', '2026-12-04'), 'Nov 5 – Dec 4, 2026');
  assert.equal(rangeText('2025-12-05', '2026-12-04'), 'Dec 5, 2025 – Dec 4, 2026');
});

test('computeStats over a date range, with a type filter', () => {
  const s = computeStats(items, null, { from: '2026-11-05', to: '2026-12-04' });
  assert.equal(s.count, 3);
  assert.equal(s.plays, 2, 'only plays logged in the range');
  assert.equal(s.timeline.length, 5, 'weekly buckets for a month');
  assert.equal(s.timeline[0].label, 'Nov 5');
  assert.equal(s.timeline.reduce((a, b) => a + b.count, 0), 3);
  assert.equal(s.first.data.title, 'Dune');
  assert.equal(s.last.data.title, 'Arrival');
  const books = computeStats(items, null, { from: '2026-11-05', to: '2026-12-04', types: ['book'] });
  assert.equal(books.count, 2);
  assert.equal(books.plays, 0);
  const yr = computeStats(items, null, { from: '2025-12-05', to: '2026-12-04' });
  assert.equal(yr.count, 4);
  assert.equal(yr.timeline.length, 13);
  assert.equal(yr.timeline[0].label, 'Dec ’25');
  assert.equal(yr.timeline[12].label, 'Dec ’26');
  assert.equal(yr.plays, 9);
});

test('buildRecap makes five slides by default and skips empty ones', () => {
  const { slides } = buildRecap(items, { from: '2026-11-05', to: '2026-12-04', heading: 'My month', host: 'x.dev' });
  assert.deepEqual(slides.map((s) => s.kind), ['intro', 'numbers', 'shelf', 'favourites', 'repeats']);
  const [, numbers, shelf, favs, repeats] = slides;
  assert.deepEqual(numbers.tiles.map((t) => t.l), ['finished', 'pages read', 'of movies', 'board game plays', 'average rating']);
  assert.equal(numbers.bars.length, 5, 'the chart rides along on the numbers slide');
  assert.equal(shelf.line, 'Finished 3 things');
  assert.deepEqual(shelf.groups.map((g) => [g.type, g.count]), [['book', 2], ['movie', 1]]);
  assert.deepEqual(favs.items.map((i) => i.t), ['Arrival', 'Dune', 'Children of Dune']);
  assert.deepEqual(favs.notes.map((n) => n.k), ['First up', 'Most recent'], 'longest book is already "First up", so it is left out');
  assert.equal(repeats.games[0].t, 'Root');
  assert.equal(repeats.games[0].n, 2);
  assert.deepEqual(recapImages(slides), ['/img/dune.jpg']);

  const withOutro = buildRecap(items, { from: '2026-11-05', to: '2026-12-04', sections: ['intro', 'outro'] }).slides;
  assert.deepEqual(withOutro.map((s) => s.kind), ['intro', 'outro']);

  const only = buildRecap(items, { from: '2026-11-05', to: '2026-12-04', types: ['movie'] }).slides;
  assert.deepEqual(only.map((s) => s.kind), ['intro', 'numbers', 'shelf', 'favourites', 'repeats']);
  assert.deepEqual(only.find((s) => s.kind === 'favourites').notes, [], 'no highlights for a single item');
  assert.deepEqual(only.find((s) => s.kind === 'repeats').games, [], 'no board games among movies');
  assert.equal(only.find((s) => s.kind === 'numbers').bars, undefined, 'one thing finished: no chart');

  const empty = buildRecap(items, { from: '2020-01-01', to: '2020-01-31' }).slides;
  assert.deepEqual(empty.map((s) => s.kind), ['intro']);
});

test('recapPayload keeps recent items and only the fields recaps need', () => {
  const p = recapPayload([...items, e({ type: 'book', title: 'Private-ish', dateFinished: '2026-11-11', body: 'x', lentTo: 'Sam' })], '2026-12-04');
  assert.deepEqual(p.map((x) => x.id), ['Dune', 'Children of Dune', 'Arrival', 'Older', 'Root', 'Private-ish']);
  assert.equal(p.find((x) => x.id === 'Private-ish').data.lentTo, undefined);
  assert.equal(p[0].data.shelfCover, '/img/dune.jpg');
});

test('makeZip writes a zip the reader can open', async () => {
  const { makeZip } = await import('../src/lib/zip.js');
  const { unzipText } = await import('../src/lib/unzip.js');
  const enc = new TextEncoder();
  const zip = makeZip([{ name: 'a.txt', data: enc.encode('hello') }, { name: 'ü/b.txt', data: enc.encode('world') }]);
  assert.deepEqual(await unzipText(zip), [{ name: 'a.txt', text: 'hello' }, { name: 'ü/b.txt', text: 'world' }]);
});

test('Edit buttons: what each slide shows', () => {
  const base = { from: '2026-11-05', to: '2026-12-04', heading: 'My month', host: 'x.dev', sections: ['intro', 'numbers', 'shelf', 'favourites', 'repeats', 'outro'] };
  const { options } = buildRecap(items, base);
  assert.deepEqual(options.numbers.tiles.map((t) => t.k), ['count', 'pages', 'movies', 'plays', 'rating']);
  assert.deepEqual(options.shelf.items.map((i) => i.id), ['Children of Dune', 'Dune', 'Arrival']);
  assert.deepEqual(options.favourites.items.filter((i) => i.on).map((i) => i.id), ['Arrival', 'Dune', 'Children of Dune']);
  assert.deepEqual(options.repeats, { genres: true, people: true, games: true });

  const { slides } = buildRecap(items, { ...base, edits: {
    intro: { heading: 'Cozy November', covers: false, summary: false },
    numbers: { hide: ['pages', 'rating'], chart: false },
    shelf: { hide: ['Dune'], labels: false },
    favourites: { hide: ['Arrival'], notes: ['first'] },
    repeats: { genres: false, games: false },
    outro: { heading: 'See you in December', link: false },
  } });
  const by = Object.fromEntries(slides.map((s) => [s.section, s]));
  assert.equal(by.intro.heading, 'Cozy November');
  assert.deepEqual([by.intro.items.length, by.intro.summary.length, by.intro.plain], [0, 0, true]);
  assert.deepEqual(by.numbers.tiles.map((t) => t.k), ['count', 'movies', 'plays']);
  assert.equal(by.numbers.bars, undefined);
  assert.deepEqual(by.shelf.groups.flatMap((g) => g.items.map((i) => i.t)), ['Children of Dune', 'Arrival']);
  assert.equal(by.shelf.labels, false);
  assert.equal(by.shelf.line, 'Finished 3 things', 'the count stays the same');
  assert.deepEqual(by.favourites.items.map((i) => i.t), ['Dune', 'Children of Dune']);
  assert.deepEqual(by.favourites.notes.map((n) => n.key), ['last']);
  assert.deepEqual([by.repeats.genres.length, by.repeats.games.length, by.repeats.creators.map((c) => c.name)], [0, 0, ['Frank Herbert']]);
  assert.deepEqual([by.outro.heading, by.outro.host], ['See you in December', '']);

  // Hide every tile and the chart, every favourite and highlight, every section of Kept coming back to: those slides go.
  const gone = buildRecap(items, { ...base, edits: {
    numbers: { hide: ['count', 'pages', 'movies', 'plays', 'rating'], chart: false },
    favourites: { hide: ['Arrival', 'Dune', 'Children of Dune'], notes: ['first', 'last'] },
    repeats: { genres: false, people: false, games: false },
  } }).slides;
  assert.deepEqual(gone.map((s) => s.kind), ['intro', 'shelf', 'outro']);
});
