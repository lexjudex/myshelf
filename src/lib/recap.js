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
const NOUN = { book: 'book', movie: 'movie', tv: 'TV show', videogame: 'video game', boardgame: 'board game', video: 'video', music: 'record', craft: 'craft' };
const typeWord = (type, n, list = []) => {
  let w = NOUN[type] || TYPES[type].label.toLowerCase();
  if (type === 'music' && list.length && list.every((e) => isVinyl(e.data))) w = 'album';
  if (type === 'video' && list.length && list.every((e) => isChannel(e.data))) w = 'channel';
  return n === 1 ? w : `${w}s`;
};
const card = (e, extra = {}) => ({ ...shelfCardItem(e.data), id: e.id, r: typeof e.data.rating === 'number' ? e.data.rating : null, ...extra });
const num = (v) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : 0; };

/**
 * Work out the slides. opts: { from, to, heading, types: [type keys], sections: [section keys], owner, title, host,
 * edits }. edits, per slide, is what someone changed with that slide's Edit button:
 *   intro:      { heading, summary: false, covers: false }
 *   numbers:    { hide: [tile keys], chart: false }
 *   shelf:      { hide: [item ids], labels: false }
 *   favourites: { hide: [item ids], notes: [note keys to hide] }
 *   repeats:    { genres: false, people: false, games: false }
 *   outro:      { heading, link: false }
 * Returns { stats, slides: [{ kind, section, ... }], options } where options lists, per slide, what its editor can
 * offer for this period (the tiles, the items, the favourites to choose from). Slides with nothing to show are
 * left out.
 */
