// Recaps: a slideshow of the Stats page for a month or a year, saved as JPG pictures or an MP4 video.
// This file decides what goes on each slide. recap-slides.js draws them, scripts/recap.js saves them.
// Pure functions (no database, no browser), so the Stats page, the browser and the tests share them.
import { TYPES, TYPE_KEYS, isVinyl, isChannel } from './types.js';
import { computeStats, MONTHS } from './stats.js';
import { shelfCardItem } from './shelf-card.js';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY = 86400000;
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const lastDayOf = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1-12

/** The slides someone can switch on and off, in the order they play. `on`: ticked to begin with. */
export const RECAP_SECTIONS = [
  { key: 'intro', label: 'Title', on: true },
  { key: 'numbers', label: 'By the numbers', on: true },
  { key: 'shelf', label: 'Everything I finished', on: true },
  { key: 'favourites', label: 'Favourites and highlights', on: true },
  { key: 'repeats', label: 'Kept coming back to', on: true },
  { key: 'outro', label: 'Closing slide', on: false },
];
export const RECAP_DEFAULT = RECAP_SECTIONS.filter((x) => x.on).map((x) => x.key);

/** "Today" as YYYY-MM-DD in the viewer's own time zone. */
export const localDay = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/**
 * The periods a recap can cover: the past month and past year (ending today), plus last calendar month and
 * the calendar year (this one in December, otherwise last year's).
 */
export function recapPeriods(today) {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y;
  const calYear = m === 12 ? y : y - 1;
  return [
    { key: 'month', label: 'Past month', heading: 'My month', from: addDays(today, -29), to: today },
    { key: 'year', label: 'Past year', heading: 'My year', from: addDays(today, -364), to: today },
    { key: 'last-month', label: `${MONTH_NAMES[pm - 1]} ${py}`, heading: `${MONTH_NAMES[pm - 1]} recap`, from: `${py}-${String(pm).padStart(2, '0')}-01`, to: `${py}-${String(pm).padStart(2, '0')}-${lastDayOf(py, pm)}` },
    { key: 'cal-year', label: String(calYear), heading: `${calYear} in review`, from: `${calYear}-01-01`, to: calYear === y ? today : `${calYear}-12-31` },
  ];
}

/** "Nov 5 – Dec 4, 2026", "November 2026", "Jan 1 – Dec 4, 2026" */
export function rangeText(from, to) {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  if (fy === ty && fm === tm && fd === 1 && td === lastDayOf(ty, tm)) return `${MONTH_NAMES[fm - 1]} ${fy}`;
  if (fy === ty && fm === 1 && fd === 1 && tm === 12 && td === 31) return String(fy);
  const a = `${MONTHS[fm - 1]} ${fd}`, b = `${MONTHS[tm - 1]} ${td}, ${ty}`;
  return fy === ty ? `${a} – ${b}` : `${a}, ${fy} – ${b}`;
}

/**
 * What the Stats page sends to the browser so recaps can be made there: public items with anything in the last
 * ~13 months (finished, started or logged), with only the fields recaps use.
 */
export function recapPayload(entries, today) {
  const since = addDays(today, -400);
  const recent = (d) => typeof d === 'string' && d.slice(0, 10) >= since;
  return entries
    .filter((e) => recent(e.data.dateFinished) || recent(e.data.dateStarted) || (e.data.activity || []).some((a) => recent(a.d)))
    .map(({ id, data: d }) => ({
      id,
      data: {
        type: d.type, title: d.title, creator: d.creator, status: d.status,
        dateFinished: d.dateFinished, dateStarted: d.dateStarted, dateAdded: d.dateAdded,
        rating: d.rating, genres: (d.genres || []).slice(0, 6),
        details: {
          ...(d.details?.pages && { pages: d.details.pages }), ...(d.details?.runtime && { runtime: d.details.runtime }),
          ...(d.details?.episodes && { episodes: d.details.episodes }), ...(d.details?.kind && { kind: d.details.kind }),
        },
        ...(d.plays && { plays: d.plays }), ...(d.hoursPlayed && { hoursPlayed: d.hoursPlayed }),
        ...(d.activity?.length && { activity: d.activity.filter((a) => recent(a.d)) }),
        ...(typeof d.shelfCover === 'string' && d.shelfCover.startsWith('/') && { shelfCover: d.shelfCover }),
        ...(d.coverAspect && { coverAspect: d.coverAspect }),
      },
    }));
}

