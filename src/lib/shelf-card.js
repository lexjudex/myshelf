// "Save as image" on a collection page: a 1080×1350 picture of the collection, every item standing with its
// cover facing out on glossy shelves, as many as fit. Drawn in the browser in the site's colours, like the
// year-in-review picture (year-card.js) and the link-preview card (share-card.js).
import { TYPES, isVinyl } from './types.js';

export const SHELF_CARD_W = 1080;
export const SHELF_CARD_H = 1350;

const FONT = '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
const PLANK = 22;      // shelf board thickness
const GAP = 14;        // space between covers
const HEADROOM = 18;   // space above the tallest item on each shelf
const MIN_H = 70;      // smallest a book may be drawn before we stop fitting more in

// How tall each kind of thing stands next to a book (1), roughly as the 3D shelves draw them.
const HEIGHT = { book: 1, movie: 1.1, tv: 1.1, videogame: 1.02, boardgame: 1.2, video: 0.82, music: 0.86 };

/** What the picture needs from each item: { t, c, ty, a (width / height), s (height vs a book), src? }. */
export function shelfCardItem(d) {
  const t = TYPES[d.type] || TYPES.book;
  const vinyl = isVinyl(d);
  const a = Number(d.coverAspect) > 0 ? Math.min(2, Math.max(0.4, Number(d.coverAspect))) : vinyl ? 1 : t.aspect;
  const src = typeof d.shelfCover === 'string' && d.shelfCover.startsWith('/') ? d.shelfCover : '';
  return { t: String(d.title || ''), c: String(d.creator || ''), ty: d.type, a, s: vinyl ? 1.18 : HEIGHT[d.type] || 1, ...(src && { src }) };
}

/** Pack items into shelves of width w at book height h. Returns rows of indexes, stopping at maxRows. */
function pack(items, h, w, maxRows) {
  const rows = [];
  let row = [], used = 0;
  for (let i = 0; i < items.length; i++) {
    const iw = items[i].a * items[i].s * h;
    if (row.length && used + GAP + iw > w) {
      rows.push(row);
      if (rows.length === maxRows) return rows;
      row = [];
      used = 0;
    }
    used += (row.length ? GAP : 0) + iw;
    row.push(i);
  }
  if (row.length) rows.push(row);
  return rows;
}

/**
 * Choose the biggest book height that fits every item in the space; if even the smallest size can't, fit as
 * many as possible at that size. Returns { h, rows } (rows of item indexes). Pure, so it's tested on its own.
 */
export function layoutShelfCard(items, w, hSpace) {
  const maxS = Math.max(1, ...items.map((i) => i.s));
  const rowsFor = (h) => Math.max(1, Math.floor((hSpace + 0) / (h * maxS + HEADROOM + PLANK)));
  for (let h = 300; h >= MIN_H; h -= 2) {
    const rows = pack(items, h, w, Infinity);
    if (rows.length <= rowsFor(h)) return { h, rows };
  }
  return { h: MIN_H, rows: pack(items, MIN_H, w, rowsFor(MIN_H)) };
}

/** How many items the picture can show at most (to load only those covers). */
export function shelfCardFits(items) {
  const { rows } = layoutShelfCard(items, SHELF_CARD_W - 72 - 56, SHELF_CARD_H - 96 - (104 + 44 + 70) - 24);
  return rows.reduce((n, r) => n + r.length, 0);
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function clip(ctx, text, maxW) {
  text = String(text || '');
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** A cover with no picture: the type's colour with the title on it, like the shelves draw it. */
export function placeholder(ctx, it, x, y, w, h) {
  const base = (TYPES[it.ty] || TYPES.book).color;
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, base);
  g.addColorStop(1, '#00000066');
  ctx.fillStyle = base;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  if (w < 34) return;
  const size = Math.max(10, Math.min(20, Math.round(w / 7)));
  ctx.fillStyle = '#f4ede1';
  ctx.font = `700 ${size}px ${FONT}`;
  // Up to three lines of title, word-wrapped.
  const words = it.t.split(/\s+/);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > w - 14 && line) { lines.push(line); line = word; } else line = test;
  }
  if (line) lines.push(line);
  lines.slice(0, 3).forEach((l, i) => ctx.fillText(clip(ctx, i === 2 && lines.length > 3 ? `${l}…` : l, w - 14), x + 7, y + 8 + size * (i + 1.1)));
}