export function buildRecap(entries, opts) {
  const types = Array.isArray(opts.types) && opts.types.length ? opts.types : TYPE_KEYS;
  const on = new Set(opts.sections || RECAP_DEFAULT);
  const ed = opts.edits || {};
  const edit = (k) => ed[k] || {};
  const s = computeStats(entries, null, { from: opts.from, to: opts.to, types });
  const range = rangeText(opts.from, opts.to);
  const slides = [];
  const options = {};
  const anything = s.count || s.plays || s.gameHours || s.episodes;
  const coverPool = (s.topRated.length >= 3 ? [...s.topRated, ...[...s.finished].reverse().filter((e) => !s.topRated.includes(e))] : [...s.finished].reverse());
  const ofType = (type) => s.finished.filter((e) => e.data.type === type);
  const summary = s.byType.map((t) => `${t.count} ${typeWord(t.type, t.count, ofType(t.type))}`);

  // Title
  {
    const e = edit('intro');
    const heading = String(e.heading || '').trim() || opts.heading || 'My recap';
    options.intro = { heading: opts.heading || 'My recap' };
    if (on.has('intro')) {
      slides.push({
        kind: 'intro', section: 'intro', heading, range, summary: e.summary === false ? [] : summary,
        items: e.covers === false ? [] : coverPool.slice(0, 7).map((x) => card(x)), plain: e.covers === false,
      });
    }
  }

  // By the numbers: the headline tiles, and a small chart of when things were finished.
  if (anything) {
    const e = edit('numbers');
    const all = [
      { n: s.count, f: 'int', l: 'finished', k: 'count' },
      s.started && { n: s.started, f: 'int', l: 'started', k: 'started' },
      s.pages && { n: s.pages, f: 'int', l: 'pages read', k: 'pages' },
      s.movieMinutes && { n: s.movieMinutes, f: 'min', l: 'of movies', k: 'movies' },
      s.episodes && { n: s.episodes, f: 'int', l: 'TV episodes', k: 'episodes' },
      s.gameHours && { n: s.gameHours, f: 'h', l: 'of video games', k: 'hours' },
      s.plays && { n: s.plays, f: 'int', l: s.plays === 1 ? 'board game play' : 'board game plays', k: 'plays' },
      s.avgRating != null && { n: s.avgRating, f: 'stars', l: 'average rating', k: 'rating' },
    ].filter(Boolean);
    const hasChart = s.count > 1 && s.timeline.length > 1;
    const chart = hasChart && e.chart !== false;
    let tiles = all.filter((t) => !(e.hide || []).includes(t.k));
    // With the chart there's room for six tiles: keep the ones that say the most, in their usual order.
    if (chart && tiles.length > 6) {
      const keep = new Set(['count', 'rating', 'pages', 'movies', 'episodes', 'plays', 'hours', 'started'].filter((k) => tiles.some((t) => t.k === k)).slice(0, 6));
      tiles = tiles.filter((t) => keep.has(t.k));
    }
    options.numbers = { tiles: all.map((t) => ({ k: t.k, l: t.l })), chart: hasChart, max: chart ? 6 : 8 };
    if (on.has('numbers') && (tiles.length || chart)) {
      slides.push({
        kind: 'numbers', section: 'numbers', heading: 'By the numbers', range, tiles,
        ...(chart && { bars: s.timeline.map((b) => ({ l: b.label, n: b.count })), busiest: s.busiest?.label || '', weekly: s.timeline.length <= 6 }),
      });
    }
  }

  // Everything finished, on one bookcase: a shelf (or more) per media type, biggest type first.
  if (s.count) {
    const e = edit('shelf');
    const hide = new Set(e.hide || []);
    options.shelf = { items: s.byType.flatMap((t) => ofType(t.type).reverse().map((x) => ({ id: x.id, t: x.data.title, ty: t.type }))) };
    const groups = s.byType.map((t) => {
      const items = ofType(t.type).reverse().filter((x) => !hide.has(x.id)).map((x) => card(x));
      return { type: t.type, label: TYPES[t.type].plural, count: items.length, items };
    }).filter((g) => g.items.length);
    const shown = groups.reduce((n, g) => n + g.count, 0);
    if (on.has('shelf') && shown) {
      slides.push({ kind: 'shelf', section: 'shelf', heading: 'Everything I finished', line: `Finished ${s.count} ${s.count === 1 ? 'thing' : 'things'}`, extra: '', groups, labels: e.labels !== false });
    }
  }

  // Favourites, with the highlights (first, latest, longest book) underneath.
  {
    const e = edit('favourites');
    const hide = new Set(e.hide || []);
    const hideNotes = new Set(e.notes || []);
    const verb = (x) => (TYPES[x.data.type] || TYPES.book).verb.toLowerCase();
    const day = (d) => { const [, m, dd] = String(d).slice(0, 10).split('-').map(Number); return `${MONTHS[m - 1]} ${dd}`; };
    const allNotes = [
      s.first && { key: 'first', k: 'First up', item: card(s.first), note: `${verb(s.first)} ${day(s.first.data.dateFinished)}` },
      s.last && s.last !== s.first && { key: 'last', k: 'Most recent', item: card(s.last), note: `${verb(s.last)} ${day(s.last.data.dateFinished)}` },
      s.longestBook && s.longestBook !== s.first && s.longestBook !== s.last && { key: 'longest', k: 'Longest book', item: card(s.longestBook), note: `${num(s.longestBook.data.details.pages).toLocaleString('en-US')} pages` },
    ].filter(Boolean);
    const usable = s.count > 1 ? allNotes : [];
    const notes = usable.filter((n) => !hideNotes.has(n.key));
    // Up to four favourites, from the top eight rated. Unticking one lets the next come in.
    const candidates = s.topRated.slice(0, 8);
    const picked = candidates.filter((x) => !hide.has(x.id)).slice(0, 4);
    options.favourites = {
      items: candidates.map((x) => ({ id: x.id, t: x.data.title, r: x.data.rating, on: picked.includes(x) })),
      notes: usable.map((n) => ({ key: n.key, l: `${n.k}: ${n.item.t}` })),
    };
    if (on.has('favourites')) {
      if (picked.length) slides.push({ kind: 'favourites', section: 'favourites', heading: 'Favourites', items: picked.map((x) => card(x)), notes });
      else if (notes.length >= 1 && (candidates.length || notes.length >= 2)) slides.push({ kind: 'highlights', section: 'favourites', heading: 'Highlights', list: notes });
    }
  }

  // What you came back to: genres and people, and the games you played most.
  {
    const e = edit('repeats');
    const played = [
      ...s.mostPlayed.slice(0, 3).map((x) => card(x.e, { n: x.n, u: 'plays' })),
      ...s.mostHours.slice(0, 3).map((x) => card(x.e, { n: Math.round(x.n * 10) / 10, u: 'hours' })),
    ];
    // At most three games: board games first, then at least one video game if there are any.
    const allGames = s.mostHours.length && s.mostPlayed.length ? [...played.filter((p) => p.u === 'plays').slice(0, 2), ...played.filter((p) => p.u === 'hours').slice(0, 1)] : played.slice(0, 3);
    const games = e.games === false ? [] : allGames;
    const genresOn = e.genres !== false && s.topGenres.length > 0, peopleOn = e.people !== false && s.topCreators.length > 0;
    // Fewer sections on the slide leave room for longer lists.
    const sections = [genresOn, peopleOn, games.length > 0].filter(Boolean).length;
    const room = sections === 1 ? 7 : sections === 2 ? 4 : 3;
    options.repeats = { genres: s.topGenres.length > 0, people: s.topCreators.length > 0, games: allGames.length > 0 };
    if (on.has('repeats') && sections) {
      slides.push({
        kind: 'repeats', section: 'repeats', heading: 'What I kept coming back to',
        genres: genresOn ? s.topGenres.slice(0, room) : [], creators: peopleOn ? s.topCreators.slice(0, games.length ? 2 : room - 1) : [], games,
      });
    }
  }

  // Closing slide
  {
    const e = edit('outro');
    const auto = anything ? "That's a wrap" : 'A quiet one';
    options.outro = { heading: auto, link: Boolean(opts.host) };
    if (on.has('outro')) {
      slides.push({ kind: 'outro', section: 'outro', heading: String(e.heading || '').trim() || auto, range, host: e.link === false ? '' : opts.host || '', items: coverPool.slice(0, 5).map((x) => card(x)) });
    }
  }

  return { stats: s, slides, options };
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
