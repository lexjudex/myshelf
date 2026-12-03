// Stats and year in review: everything the /stats/ page shows, worked out from the public items.
// Pure functions (no database), so the page and the tests share them.
import { TYPES, TYPE_KEYS } from './types.js';
import { activityTotal, activityYears } from './counters.js';

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Dates are saved as YYYY-MM-DD (sometimes a full ISO time). Read the parts straight from the text so a time
// zone can never move an item into the next month or year.
const yearOf = (d) => (/^\d{4}/.test(String(d || '')) ? Number(String(d).slice(0, 4)) : null);
const monthOf = (d) => {
  const m = /^\d{4}-(\d{2})/.exec(String(d || ''));
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 12 ? n - 1 : null;
};
const num = (v) => {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const isFinished = (e) => e.data.status === 'finished';

/** Years with something finished, started or added, newest first. */
export function statYears(entries) {
  const set = new Set();
  for (const e of entries) {
    const d = e.data;
    for (const y of [isFinished(e) && yearOf(d.dateFinished), d.dateStarted && yearOf(d.dateStarted), ...activityYears(d)]) if (y) set.add(y);
  }
  return [...set].sort((a, b) => b - a);
}

/** The year the page opens on: this year if anything happened in it, else the latest year that has. Null = all time. */
export function defaultYear(years, now = new Date()) {
  const y = now.getUTCFullYear();
  return years.includes(y) ? y : years[0] ?? null;
}

function topCounts(values, n) {
  const counts = new Map();
  for (const v of values) {
    const k = String(v || '').trim();
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  }
  return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, n);
}

/**
 * Stats for one year (a number) or all time (null).
 * A year counts what you finished that year (by Date finished) and what you started that year.
 */
