// Recaps: draws one slide (or one frame of the video) on a canvas, 1080×1920 like a phone story.
// Every part of a slide comes in with a short animation. `time` is seconds since the slide started; pass
// Infinity (the default) for the finished slide, which is what the JPG pictures use.
// Drawn in the site's colours, like the year-in-review picture (year-card.js) and the shelf picture (shelf-card.js).
import { TYPES } from './types.js';
import { placeholder } from './shelf-card.js';

export const RECAP_W = 1080;
export const RECAP_H = 1920;
export const RECAP_FPS = 30;
export const FADE = 0.45;              // seconds two slides overlap in the video
const LEN = { intro: 3.6, numbers: 4, type: 3.6, timeline: 3.8, favourites: 4, genres: 3.8, played: 3.8, highlights: 3.8, outro: 3.6 };

const FONT = '"Plus Jakarta Sans Variable", "Plus Jakarta Sans", system-ui, -apple-system, "Segoe UI", sans-serif';
const LEFT = 84, MAXW = RECAP_W - LEFT * 2;
const PLANK = 24, GAP = 16, HEADROOM = 20;

// ───────── helpers ─────────
const ease = (x) => 1 - Math.pow(1 - x, 3);
const prog = (time, delay, dur = 0.6) => (time === Infinity ? 1 : ease(Math.min(1, Math.max(0, (time - delay) / dur))));
/** Draw with a fade-and-rise: p from 0 (hidden) to 1 (in place). */
function enter(ctx, p, fn, dy = 46) {
  if (p <= 0) return;
  ctx.save();
  ctx.globalAlpha *= p;
  ctx.translate(0, (1 - p) * dy);
  fn();
  ctx.restore();
}
function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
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
/** Word-wrap into at most maxLines lines (the last one clipped with …). */
function wrap(ctx, text, maxW, maxLines = 2) {
  const lines = [];
  let line = '';
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = word; } else line = test;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) lines.splice(maxLines - 1, lines.length, lines.slice(maxLines - 1).join(' '));
  return lines.map((l) => clip(ctx, l, maxW));
}
/** The biggest font size (from max down to min) at which text fits in maxW. Sets ctx.font. */
function fit(ctx, text, weight, max, min, maxW) {
  let size = max;
  ctx.font = `${weight} ${size}px ${FONT}`;
  while (size > min && ctx.measureText(String(text || '')).width > maxW) { size -= 4; ctx.font = `${weight} ${size}px ${FONT}`; }
  return size;
}
const starText = (r) => (r ? '★'.repeat(Math.floor(r)) + (r - Math.floor(r) >= 0.5 ? '½' : '') : '');

/** A cover (or the coloured stand-in when there's no picture), with a soft shadow. */
function cover(ctx, it, images, x, y, w, h, radius = 6) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 12;
  ctx.fillStyle = '#000';
  roundRect(ctx, x, y, w, h, radius);
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();
  const img = it.src && images.get(it.src);
  if (img) ctx.drawImage(img, x, y, w, h);
  else placeholder(ctx, it, x, y, w, h);
  ctx.restore();
}

function theme(opts) {
  const dark = opts.mode !== 'light';
  return {
    dark,
    accent: /^#[0-9a-f]{6}$/i.test(opts.accent || '') ? opts.accent : '#d99a4e',
    ink: dark ? '#f4ede1' : '#2a2219',
    soft: dark ? 'rgba(244,237,225,0.66)' : 'rgba(42,34,25,0.66)',
    panel: dark ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.05)',
    bg: dark ? '#1e1f22' : '#ece7de',
  };
}

function background(ctx, c, index) {
  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, RECAP_W, RECAP_H);
  // The glow moves from slide to slide so the video doesn't feel static.
  const spots = [[0.9, 0.02], [0.08, 0.12], [0.95, 0.55], [0.1, 0.92], [0.85, 0.98]];
  const [gx, gy] = spots[index % spots.length];
  const g = ctx.createRadialGradient(RECAP_W * gx, RECAP_H * gy, 10, RECAP_W * gx, RECAP_H * gy, RECAP_W * 1.05);
  g.addColorStop(0, `${c.accent}55`);
  g.addColorStop(1, `${c.accent}00`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, RECAP_W, RECAP_H);
}

