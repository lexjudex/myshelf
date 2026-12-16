// Shared media-type config. Keep keys in sync with functions/api/_lib/types.js.
export const TYPES = {
  book:      { label: 'Book',       plural: 'Books',       creator: 'Author',    verb: 'Read',    doing: 'Reading',   want: 'Want to read',   dropped: "Didn't finish",  aspect: 2 / 3, color: '#8a3b2e' },
  movie:     { label: 'Movie',      plural: 'Movies',      creator: 'Director',  verb: 'Watched', doing: 'Watching',  want: 'Want to watch',  dropped: 'Stopped watching', aspect: 2 / 3, color: '#2e4a6b' },
  tv:        { label: 'TV Show',    plural: 'TV Shows',    creator: 'Creator',   verb: 'Watched', doing: 'Watching',  want: 'Want to watch',  dropped: 'Stopped watching', aspect: 2 / 3, color: '#4b3b6b' },
  music:     { label: 'Music',      plural: 'Music',       creator: 'Artist',    verb: 'Listened',doing: 'On repeat', want: 'Want to listen', dropped: 'Not for me',  aspect: 1,     color: '#2f5e4e' },
  videogame: { label: 'Video Game', plural: 'Video Games', creator: 'Developer', verb: 'Played',  doing: 'Playing',   want: 'Want to play',   dropped: 'Gave up',  aspect: 3 / 4, color: '#6b4b1f' },
  boardgame: { label: 'Board Game', plural: 'Board Games', creator: 'Designer',  verb: 'Played',  doing: 'Playing',   want: 'Want to play',   dropped: 'Not for me',  aspect: 1,     color: '#5e2f45' },
};

// YouTube: videos and channels (details.kind says which). Channels stand square on the shelf, videos widescreen.
TYPES.video = { label: 'YouTube', plural: 'YouTube', creator: 'Channel', verb: 'Watched', doing: 'Watching', want: 'Want to watch', dropped: 'Stopped watching', aspect: 16 / 9, color: '#7a2424' };

// Crafts: things you made (puzzles, drawings, meals…). No search: you add a photo of it, and its page is a fridge
// covered in polaroids instead of shelves (src/components/Fridge.astro). Only two statuses: In progress and Complete.
TYPES.craft = { label: 'Craft', plural: 'Crafts', creator: 'Made by', verb: 'Completed', doing: 'In progress', want: 'Want to make', dropped: 'Set aside', aspect: 1, color: '#b5523b' };
export const CRAFT_STATUSES = ['in-progress', 'finished'];
/** Tags offered for crafts before you've made any of your own. */
export const CRAFT_TAGS = ['Puzzles', 'Drawing', 'Painting', 'Meals', 'Baking', 'Knitting', 'Sewing', 'LEGO', 'Woodwork'];

export const TYPE_KEYS = Object.keys(TYPES);
export const isChannel = (item) => item?.type === 'video' && String(item.details?.kind || '').toLowerCase() === 'channel';

export const STATUS_LABEL = (type, status) => {
  const t = TYPES[type] || TYPES.book;
  return { want: t.want, 'in-progress': t.doing, finished: t.verb, abandoned: t.dropped || 'Abandoned' }[status] || status;
};

// Readable labels for the `details` object.
export const DETAIL_LABELS = {
  pages: 'Pages', isbn: 'ISBN', publisher: 'Publisher',
  runtime: 'Runtime', seasons: 'Seasons', episodes: 'Episodes', network: 'Network',
  tracks: 'Tracks', kind: 'Format', label: 'Label',
  platforms: 'Platforms', developers: 'Developers', publishers: 'Publishers',
  players: 'Players', bestPlayers: 'Best with', playtime: 'Play time', minAge: 'Age', weight: 'Complexity', bggRank: 'BGG rank',
  mechanics: 'Mechanics', designers: 'Designers',
  cast: 'Cast',
  channel: 'Channel', subscribers: 'Subscribers', videos: 'Videos', handle: 'Handle',
};

// Internal values used for filtering; not shown as their own rows on item pages.
export const HIDDEN_DETAILS = new Set(['minPlayers', 'maxPlayers', 'recPlayers', 'minPlaytime', 'maxPlaytime']);

export function complexityLabel(w) {
  const n = parseFloat(w);
  if (!Number.isFinite(n) || n <= 0) return '';
  return n < 2 ? 'Light' : n <= 3 ? 'Medium' : 'Heavy';
}

export function formatDetail(key, value, details = {}) {
  if (value == null || value === '') return '';
  if (key === 'weight') { const n = parseFloat(value); return Number.isFinite(n) ? `${complexityLabel(n)} (${n.toFixed(2)} / 5)` : String(value); }
  if (key === 'bestPlayers') return (Array.isArray(value) ? value : [value]).join(', ') + ' players';
  if (key === 'minAge') return `${value}+`;
  if (key === 'playtime' && details.minPlaytime && details.maxPlaytime && details.minPlaytime !== details.maxPlaytime) return `${details.minPlaytime}–${details.maxPlaytime} min`;
  if (Array.isArray(value)) return value.join(', ');
  if (key === 'runtime') return `${value} min`;
  if (key === 'subscribers' || key === 'videos') return Number.isFinite(Number(value)) ? Number(value).toLocaleString('en-US') : String(value);
  if (key === 'playtime') return `${value} min`;
  return String(value);
}

