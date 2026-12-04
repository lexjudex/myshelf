// ───────── Counters: TV season/episode, video game hours, board game plays ─────────
// Stored on the item: progress.season (TV, with progress.at as the episode), hoursPlayed (video games) and
// plays (board games). The server keeps two more fields itself, so the editor can't get them wrong:
//   activity:   [{ d: 'YYYY-MM-DD', k: 'plays' | 'hours' | 'episodes', n }]  what went up on which day, so the
//               Stats page can tell what happened in a given year (newest last, capped at MAX_ACTIVITY)
//   progressAt: ISO time of the last counter or progress change, so friends' feeds can show it as news.
// Pure functions (no database), so the server, the pages and the tests share them.

export const MAX_ACTIVITY = 400;

const int = (v) => {
  if (v === '' || v == null) return null;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 1e6) : null;
};
/** Hours to the nearest quarter hour (so 1.25 h is fine, 1.2371 isn't stored). */
const hours = (v) => {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.min(Math.round(n * 4) / 4, 1e5) : null;
};

/** Tidy the counter fields the editor sent. Fields that don't belong to the item's type are dropped. */
export function cleanCounters(item) {
  const plays = item.type === 'boardgame' ? int(item.plays) : null;
  if (plays) item.plays = plays; else delete item.plays;
  const h = item.type === 'videogame' ? hours(item.hoursPlayed) : null;
  if (h) item.hoursPlayed = h; else delete item.hoursPlayed;
  if (item.progress && typeof item.progress === 'object') {
    const s = item.type === 'tv' ? int(item.progress.season) : null;
    if (s) item.progress.season = s; else delete item.progress.season;
  }
  return item;
}

/** One number for "how far along" a TV show is, so two positions can be compared. */
const tvPos = (it) => {
  const p = it?.progress;
  if (!p || p.at == null || p.at === '') return null;
  return { season: Number(p.season) || 0, at: Number(p.at) || 0 };
};

/** What went up between two versions of an item: [{ k, n }] (episodes, plays, hours). */
export function counterChanges(before = {}, after = {}) {
  const out = [];
  if (after.type === 'boardgame') {
    const d = (Number(after.plays) || 0) - (Number(before?.plays) || 0);
    if (d) out.push({ k: 'plays', n: d });
  }
  if (after.type === 'videogame') {
    const d = Math.round(((Number(after.hoursPlayed) || 0) - (Number(before?.hoursPlayed) || 0)) * 4) / 4;
    if (d) out.push({ k: 'hours', n: d });
  }
  if (after.type === 'tv') {
    const a = tvPos(before), b = tvPos(after);
    if (b && (!a || a.season !== b.season || a.at !== b.at)) {
      // Same season: the episodes in between. A new season: count one (we can't know how many you skipped).
      // Going backwards (fixing a typo) takes episodes off again.
      const n = !a ? 0 : a.season === b.season ? b.at - a.at : b.season > a.season ? 1 : 0;
      out.push({ k: 'episodes', n });
    }
  }
  return out;
}

/** Apply counterChanges to the server-kept fields of `after` (activity, progressAt). Returns `after`. */
export function recordCounters(before, after, { today, now = new Date().toISOString() } = {}) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(today || '')) ? today : now.slice(0, 10);
  let log = Array.isArray(before?.activity) ? before.activity.filter((a) => a && a.d && a.k && Number.isFinite(a.n)).map((a) => ({ ...a })) : [];
  // A brand-new entry (typed in or imported) brings its totals with it: they aren't news from today.
  const changes = before ? counterChanges(before, after) : [];
  for (const { k, n } of changes) {
    if (n > 0) {
      const last = log.at(-1);
      if (last && last.d === day && last.k === k) last.n = Math.round((last.n + n) * 4) / 4;
      else log.push({ d: day, k, n });
    } else if (n < 0) {
      // Taking some back (a mistaken +1): undo the newest entries of that kind first.
      let left = -n;
      for (let i = log.length - 1; i >= 0 && left > 0; i--) {
        if (log[i].k !== k) continue;
        const take = Math.min(left, log[i].n);
        log[i].n = Math.round((log[i].n - take) * 4) / 4;
        left = Math.round((left - take) * 4) / 4;
      }
      log = log.filter((a) => a.n > 0);
    }
  }
  if (log.length > MAX_ACTIVITY) log = log.slice(-MAX_ACTIVITY);
  if (log.length) after.activity = log; else delete after.activity;
  // Something visible moved (also a new season, or the first episode you log): that's news for friends.
  const moved = changes.some((c) => c.n > 0 || (c.k === 'episodes' && c.n === 0));
  if (moved) after.progressAt = now;
  else if (before?.progressAt) after.progressAt = before.progressAt;
  else delete after.progressAt;
  return after;
}