function eyebrow(ctx, c, opts, time) {
  enter(ctx, prog(time, 0, 0.5), () => {
    ctx.fillStyle = c.accent;
    ctx.font = `800 28px ${FONT}`;
    try { ctx.letterSpacing = '5px'; } catch {}
    ctx.fillText(clip(ctx, (opts.owner ? `${opts.owner}'s shelf` : opts.title || 'MyShelf').toUpperCase(), MAXW), LEFT, 200);
    try { ctx.letterSpacing = '0px'; } catch {}
  }, 0);
  // Little progress dashes, top right: which slide this is.
  if (opts.total > 1) {
    const n = opts.total, w = Math.min(36, 300 / n), gap = 8, x0 = RECAP_W - LEFT - n * w - (n - 1) * gap;
    for (let i = 0; i < n; i++) {
      ctx.fillStyle = i === opts.index ? c.accent : c.panel.replace(/0\.05+\)/, '0.16)');
      roundRect(ctx, x0 + i * (w + gap), 186, w, 6, 3);
      ctx.fill();
    }
  }
}

function heading(ctx, c, text, sub, time, y = 330) {
  enter(ctx, prog(time, 0.1), () => {
    ctx.fillStyle = c.ink;
    const size = fit(ctx, text, 800, 104, 64, MAXW);
    ctx.fillText(clip(ctx, text, MAXW), LEFT, y);
    if (sub) {
      ctx.fillStyle = c.soft;
      ctx.font = `500 40px ${FONT}`;
      ctx.fillText(clip(ctx, sub, MAXW), LEFT, y + Math.max(58, size * 0.62));
    }
  });
}

/** Pack items (shelfCardItem shapes) onto shelves of width w at book height h; returns rows of indexes. */
function pack(items, h, w, maxRows = Infinity) {
  const rows = [];
  let row = [], used = 0;
  for (let i = 0; i < items.length; i++) {
    const iw = items[i].a * items[i].s * h;
    if (row.length && used + GAP + iw > w) {
      rows.push(row);
      if (rows.length === maxRows) return rows;
      row = []; used = 0;
    }
    used += (row.length ? GAP : 0) + iw;
    row.push(i);
  }
  if (row.length) rows.push(row);
  return rows;
}
/** The biggest book height (≤ maxH) that fits everything; otherwise as many as fit at the smallest size. */
export function layoutShelves(items, w, hSpace, maxH = 460, minH = 90) {
  const maxS = Math.max(1, ...items.map((i) => i.s));
  const rowsFor = (h) => Math.max(1, Math.floor(hSpace / (h * maxS + HEADROOM + PLANK)));
  for (let h = maxH; h >= minH; h -= 4) {
    const rows = pack(items, h, w);
    if (rows.length <= rowsFor(h)) return { h, rows };
  }
  return { h: minH, rows: pack(items, minH, w, rowsFor(minH)) };
}

function plank(ctx, x, y, w) {
  const wood = ctx.createLinearGradient(0, y, 0, y + PLANK);
  wood.addColorStop(0, '#77706a');
  wood.addColorStop(0.12, '#38332f');
  wood.addColorStop(1, '#151312');
  ctx.fillStyle = wood;
  ctx.fillRect(x, y, w, PLANK);
}