export function computeStats(entries, year = null) {
  const inYear = (d) => year == null || yearOf(d) === year;
  const finished = entries
    .filter((e) => isFinished(e) && (year == null || inYear(e.data.dateFinished)))
    .sort((a, b) => String(a.data.dateFinished || '').localeCompare(String(b.data.dateFinished || '')));
  const started = year == null ? entries.filter((e) => e.data.status !== 'want').length
    : entries.filter((e) => e.data.dateStarted && inYear(e.data.dateStarted)).length;
  const abandoned = entries.filter((e) => e.data.status === 'abandoned' && (year == null || inYear(e.data.dateStarted || e.data.dateAdded))).length;

  const byType = TYPE_KEYS.map((type) => ({ type, label: TYPES[type].plural, count: finished.filter((e) => e.data.type === type).length }))
    .filter((t) => t.count > 0)
    .sort((a, b) => b.count - a.count);

  // Over time: by month for a year; by year for all time (only items with a Date finished can be placed).
  let timeline;
  if (year != null) {
    timeline = MONTHS.map((label) => ({ label, count: 0, types: {} }));
    for (const e of finished) {
      const m = monthOf(e.data.dateFinished);
      if (m == null) continue;
      timeline[m].count++;
      timeline[m].types[e.data.type] = (timeline[m].types[e.data.type] || 0) + 1;
    }
  } else {
    const years = [...new Set(finished.map((e) => yearOf(e.data.dateFinished)).filter(Boolean))].sort((a, b) => a - b);
    const all = years.length ? Array.from({ length: years.at(-1) - years[0] + 1 }, (_, i) => years[0] + i) : [];
    timeline = all.map((y) => ({ label: String(y), count: 0, types: {} }));
    for (const e of finished) {
      const t = timeline.find((x) => x.label === String(yearOf(e.data.dateFinished)));
      if (!t) continue;
      t.count++;
      t.types[e.data.type] = (t.types[e.data.type] || 0) + 1;
    }
  }
  const busiest = timeline.reduce((best, t) => (t.count > (best?.count || 0) ? t : best), null);

  const rated = finished.filter((e) => typeof e.data.rating === 'number' && e.data.rating > 0);
  const avgRating = rated.length ? Math.round((rated.reduce((s, e) => s + e.data.rating, 0) / rated.length) * 10) / 10 : null;
  // Ratings to the whole star (½ stars round up), 1 to 5.
  const ratings = [1, 2, 3, 4, 5].map((stars) => ({ stars, count: rated.filter((e) => Math.min(5, Math.ceil(e.data.rating)) === stars).length }));

  const of = (type) => finished.filter((e) => e.data.type === type);
  const books = of('book');
  const pages = books.reduce((s, e) => s + num(e.data.details?.pages), 0);
  const movieMinutes = of('movie').reduce((s, e) => s + num(e.data.details?.runtime), 0);
  // TV episodes: the ones you logged as you watched (Next episode, or the editor), plus whole shows you finished
  // without logging any. A year counts the episodes logged that year.
  const logged = (e) => activityTotal(e.data, 'episodes', year);
  const episodes = entries.filter((e) => e.data.type === 'tv').reduce((s, e) => {
    const hasLog = activityTotal(e.data, 'episodes') > 0;
    if (hasLog) return s + logged(e);
    return s + (finished.includes(e) ? num(e.data.details?.episodes) : 0);
  }, 0);
  // Plays and hours: every board game and video game, whatever its status. All time uses the totals on each
  // item; a year adds up what you logged that year (the +1 buttons, or raising the number in the editor).
  const playsOf = (e) => (year == null ? Number(e.data.plays) || 0 : activityTotal(e.data, 'plays', year));
  const hoursOf = (e) => (year == null ? Number(e.data.hoursPlayed) || 0 : activityTotal(e.data, 'hours', year));
  const mostPlayed = entries.filter((e) => e.data.type === 'boardgame' && playsOf(e) > 0)
    .map((e) => ({ e, n: playsOf(e) })).sort((a, b) => b.n - a.n || String(a.e.data.title).localeCompare(String(b.e.data.title)));
  const mostHours = entries.filter((e) => e.data.type === 'videogame' && hoursOf(e) > 0)
    .map((e) => ({ e, n: hoursOf(e) })).sort((a, b) => b.n - a.n || String(a.e.data.title).localeCompare(String(b.e.data.title)));
  const plays = mostPlayed.reduce((t, x) => t + x.n, 0);
  const gameHours = Math.round(mostHours.reduce((t, x) => t + x.n, 0) * 4) / 4;
  const longestBook = books.filter((e) => num(e.data.details?.pages)).sort((a, b) => num(b.data.details.pages) - num(a.data.details.pages))[0] || null;

  const topRated = [...rated].sort((a, b) => b.data.rating - a.data.rating || String(b.data.dateFinished || '').localeCompare(String(a.data.dateFinished || ''))).slice(0, 8);
  const topGenres = topCounts(finished.flatMap((e) => e.data.genres || []), 6);
  // Creators you came back to: at least two finished things.
  const topCreators = topCounts(finished.map((e) => e.data.creator), 6).filter((c) => c.count > 1);

  const dated = finished.filter((e) => yearOf(e.data.dateFinished));
  return {
    year,
    finished,
    count: finished.length,
    started,
    abandoned,
    byType,
    timeline,
    busiest: busiest && busiest.count > 0 ? busiest : null,
    avgRating,
    ratedCount: rated.length,
    ratings,
    pages,
    movieMinutes,
    episodes,
    plays,
    gameHours,
    mostPlayed: mostPlayed.slice(0, 6),
    mostHours: mostHours.slice(0, 6),
    longestBook,
    topRated,
    topGenres,
    topCreators,
    first: year != null ? dated[0] || null : null,
    last: year != null ? dated.at(-1) || null : null,
  };
}

/** "1,234" */
export const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');

/** Minutes as "12 h" (or "45 min" under an hour). */
export function fmtHours(min) {
  if (!min) return '0 h';
  return min < 60 ? `${min} min` : `${fmtNum(Math.round(min / 60))} h`;
}