export function stars(rating) {
  if (rating == null) return '';
  const full = Math.floor(rating);
  const half = rating - full >= 0.5;
  return '★'.repeat(full) + (half ? '½' : '');
}

// Music drawn as a vinyl record sleeve instead of a CD case: albums, compilations and playlists
// (from Spotify or MusicBrainz). Singles, songs, EPs and anything without a kind stay CDs.
export const VINYL_KINDS = new Set(['album', 'compilation', 'playlist']);
export const isVinyl = (item) => item?.type === 'music' && VINYL_KINDS.has(String(item.details?.kind || '').trim().toLowerCase());

// ───────── Progress: pages for books, episodes for TV, sessions for legacy / campaign board games ─────────
// Stored on the item as progress: { at, of, unit? } (unit: board games' campaign unit, or 'minutes' for an audiobook). The total defaults to the
// book's page count or the show's episode count from its details, so usually you only type where you are.
export const LEGACY_UNITS = ['games', 'chapters', 'months', 'scenarios', 'missions'];
/** A board game you play through as a campaign: ticked in the editor, or BGG's "Legacy Game" mechanic. */
export const isLegacy = (item) => item?.type === 'boardgame' && (item.legacy === true || (item.details?.mechanics || []).some((m) => /legacy/i.test(String(m))));
/** Can this item track progress at all (any status)? */
export const tracksProgress = (item) => item?.type === 'book' || item?.type === 'tv' || isLegacy(item);
/** A book you're listening to: its progress is audiobook time (progress.unit 'minutes'), not pages. */
export const isAudiobook = (item) => item?.type === 'book' && item.progress?.unit === 'minutes';
/** 200 → "3h 20m", 45 → "45m", 180 → "3h". */
export function fmtListen(min) {
  const n = Math.max(0, Math.round(Number(min) || 0));
  const h = Math.floor(n / 60), m = n % 60;
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`;
}
/** 200 → "3:20", for the editor's time boxes. */
export const toClock = (min) => (min == null || min === '' ? '' : `${Math.floor(Number(min) / 60)}:${String(Math.round(Number(min)) % 60).padStart(2, '0')}`);
/** What you type in a time box → minutes: "3:20", "3h 20m", "3h", "45m", "3.5" (hours). null if it isn't a time. */
export function parseListen(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (!s) return null;
  let m = s.match(/^(\d+):([0-5]?\d)(?::[0-5]\d)?$/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  m = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?|s)?)?)?$/);
  if (m && (m[1] || m[2])) return Math.round(Number(m[1] || 0) * 60) + Number(m[2] || 0);
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s) * 60);
  return null;
}
/** The total a new progress entry starts with: pages or episodes from the details. */
export function progressTotal(item) {
  if (isAudiobook(item)) return null; // the page count isn't a length in time
  if (item?.type === 'tv' && item.progress?.season) return null; // the show's episode count is for all seasons
  const n = parseInt(item?.type === 'book' ? item.details?.pages : item?.type === 'tv' ? item.details?.episodes : '', 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}
/** What to draw: { at, of, pct, text } for items you're in the middle of (or stopped), else null. */
export function progressOf(item) {
  if (!tracksProgress(item)) return null;
  // Campaign games show it while you've played them at all (Played included); books and shows only mid-way.
  const legacy = item.type === 'boardgame';
  if (!(['in-progress', 'abandoned'].includes(item.status) || (legacy && item.status === 'finished'))) return null;
  const p = item.progress || {};
  const at = Number(p.at);
  if (!Number.isFinite(at) || at < 0 || p.at == null || p.at === '') return null;
  const of = Number(p.of) > 0 ? Number(p.of) : progressTotal(item);
  const pct = of ? Math.max(0, Math.min(100, Math.round((at / of) * 100))) : null;
  const unit = LEGACY_UNITS.includes(p.unit) ? p.unit : 'games';
  const text = isAudiobook(item) ? `${fmtListen(at)}${of ? ` of ${fmtListen(of)}` : ' listened'}`
    : item.type === 'book' ? `Page ${at}${of ? ` of ${of}` : ''}`
    : item.type === 'tv' ? (p.season ? `Season ${p.season}, episode ${at}${of ? ` of ${of}` : ''}` : `Episode ${at}${of ? ` of ${of}` : ''}`)
    : `${at}${of ? ` of ${of}` : ''} ${at === 1 && !of ? unit.replace(/s$/, '') : unit}`;
  if (legacy && item.status === 'finished' && pct === 100) return null; // campaign done: nothing left to show
  return { at, of, pct, text };
}