/**
 * opts: { name, owner, title, accent, mode, count, items: [shelfCardItem], images: Map(src → HTMLImageElement), host }
 */
export function drawShelfCard(ctx, opts = {}) {
  const W = SHELF_CARD_W, H = SHELF_CARD_H;
  const dark = opts.mode !== 'light';
  const accent = /^#[0-9a-f]{6}$/i.test(opts.accent || '') ? opts.accent : '#d99a4e';
  const ink = dark ? '#f4ede1' : '#2a2219';
  const soft = dark ? 'rgba(244,237,225,0.68)' : 'rgba(42,34,25,0.68)';
  const left = 64, maxW = W - left * 2;
  const items = opts.items || [];
  const images = opts.images || new Map();

  ctx.fillStyle = dark ? '#1e1f22' : '#ece7de';
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.9, 0, 10, W * 0.9, 0, W * 0.9);
  glow.addColorStop(0, `${accent}55`);
  glow.addColorStop(1, `${accent}00`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Heading
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = accent;
  ctx.font = `800 24px ${FONT}`;
  try { ctx.letterSpacing = '4px'; } catch {}
  ctx.fillText(clip(ctx, (opts.owner ? `${opts.owner}'s shelf` : opts.title || 'MyShelf').toUpperCase(), maxW), left, 104);
  try { ctx.letterSpacing = '0px'; } catch {}
  ctx.fillStyle = ink;
  let size = 80;
  ctx.font = `800 ${size}px ${FONT}`;
  while (size > 44 && ctx.measureText(opts.name || '').width > maxW) { size -= 4; ctx.font = `800 ${size}px ${FONT}`; }
  ctx.fillText(clip(ctx, opts.name || 'My collection', maxW), left, 104 + size + 6);

  // The bookcase: a dark panel with shelves, filled from the top.
  const caseTop = 104 + size + 70, caseBottom = H - 96, caseX = 36, caseW = W - 72;
  const inner = caseW - 56;
  const { h, rows } = layoutShelfCard(items, inner, caseBottom - caseTop - 24);
  const shown = rows.reduce((n, r) => n + r.length, 0);
  const count = opts.count ?? items.length;
  ctx.fillStyle = soft;
  ctx.font = `500 30px ${FONT}`;
  const sub = shown < count ? `${count} items · ${shown} shown` : `${count} item${count === 1 ? '' : 's'}`;
  ctx.fillText(sub, left, 104 + size + 50);

  const maxS = Math.max(1, ...items.map((i) => i.s));
  const rowH = h * maxS + HEADROOM + PLANK;
  const caseH = Math.min(caseBottom - caseTop, rows.length * rowH + 24);
  // A short collection sits in the middle of the space left, not stuck to the top.
  const caseY = caseTop + Math.max(0, Math.round((caseBottom - caseTop - caseH) / 2));
  ctx.fillStyle = dark ? '#110f0e' : '#2a2421';
  roundRect(ctx, caseX, caseY, caseW, caseH, 16);
  ctx.fill();

  rows.forEach((row, r) => {
    const plankY = caseY + 12 + (r + 1) * rowH - PLANK;
    // Items stand on the board, left to right.
    let x = caseX + 28;
    for (const i of row) {
      const it = items[i];
      const ih = h * it.s, iw = ih * it.a;
      const y = plankY - ih;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 6;
      ctx.fillStyle = '#000';
      ctx.fillRect(x, y, iw, ih);
      ctx.restore();
      const img = it.src && images.get(it.src);
      if (img) ctx.drawImage(img, x, y, iw, ih);
      else placeholder(ctx, it, x, y, iw, ih);
      x += iw + GAP;
    }
    const wood = ctx.createLinearGradient(0, plankY, 0, plankY + PLANK);
    wood.addColorStop(0, '#6f6964');
    wood.addColorStop(0.12, '#36322f');
    wood.addColorStop(1, '#171514');
    ctx.fillStyle = wood;
    ctx.fillRect(caseX, plankY, caseW, PLANK);
  });

  if (opts.host) {
    ctx.fillStyle = soft;
    ctx.font = `600 24px ${FONT}`;
    ctx.fillText(clip(ctx, opts.host, maxW), left, H - 44);
  }
}