/** Items standing on glossy shelves inside a dark case, rising in one after another. */
function bookcase(ctx, c, items, images, top, bottom, time, delay = 0.35) {
  const caseX = 44, caseW = RECAP_W - 88, inner = caseW - 64;
  const { h, rows } = layoutShelves(items, inner, bottom - top - 30);
  const maxS = Math.max(1, ...items.map((i) => i.s));
  const rowH = h * maxS + HEADROOM + PLANK;
  const caseH = Math.min(bottom - top, rows.length * rowH + 30);
  const caseY = top + Math.round((bottom - top - caseH) / 2);
  enter(ctx, prog(time, delay - 0.15, 0.5), () => {
    ctx.fillStyle = c.dark ? '#110f0e' : '#2a2421';
    roundRect(ctx, caseX, caseY, caseW, caseH, 20);
    ctx.fill();
  }, 0);
  const shown = rows.reduce((n, r) => n + r.length, 0);
  let k = 0;
  rows.forEach((row, r) => {
    const plankY = caseY + 15 + (r + 1) * rowH - PLANK;
    const used = row.reduce((s, i) => s + items[i].a * items[i].s * h, 0) + (row.length - 1) * GAP;
    let x = caseX + 32 + (inner - used) / 2;
    for (const i of row) {
      const it = items[i];
      const ih = h * it.s, iw = ih * it.a;
      const d = delay + Math.min(k * 0.08, (1.3 * k) / Math.max(1, shown));
      const xx = x;
      enter(ctx, prog(time, d, 0.5), () => cover(ctx, it, images, xx, plankY - ih, iw, ih, 3), 60);
      x += iw + GAP;
      k++;
    }
    enter(ctx, prog(time, delay - 0.1, 0.5), () => plank(ctx, caseX, plankY, caseW), 0);
  });
  return { shown, bottom: caseY + caseH };
}