/** The next step for a quick "+1" button: returns the changed fields, or null if the item can't do that. */
export function bump(item, what, by = 1) {
  if (what === 'plays' && item.type === 'boardgame') return { plays: Math.max(0, (Number(item.plays) || 0) + Math.round(by)) };
  if (what === 'hours' && item.type === 'videogame') return { hoursPlayed: Math.max(0, Math.round(((Number(item.hoursPlayed) || 0) + Number(by)) * 4) / 4) };
  if (item.type === 'tv' && (what === 'episode' || what === 'season')) {
    const p = { ...(item.progress || {}) };
    const at = Number(p.at) || 0;
    if (what === 'season') return { progress: { ...p, season: (Number(p.season) || 1) + 1, at: 1, of: undefined } };
    // At the last episode of a season you told us the length of: on to episode 1 of the next season.
    if (by > 0 && p.season && Number(p.of) > 0 && at >= Number(p.of)) return { progress: { ...p, season: Number(p.season) + 1, at: 1, of: undefined } };
    return { progress: { ...p, at: Math.max(0, at + Math.round(by)) } };
  }
  return null;
}

/** "Season 2, episode 5" / "Episode 5 of 10" for TV; null when nothing's logged. */
export function tvText(item) {
  const p = item?.progress;
  if (item?.type !== 'tv' || !p || p.at == null || p.at === '') return null;
  const of = Number(p.of) > 0 ? ` of ${p.of}` : '';
  return p.season ? `Season ${p.season}, episode ${p.at}${of}` : `Episode ${p.at}${of}`;
}

export const fmtHrs = (h) => {
  const n = Number(h) || 0;
  const s = Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return `${s} ${n === 1 ? 'hour' : 'hours'}`;
};

/** "Played 12 times" / "42 hours played": the counter line for board and video games, or null. */
export function counterText(item) {
  if (item?.type === 'boardgame' && Number(item.plays) > 0) return `Played ${item.plays === 1 ? 'once' : item.plays === 2 ? 'twice' : `${Number(item.plays).toLocaleString('en-US')} times`}`;
  if (item?.type === 'videogame' && Number(item.hoursPlayed) > 0) return `${fmtHrs(item.hoursPlayed)} played`;
  return null;
}

/** What a friend's feed says changed: "Season 2, episode 5", "Played 12 times", "42 hours played". */
export function updateText(item) {
  if (item?.type === 'tv' && ['in-progress', 'abandoned'].includes(item.status)) return tvText(item);
  return counterText(item);
}

/** Sum of one kind of activity, optionally only in one year. */
export function activityTotal(item, k, year = null) {
  // year: a number, null (all time), or { from, to } (YYYY-MM-DD, both ends included) for a recap's date range.
  const inPeriod = year == null ? () => true
    : typeof year === 'object' ? (d) => String(d).slice(0, 10) >= (year.from || '') && String(d).slice(0, 10) <= (year.to || '9999')
      : (d) => String(d).slice(0, 4) === String(year);
  return (Array.isArray(item?.activity) ? item.activity : [])
    .filter((a) => a.k === k && inPeriod(a.d))
    .reduce((s, a) => s + (Number(a.n) || 0), 0);
}

/** Years that have any activity (for the Stats page's year buttons). */
export const activityYears = (item) => (Array.isArray(item?.activity) ? item.activity : []).map((a) => Number(String(a.d).slice(0, 4))).filter((y) => y > 1900);