// "4 books", "1 TV show", "2 albums": what to call a number of things of one type in a sentence.
const NOUN = { book: 'book', movie: 'movie', tv: 'TV show', videogame: 'video game', boardgame: 'board game', video: 'video', music: 'record' };
const typeWord = (type, n, list = []) => {
  let w = NOUN[type] || TYPES[type].label.toLowerCase();
  if (type === 'music' && list.length && list.every((e) => isVinyl(e.data))) w = 'album';
  if (type === 'video' && list.length && list.every((e) => isChannel(e.data))) w = 'channel';
  return n === 1 ? w : `${w}s`;
};
const card = (e, extra = {}) => ({ ...shelfCardItem(e.data), id: e.id, r: typeof e.data.rating === 'number' ? e.data.rating : null, ...extra });
const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : 0; };

/**
 * Work out the slides. opts: { from, to, heading, types: [type keys], sections: [section keys], owner, title, host }
 * Returns { stats, slides: [{ kind, ... }] }. Sections with nothing to show are left out.
 */
export function buildRecap(entries, opts) {
  const types = Array.isArray(opts.types) && opts.types.length ? opts.types : TYPE_KEYS;
  const on = new Set(opts.sections || RECAP_DEFAULT);
  const s = computeStats(entries, null, { from: opts.from, to: opts.to, types });
  const range = rangeText(opts.from, opts.to);
  const slides = [];
  const anything = s.count || s.plays || s.gameHours || s.episodes;
  const coverPool = (s.topRated.length >= 3 ? [...s.topRated, ...[...s.finished].reverse().filter((e) => !s.topRated.includes(e))] : [...s.finished].reverse());
  const ofType = (type) => s.finished.filter((e) => e.data.type === type);
  const summary = s.byType.map((t) => `${t.count} ${typeWord(t.type, t.count, ofType(t.type))}`);

  if (on.has('intro')) slides.push({ kind: 'intro', heading: opts.heading || 'My recap', range, summary, items: coverPool.slice(0, 7).map((e) => card(e)) });

  // By the numbers: the headline tiles, and a small chart of when things were finished.
  if (on.has('numbers') && anything) {
    let tiles = [
      { n: s.count, f: 'int', l: 'finished', k: 'count' },
      s.started && { n: s.started, f: 'int', l: 'started', k: 'started' },
      s.pages && { n: s.pages, f: 'int', l: 'pages read', k: 'pages' },
      s.movieMinutes && { n: s.movieMinutes, f: 'min', l: 'of movies', k: 'movies' },
      s.episodes && { n: s.episodes, f: 'int', l: 'TV episodes', k: 'episodes' },
      s.gameHours && { n: s.gameHours, f: 'h', l: 'of video games', k: 'hours' },
      s.plays && { n: s.plays, f: 'int', l: s.plays === 1 ? 'board game play' : 'board game plays', k: 'plays' },
      s.avgRating != null && { n: s.avgRating, f: 'stars', l: 'average rating', k: 'rating' },
    ].filter(Boolean);
    const chart = s.count > 1 && s.timeline.length > 1;
    // With the chart there's room for six tiles: keep the ones that say the most, in their usual order.
    if (chart && tiles.length > 6) {
      const keep = new Set(['count', 'rating', 'pages', 'movies', 'episodes', 'plays', 'hours', 'started'].filter((k) => tiles.some((t) => t.k === k)).slice(0, 6));
      tiles = tiles.filter((t) => keep.has(t.k));
    }
    slides.push({
      kind: 'numbers', heading: 'By the numbers', range, tiles,
      ...(chart && { bars: s.timeline.map((b) => ({ l: b.label, n: b.count })), busiest: s.busiest?.label || '', weekly: s.timeline.length <= 6 }),
    });
  }

  // Everything finished, on one bookcase: a shelf (or more) per media type, biggest type first.
  if (on.has('shelf') && s.count) {
    const groups = s.byType.map((t) => ({ type: t.type, label: TYPES[t.type].plural, count: t.count, items: ofType(t.type).reverse().map((e) => card(e)) }));
    slides.push({ kind: 'shelf', heading: 'Everything I finished', line: `Finished ${s.count} ${s.count === 1 ? 'thing' : 'things'}`, extra: '', groups });
  }

  // Favourites, with the highlights (first, latest, longest book) underneath.
  if (on.has('favourites')) {
    const verb = (e) => (TYPES[e.data.type] || TYPES.book).verb.toLowerCase();
    const day = (d) => { const [, m, dd] = String(d).slice(0, 10).split('-').map(Number); return `${MONTHS[m - 1]} ${dd}`; };
    const notes = [
      s.first && { k: 'First up', item: card(s.first), note: `${verb(s.first)} ${day(s.first.data.dateFinished)}` },
      s.last && s.last !== s.first && { k: 'Most recent', item: card(s.last), note: `${verb(s.last)} ${day(s.last.data.dateFinished)}` },
      s.longestBook && s.longestBook !== s.first && s.longestBook !== s.last && { k: 'Longest book', item: card(s.longestBook), note: `${num(s.longestBook.data.details.pages).toLocaleString('en-US')} pages` },
    ].filter(Boolean);
    if (s.topRated.length) slides.push({ kind: 'favourites', heading: 'Favourites', items: s.topRated.slice(0, 4).map((e) => card(e)), notes: s.count > 1 ? notes : [] });
    else if (notes.length >= 2) slides.push({ kind: 'highlights', heading: 'Highlights', list: notes });
  }

  // What you came back to: genres and people, and the games you played most.
  if (on.has('repeats') && (s.topGenres.length || s.topCreators.length || s.mostPlayed.length || s.mostHours.length)) {
    const played = [
      ...s.mostPlayed.slice(0, 3).map((x) => card(x.e, { n: x.n, u: 'plays' })),
      ...s.mostHours.slice(0, 3).map((x) => card(x.e, { n: Math.round(x.n * 10) / 10, u: 'hours' })),
    ];
    // At most three games: board games first, then at least one video game if there are any.
    const games = s.mostHours.length && s.mostPlayed.length ? [...played.filter((p) => p.u === 'plays').slice(0, 2), ...played.filter((p) => p.u === 'hours').slice(0, 1)] : played.slice(0, 3);
    const room = games.length ? 3 : 5;
    slides.push({ kind: 'repeats', heading: 'What I kept coming back to', genres: s.topGenres.slice(0, room), creators: s.topCreators.slice(0, games.length ? 2 : 4), games });
  }

  if (on.has('outro')) slides.push({ kind: 'outro', heading: anything ? "That's a wrap" : 'A quiet one', range, host: opts.host || '', items: coverPool.slice(0, 5).map((e) => card(e)) });

  return { stats: s, slides };
}

/** The cover pictures a set of slides needs (this site's own copies, so the canvas can still be saved). */
export function recapImages(slides) {
  const srcs = new Set();
  const add = (it) => it?.src && srcs.add(it.src);
  for (const sl of slides) {
    (sl.items || []).forEach(add);
    (sl.games || []).forEach(add);
    (sl.groups || []).forEach((g) => g.items.forEach(add));
    (sl.list || []).forEach((h) => add(h.item));
    (sl.notes || []).forEach((h) => add(h.item));
  }
  return [...srcs];
}