// ───────── the slides ─────────
const DRAW = {
  intro(ctx, sl, c, images, time) {
    const items = sl.items || [];
    if (items.length) {
      // A fan of covers, the middle one tallest.
      const n = items.length, mid = (n - 1) / 2;
      const order = items.map((it, i) => ({ it, i, dist: Math.abs(i - mid) })).sort((a, b) => b.dist - a.dist);
      for (const { it, i, dist } of order) {
        const h = 470 - dist * 46, w = h * it.a;
        const cx = RECAP_W / 2 + (i - mid) * Math.min(150, 760 / Math.max(1, n - 1));
        const cy = 800 + dist * 26;
        const p = prog(time, 0.15 + dist * 0.12, 0.7);
        if (p <= 0) continue;
        ctx.save();
        ctx.globalAlpha *= p;
        ctx.translate(cx, cy + (1 - p) * 120);
        ctx.rotate(((i - mid) * 6 * Math.PI) / 180);
        cover(ctx, it, images, -w / 2, -h / 2, w, h, 6);
        ctx.restore();
      }
    } else {
      enter(ctx, prog(time, 0.1), () => {
        ctx.fillStyle = `${c.accent}33`;
        ctx.beginPath(); ctx.arc(RECAP_W / 2, 800, 260, 0, Math.PI * 2); ctx.fill();
      });
    }
    enter(ctx, prog(time, 0.6, 0.7), () => {
      ctx.fillStyle = c.ink;
      const size = fit(ctx, sl.heading, 800, 150, 80, MAXW);
      ctx.textAlign = 'center';
      ctx.fillText(sl.heading, RECAP_W / 2, 1290);
      ctx.fillStyle = c.accent;
      ctx.font = `700 46px ${FONT}`;
      ctx.fillText(clip(ctx, sl.range, MAXW), RECAP_W / 2, 1290 + size * 0.5 + 30);
      ctx.fillStyle = c.soft;
      ctx.font = `500 38px ${FONT}`;
      wrap(ctx, sl.summary.join(' · '), MAXW, 3).forEach((l, i) => ctx.fillText(l, RECAP_W / 2, 1290 + size * 0.5 + 110 + i * 54));
      ctx.textAlign = 'left';
    });
  },

  numbers(ctx, sl, c, images, time) {
    heading(ctx, c, sl.heading, sl.range, time);
    const tiles = sl.tiles.slice(0, 8);
    const cols = tiles.length <= 3 ? 1 : 2, gap = 26;
    const tw = (MAXW - gap * (cols - 1)) / cols, th = cols === 1 ? 300 : 236;
    const rows = Math.ceil(tiles.length / cols);
    const top = Math.max(470, 470 + (1700 - 470 - rows * (th + gap)) / 2.5);
    tiles.forEach((t, i) => {
      const x = LEFT + (i % cols) * (tw + gap), y = top + Math.floor(i / cols) * (th + gap);
      const d = 0.3 + i * 0.09;
      enter(ctx, prog(time, d), () => {
        ctx.fillStyle = c.panel;
        roundRect(ctx, x, y, tw, th, 28);
        ctx.fill();
        // Count up from zero.
        const v = t.n * prog(time, d + 0.1, 1.3);
        const text = t.f === 'stars' ? `${v.toFixed(1)}★`
          : t.f === 'min' ? (t.n < 60 ? `${Math.round(v)} min` : `${Math.round(v / 60).toLocaleString('en-US')} h`)
            : t.f === 'h' ? `${(t.n < 10 ? Math.round(v * 10) / 10 : Math.round(v)).toLocaleString('en-US')} h`
              : Math.round(v).toLocaleString('en-US');
        ctx.fillStyle = t.f === 'stars' ? c.accent : c.ink;
        fit(ctx, text, 800, cols === 1 ? 128 : 96, 48, tw - 64);
        ctx.fillText(text, x + 34, y + th * 0.56);
        ctx.fillStyle = c.soft;
        ctx.font = `500 ${cols === 1 ? 40 : 34}px ${FONT}`;
        ctx.fillText(clip(ctx, t.l, tw - 64), x + 34, y + th * 0.56 + (cols === 1 ? 70 : 58));
      });
    });
  },

  type(ctx, sl, c, images, time) {
    enter(ctx, prog(time, 0.05), () => {
      ctx.fillStyle = c.accent;
      ctx.font = `800 34px ${FONT}`;
      try { ctx.letterSpacing = '3px'; } catch {}
      ctx.fillText(sl.heading.toUpperCase(), LEFT, 290);
      try { ctx.letterSpacing = '0px'; } catch {}
    });
    heading(ctx, c, sl.line, sl.extra, time, 390);
    const { shown } = bookcase(ctx, c, sl.items, images, 520, 1690, time);
    if (shown < sl.items.length) {
      enter(ctx, prog(time, 1.4), () => {
        ctx.fillStyle = c.soft;
        ctx.font = `600 34px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.fillText(`+ ${sl.items.length - shown} more`, RECAP_W / 2, 1750);
        ctx.textAlign = 'left';
      });
    }
  },

  timeline(ctx, sl, c, images, time) {
    heading(ctx, c, sl.heading, sl.busiest ? `Busiest: ${sl.busiest.replace(/ ’\d\d$/, '')}` : '', time);
    const bars = sl.bars, n = bars.length, top = 620, bottom = 1500;
    const cw = MAXW / n, bw = Math.min(90, cw * 0.62), max = Math.max(1, ...bars.map((b) => b.n));
    enter(ctx, prog(time, 0.25, 0.4), () => {
      ctx.fillStyle = c.panel.replace(/0\.05+\)/, '0.2)');
      ctx.fillRect(LEFT, bottom, MAXW, 3);
    }, 0);
    bars.forEach((b, i) => {
      const p = prog(time, 0.35 + i * (0.9 / n), 0.8);
      const full = b.n ? Math.max(10, (b.n / max) * (bottom - top - 80)) : 4;
      const h = full * p, x = LEFT + i * cw + (cw - bw) / 2;
      ctx.fillStyle = b.l === sl.busiest ? c.accent : `${c.accent}aa`;
      roundRect(ctx, x, bottom - h, bw, h, Math.min(10, h / 2));
      ctx.fill();
      ctx.textAlign = 'center';
      if (b.n && p > 0.6) {
        ctx.fillStyle = c.ink;
        ctx.font = `800 ${n > 8 ? 30 : 40}px ${FONT}`;
        ctx.fillText(String(b.n), x + bw / 2, bottom - h - 18);
      }
      ctx.fillStyle = c.soft;
      ctx.font = `600 ${n > 8 ? 24 : 30}px ${FONT}`;
      const [m, yr] = b.l.split(' ');
      enter(ctx, prog(time, 0.3), () => {
        ctx.fillText(sl.weekly ? b.l : m.slice(0, 3), x + bw / 2, bottom + 46);
        if (!sl.weekly && yr) ctx.fillText(yr, x + bw / 2, bottom + 80);
      }, 0);
      ctx.textAlign = 'left';
    });
    if (sl.weekly) {
      enter(ctx, prog(time, 0.9), () => {
        ctx.fillStyle = c.soft;
        ctx.font = `500 32px ${FONT}`;
        ctx.fillText('Weeks starting', LEFT, bottom + 140);
      });
    }
  },

  favourites(ctx, sl, c, images, time) {
    heading(ctx, c, sl.heading, '', time);
    const [first, ...rest] = sl.items;
    const h1 = rest.length ? 560 : 820, w1 = Math.min(MAXW * 0.8, h1 * first.a), hh = w1 / first.a;
    enter(ctx, prog(time, 0.3, 0.7), () => {
      cover(ctx, first, images, (RECAP_W - w1) / 2, 410, w1, hh, 8);
      ctx.fillStyle = c.accent;
      ctx.beginPath(); ctx.arc((RECAP_W - w1) / 2 + 6, 416, 44, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = c.dark ? '#1e1f22' : '#fff';
      ctx.font = `800 46px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillText('1', (RECAP_W - w1) / 2 + 6, 432);
      ctx.fillStyle = c.ink;
      fit(ctx, first.t, 800, 58, 40, MAXW);
      ctx.fillText(clip(ctx, first.t, MAXW), RECAP_W / 2, 410 + hh + 80);
      // Stars, then who made it, centred together on one line.
      const stars = starText(first.r), sep = stars && first.c ? '  ·  ' : '';
      ctx.font = `700 44px ${FONT}`;
      const sw = ctx.measureText(stars + sep).width;
      ctx.font = `500 40px ${FONT}`;
      const by = clip(ctx, first.c || '', MAXW - sw);
      const total = sw + ctx.measureText(by).width;
      ctx.textAlign = 'left';
      ctx.fillStyle = c.accent;
      ctx.font = `700 44px ${FONT}`;
      ctx.fillText(stars + sep, RECAP_W / 2 - total / 2, 410 + hh + 140);
      ctx.fillStyle = c.soft;
      ctx.font = `500 40px ${FONT}`;
      ctx.fillText(by, RECAP_W / 2 - total / 2 + sw, 410 + hh + 140);
      ctx.textAlign = 'left';
    });
    let y = 410 + hh + 200;
    const rowH = Math.min(140, (1760 - y) / Math.max(1, rest.length));
    rest.forEach((it, i) => {
      enter(ctx, prog(time, 0.8 + i * 0.12), () => {
        const ch = rowH - 18, cw = ch * it.a;
        ctx.fillStyle = c.soft;
        ctx.font = `800 40px ${FONT}`;
        ctx.fillText(String(i + 2), LEFT, y + ch / 2 + 14);
        cover(ctx, it, images, LEFT + 60, y, cw, ch, 4);
        const tx = LEFT + 60 + Math.max(cw, ch * 0.7) + 28, tw = RECAP_W - LEFT - tx;
        ctx.fillStyle = c.ink;
        ctx.font = `700 38px ${FONT}`;
        ctx.fillText(clip(ctx, it.t, tw), tx, y + ch / 2 - 4);
        ctx.fillStyle = c.accent;
        ctx.font = `700 32px ${FONT}`;
        ctx.fillText(starText(it.r), tx, y + ch / 2 + 40);
      });
      y += rowH;
    });
  },

  genres(ctx, sl, c, images, time) {
    enter(ctx, prog(time, 0.1), () => {
      ctx.fillStyle = c.ink;
      ctx.font = `800 92px ${FONT}`;
      wrap(ctx, sl.heading, MAXW, 2).forEach((l, i) => ctx.fillText(l, LEFT, 330 + i * 104));
    });
    let y = 600, k = 0;
    const list = (label, rows) => {
      if (!rows.length) return;
      const max = Math.max(...rows.map((r) => r.count));
      enter(ctx, prog(time, 0.3 + k * 0.08), () => {
        ctx.fillStyle = c.accent;
        ctx.font = `800 30px ${FONT}`;
        try { ctx.letterSpacing = '3px'; } catch {}
        ctx.fillText(label.toUpperCase(), LEFT, y);
        try { ctx.letterSpacing = '0px'; } catch {}
      });
      y += 40; k++;
      for (const r of rows) {
        const d = 0.35 + k * 0.08, yy = y;
        enter(ctx, prog(time, d), () => {
          ctx.fillStyle = c.ink;
          ctx.font = `700 42px ${FONT}`;
          ctx.fillText(clip(ctx, r.name, MAXW - 120), LEFT, yy + 46);
          ctx.fillStyle = c.soft;
          ctx.textAlign = 'right';
          ctx.fillText(String(r.count), LEFT + MAXW, yy + 46);
          ctx.textAlign = 'left';
          ctx.fillStyle = c.panel;
          roundRect(ctx, LEFT, yy + 66, MAXW, 14, 7); ctx.fill();
          ctx.fillStyle = c.accent;
          roundRect(ctx, LEFT, yy + 66, Math.max(14, (r.count / max) * MAXW * prog(time, d + 0.15, 0.9)), 14, 7); ctx.fill();
        });
        y += 112; k++;
      }
      y += 60;
    };
    list('Top genres', sl.genres || []);
    list('People I came back to', sl.creators || []);
  },

  played(ctx, sl, c, images, time) {
    heading(ctx, c, sl.heading, '', time);
    let y = 440, k = 0;
    const list = (label, rows, unit) => {
      if (!rows.length) return;
      enter(ctx, prog(time, 0.25 + k * 0.08), () => {
        ctx.fillStyle = c.accent;
        ctx.font = `800 30px ${FONT}`;
        try { ctx.letterSpacing = '3px'; } catch {}
        ctx.fillText(label.toUpperCase(), LEFT, y);
        try { ctx.letterSpacing = '0px'; } catch {}
      });
      y += 36; k++;
      const rowH = 150;
      for (const it of rows) {
        const yy = y;
        enter(ctx, prog(time, 0.3 + k * 0.1), () => {
          const ch = rowH - 24, cw = ch * it.a;
          cover(ctx, it, images, LEFT, yy, cw, ch, 4);
          const tx = LEFT + Math.max(cw, ch) + 30;
          ctx.fillStyle = c.ink;
          ctx.font = `700 40px ${FONT}`;
          ctx.fillText(clip(ctx, it.t, RECAP_W - LEFT - tx - 200), tx, yy + ch / 2 + 14);
          ctx.fillStyle = c.accent;
          ctx.font = `800 44px ${FONT}`;
          ctx.textAlign = 'right';
          ctx.fillText(unit(it.n), RECAP_W - LEFT, yy + ch / 2 + 14);
          ctx.textAlign = 'left';
        });
        y += rowH; k++;
      }
      y += 50;
    };
    list('Board games', sl.board || [], (n) => `${n.toLocaleString('en-US')}×`);
    list('Video games', sl.video || [], (n) => `${n.toLocaleString('en-US')} h`);
  },

  highlights(ctx, sl, c, images, time) {
    heading(ctx, c, sl.heading, '', time);
    const rowH = 380;
    sl.list.forEach((h, i) => {
      const y = 450 + i * rowH;
      enter(ctx, prog(time, 0.3 + i * 0.18), () => {
        const ch = 320, cw = Math.min(340, ch * h.item.a);
        cover(ctx, h.item, images, LEFT, y, cw, ch, 6);
        const tx = LEFT + cw + 44, tw = RECAP_W - LEFT - tx;
        ctx.fillStyle = c.accent;
        ctx.font = `800 30px ${FONT}`;
        try { ctx.letterSpacing = '3px'; } catch {}
        ctx.fillText(h.k.toUpperCase(), tx, y + 90);
        try { ctx.letterSpacing = '0px'; } catch {}
        ctx.fillStyle = c.ink;
        ctx.font = `800 52px ${FONT}`;
        const lines = wrap(ctx, h.item.t, tw, 2);
        lines.forEach((l, j) => ctx.fillText(l, tx, y + 160 + j * 62));
        ctx.fillStyle = c.soft;
        ctx.font = `500 36px ${FONT}`;
        ctx.fillText(clip(ctx, h.note, tw), tx, y + 160 + lines.length * 62 + 20);
      });
    });
  },

  outro(ctx, sl, c, images, time) {
    const items = sl.items || [];
    if (items.length) {
      const h = 380;
      let widths = items.map((it) => it.a * h);
      const total = widths.reduce((a, b) => a + b, 0) + (items.length - 1) * GAP;
      const scale = Math.min(1, (RECAP_W - 120) / total);
      let x = (RECAP_W - total * scale) / 2;
      const plankY = 980;
      items.forEach((it, i) => {
        const w = widths[i] * scale, hh = h * scale, xx = x;
        enter(ctx, prog(time, 0.2 + i * 0.1), () => cover(ctx, it, images, xx, plankY - hh, w, hh, 3), 70);
        x += w + GAP * scale;
      });
      enter(ctx, prog(time, 0.1, 0.5), () => plank(ctx, 0, plankY, RECAP_W), 0);
    }
    enter(ctx, prog(time, 0.6, 0.7), () => {
      ctx.textAlign = 'center';
      ctx.fillStyle = c.ink;
      fit(ctx, sl.heading, 800, 130, 70, MAXW);
      ctx.fillText(sl.heading, RECAP_W / 2, 1280);
      ctx.fillStyle = c.soft;
      ctx.font = `500 42px ${FONT}`;
      ctx.fillText(clip(ctx, sl.range, MAXW), RECAP_W / 2, 1356);
      if (sl.host) {
        ctx.fillStyle = c.accent;
        ctx.font = `700 42px ${FONT}`;
        ctx.fillText(clip(ctx, `More at ${sl.host}`, MAXW), RECAP_W / 2, 1520);
      }
      ctx.textAlign = 'left';
    });
  },
};

/**
 * Draw one slide. opts: { accent, mode, owner, title, images: Map(src → image), index, total }.
 * time: seconds since the slide began (Infinity = finished).
 */
export function drawRecapSlide(ctx, slide, opts = {}, time = Infinity) {
  const c = theme(opts);
  const images = opts.images || new Map();
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  background(ctx, c, opts.index || 0);
  eyebrow(ctx, c, opts, time);
  (DRAW[slide.kind] || (() => {}))(ctx, slide, c, images, time);
  ctx.restore();
}

/** When each slide starts in the video, and how long the whole thing runs (seconds). */
export function recapTiming(slides) {
  const starts = [];
  let t = 0;
  slides.forEach((s, i) => {
    starts.push(t);
    t += (LEN[s.kind] || 3.6) - (i < slides.length - 1 ? FADE : 0);
  });
  return { starts, total: t };
}

/** One frame of the video at `time` seconds: the slide that's on, cross-fading into the next. */
export function drawRecapFrame(ctx, slides, opts, time, timing = recapTiming(slides)) {
  const { starts } = timing;
  // The slide underneath is the last one that has finished fading in.
  let i = 0;
  while (i + 1 < starts.length && time >= starts[i + 1] + FADE) i++;
  const base = { ...opts, total: slides.length };
  drawRecapSlide(ctx, slides[i], { ...base, index: i }, time - starts[i]);
  const next = i + 1;
  if (next < slides.length) {
    const fadeAt = starts[next];
    // Slide i's own length ends FADE after the next one starts, so the overlap is [starts[next], starts[next] + FADE].
    if (time >= fadeAt) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, (time - fadeAt) / FADE);
      drawRecapSlide(ctx, slides[next], { ...base, index: next }, time - fadeAt);
      ctx.restore();
    }
  }
}
