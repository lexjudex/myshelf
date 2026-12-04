// "Make a recap" on the Stats page: pick a month or a year, the media types and the slides, watch a preview,
// then save the slides as JPG pictures or as an MP4 video. Everything is drawn and encoded here in the browser.
import { buildRecap, recapPeriods, recapImages, localDay, RECAP_SECTIONS, RECAP_DEFAULT } from '../lib/recap.js';
import { drawRecapSlide, drawRecapFrame, recapTiming, RECAP_W, RECAP_H, RECAP_FPS, FADE } from '../lib/recap-slides.js';
import { TYPES, TYPE_KEYS } from '../lib/types.js';
import { makeZip } from '../lib/zip.js';
import { loadImages } from './save-picture.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const isPhone = () => matchMedia('(pointer: coarse)').matches;
const fontsReady = () => document.fonts.load('800 80px "Plus Jakarta Sans Variable"').catch(() => {});

// ───────── saving ─────────

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

/**
 * Share files on a phone (the share sheet can post them all at once); returns false if it can't.
 * Browsers only open the share sheet within a few seconds of a tap. Making a video takes longer, so when the
 * browser says no (NotAllowedError) this throws a NeedsTap error, and the dialog shows a Share button instead.
 * save(): the computer way (download), offered next to that button.
 */
class NeedsTap extends Error {
  constructor(files, save) { super('Tap Share to send it'); this.files = files; this.save = save; }
}
async function share(files, title, save) {
  if (!isPhone() || !navigator.canShare?.({ files })) return false;
  try { await navigator.share({ files, title }); } catch (err) {
    if (err?.name === 'NotAllowedError') throw new NeedsTap(files, save);
    if (err?.name !== 'AbortError') throw err;
  }
  return true;
}

/** Every slide as a full-size JPG. */
async function saveJpgs(slides, draw, base, onProgress) {
  const canvas = document.createElement('canvas');
  canvas.width = RECAP_W;
  canvas.height = RECAP_H;
  const ctx = canvas.getContext('2d');
  const files = [];
  for (let i = 0; i < slides.length; i++) {
    drawRecapSlide(ctx, slides[i], { ...draw, index: i, total: slides.length });
    const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the picture'))), 'image/jpeg', 0.92));
    files.push(new File([blob], `${base}-${String(i + 1).padStart(2, '0')}-${slides[i].kind}.jpg`, { type: 'image/jpeg' }));
    onProgress((i + 1) / slides.length);
    await new Promise((r) => setTimeout(r, 0));
  }
  const saveZip = async () => {
    if (files.length === 1) { download(files[0], files[0].name); return 'Saved.'; }
    const zip = makeZip(await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) }))));
    download(new Blob([zip], { type: 'application/zip' }), `${base}.zip`);
    return `Saved ${files.length} pictures in ${base}.zip.`;
  };
  if (await share(files, 'My recap', saveZip)) return 'Shared.';
  return saveZip();
}

const HOLD = 0.6; // seconds the last slide stays on at the end

/** The video, encoded faster than real time with WebCodecs and packed into an MP4 with mp4-muxer. */
async function encodeMp4(slides, draw, onProgress) {
  const config = { width: RECAP_W, height: RECAP_H, bitrate: 8_000_000, framerate: RECAP_FPS };
  let codec = null;
  for (const c of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.640033']) {
    try { if ((await VideoEncoder.isConfigSupported({ ...config, codec: c })).supported) { codec = c; break; } } catch {}
  }
  if (!codec) return null;
  const { Muxer, ArrayBufferTarget } = await import('mp4-muxer');
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({ target, video: { codec: 'avc', width: RECAP_W, height: RECAP_H, frameRate: RECAP_FPS }, fastStart: 'in-memory' });
  let failed = null;
  const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failed = e; } });
  encoder.configure({ ...config, codec });

  const canvas = document.createElement('canvas');
  canvas.width = RECAP_W;
  canvas.height = RECAP_H;
  const ctx = canvas.getContext('2d');
  const timing = recapTiming(slides);
  const frames = Math.ceil((timing.total + HOLD) * RECAP_FPS);
  for (let f = 0; f < frames; f++) {
    if (failed) throw failed;
    drawRecapFrame(ctx, slides, draw, Math.min(f / RECAP_FPS, timing.total), timing);
    const frame = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / RECAP_FPS), duration: Math.round(1e6 / RECAP_FPS) });
    encoder.encode(frame, { keyFrame: f % (RECAP_FPS * 2) === 0 });
    frame.close();
    while (encoder.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 1));
    if (f % 10 === 0) { onProgress(f / frames); await new Promise((r) => setTimeout(r, 0)); }
  }
  await encoder.flush();
  if (failed) throw failed;
  encoder.close();
  muxer.finalize();
  return new Blob([target.buffer], { type: 'video/mp4' });
}

/** Older browsers without WebCodecs: record the canvas while it plays, in real time. */
async function recordVideo(slides, draw, onProgress) {
  const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => window.MediaRecorder?.isTypeSupported?.(t));
  if (!type || !HTMLCanvasElement.prototype.captureStream) throw new Error('This browser can’t make videos. Try Chrome, Edge, Safari or Firefox, or save pictures instead.');
  const canvas = document.createElement('canvas');
  canvas.width = RECAP_W;
  canvas.height = RECAP_H;
  const ctx = canvas.getContext('2d');
  const timing = recapTiming(slides);
  drawRecapFrame(ctx, slides, draw, 0, timing);
  const rec = new MediaRecorder(canvas.captureStream(RECAP_FPS), { mimeType: type, videoBitsPerSecond: 8_000_000 });
  const chunks = [];
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const done = new Promise((r) => { rec.onstop = r; });
  rec.start(500);
  const t0 = performance.now();
  await new Promise((resolve) => {
    const tick = () => {
      const t = (performance.now() - t0) / 1000;
      drawRecapFrame(ctx, slides, draw, Math.min(t, timing.total), timing);
      onProgress(Math.min(1, t / (timing.total + HOLD)));
      if (t < timing.total + HOLD) requestAnimationFrame(tick); else resolve();
    };
    requestAnimationFrame(tick);
  });
  rec.stop();
  await done;
  return new Blob(chunks, { type: type.split(';')[0] });
}

async function saveVideo(slides, draw, base, onProgress) {
  let blob = 'VideoEncoder' in window ? await encodeMp4(slides, draw, onProgress) : null;
  if (!blob) blob = await recordVideo(slides, draw, onProgress);
  const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
  const file = new File([blob], `${base}.${ext}`, { type: blob.type });
  const mb0 = (blob.size / 1048576).toFixed(1);
  const saveFile = () => { download(file, file.name); return `Saved ${file.name} (${mb0} MB).`; };
  if (await share([file], 'My recap', saveFile)) return 'Shared.';
  download(file, file.name);
  const mb = (blob.size / 1048576).toFixed(1);
  return ext === 'mp4' ? `Saved ${file.name} (${mb} MB).` : `Saved ${file.name} (${mb} MB). This browser can only make WebM videos; most apps take them, but Chrome or Safari make MP4s.`;
}

// ───────── the dialog ─────────

/** Wire up the button. data: { items, owner, title, accent, mode, host, slug } from the Stats page. */
export function setupRecap(btn, data) {
  if (!btn || !data?.items) return;
  const periods = recapPeriods(localDay());
  const present = TYPE_KEYS.filter((t) => data.items.some((e) => e.data.type === t));
  const state = {
    period: periods[0].key,
    types: new Set(present),
    sections: new Set(RECAP_DEFAULT),
    format: 'jpg',
    edits: {},       // what each slide's Edit panel changed (see buildRecap)
    editing: null,   // the slide whose Edit panel is open
  };
  let options = {};
  let dlg, preview, pctx, slides = [], timing, images = new Map(), playing = true, t0 = 0, pausedAt = 0, raf = 0, busy = false, ready = null;
  const draw = () => ({ accent: data.accent, mode: data.mode, owner: data.owner, title: data.title, images });

  function build({ keepEditor = false } = {}) {
    const p = periods.find((x) => x.key === state.period);
    const res = buildRecap(data.items, { ...p, types: [...state.types], sections: [...state.sections], owner: data.owner, title: data.title, host: data.host, edits: state.edits });
    slides = res.slides;
    options = res.options;
    timing = recapTiming(slides);
    if (state.editing && !keepEditor) renderEditor();
    // Which types have something in this period (the others are dimmed).
    for (const el of dlg.querySelectorAll('[data-type]')) {
      const n = buildRecap(data.items, { ...p, types: [el.dataset.type], sections: ['numbers'] }).slides.length;
      el.classList.toggle('rc-dim', !n);
      el.title = n ? '' : `Nothing from ${p.label.toLowerCase()}`;
    }
    const empty = !res.stats.count && !res.stats.plays && !res.stats.gameHours && !res.stats.episodes;
    dlg.querySelector('.rc-count').textContent = empty
      ? `Nothing finished or logged in ${p.label.toLowerCase().startsWith('past') ? 'the ' + p.label.toLowerCase() : p.label}.`
      : `${slides.length} slide${slides.length === 1 ? '' : 's'} · about ${Math.round(timing.total)} seconds as a video`;
    dlg.querySelector('.rc-go').disabled = !slides.length || busy;
    // Load any covers we haven't got yet, then redraw.
    const want = recapImages(slides).filter((s) => !images.has(s));
    if (want.length) loadImages(want).then((m) => { for (const [k, v] of m) images.set(k, v); });
    if (state.editing) showSlide(state.editing);
    else seek(playing ? 0 : (timing.starts[1] ?? timing.total) - 0.01);
  }

  // ───── Edit buttons: what each slide shows ─────
  const box = (attr, label, checked, extra = '') => `<label class="rc-opt${extra}"><input type="checkbox" ${attr}${checked ? ' checked' : ''}> <span>${label}</span></label>`;
  const flag = (key, field, label) => box(`data-e="${key}.${field}"`, label, (state.edits[key] || {})[field] !== false);
  const listBox = (key, field, id, label, extra = '') => box(`data-e-list="${key}.${field}" value="${esc(id)}"`, label, !((state.edits[key] || {})[field] || []).includes(id), extra);
  const text = (key, field, label, placeholder) => `<label class="rc-text"><span>${label}</span><input type="text" maxlength="40" data-e-text="${key}.${field}" placeholder="${esc(placeholder)}" value="${esc((state.edits[key] || {})[field] || '')}"></label>`;

  function editorHtml(key) {
    const o = options[key];
    const none = '<p class="rc-hint">Nothing to change for this period.</p>';
    if (key === 'intro') {
      return text('intro', 'heading', 'Heading', o.heading) + flag('intro', 'covers', 'Cover pictures') + flag('intro', 'summary', 'What I finished (“4 books · 3 movies”)');
    }
    if (key === 'numbers') {
      if (!o) return none;
      return `<div class="rc-grid">${o.tiles.map((t) => listBox('numbers', 'hide', t.k, esc(t.l[0].toUpperCase() + t.l.slice(1)))).join('')}</div>`
        + (o.chart ? flag('numbers', 'chart', 'Chart of when I finished things') : '')
        + (o.chart ? '<p class="rc-hint">With the chart, up to six numbers fit.</p>' : '');
    }
    if (key === 'shelf') {
      if (!o) return none;
      const byType = TYPE_KEYS.filter((t) => o.items.some((i) => i.ty === t));
      return flag('shelf', 'labels', 'Labels on the shelves (“Books · 4”)')
        + '<p class="rc-hint">Untick anything you’d rather leave off the shelf. The count in the heading stays the same.</p>'
        + `<div class="rc-list">${byType.map((t) => `<p class="rc-sub">${esc(TYPES[t].plural)}</p>${o.items.filter((i) => i.ty === t).map((i) => listBox('shelf', 'hide', i.id, esc(i.t))).join('')}`).join('')}</div>`;
    }
    if (key === 'favourites') {
      if (!o || (!o.items.length && !o.notes.length)) return none;
      return (o.items.length ? `<p class="rc-sub">Favourites</p><p class="rc-hint">The first four ticked are shown.</p><div class="rc-list">${o.items.map((i) => listBox('favourites', 'hide', i.id, `${esc(i.t)} <span class="rc-stars">${'★'.repeat(Math.floor(i.r))}${i.r % 1 >= 0.5 ? '½' : ''}</span>`, i.on ? '' : ' rc-off')).join('')}</div>` : '')
        + (o.notes.length ? `<p class="rc-sub">Highlights</p>${o.notes.map((n) => listBox('favourites', 'notes', n.key, esc(n.l))).join('')}` : '');
    }
    if (key === 'repeats') {
      if (!o || (!o.genres && !o.people && !o.games)) return none;
      return (o.genres ? flag('repeats', 'genres', 'Top genres') : '') + (o.people ? flag('repeats', 'people', 'People') : '') + (o.games ? flag('repeats', 'games', 'Most played games') : '');
    }
    if (key === 'outro') return text('outro', 'heading', 'Heading', o.heading) + (o.link ? flag('outro', 'link', 'Link to my site') : '');
    return none;
  }
  function renderEditor() {
    dlg.querySelectorAll('.rc-editor').forEach((el) => {
      const open = el.dataset.editor === state.editing;
      el.hidden = !open;
      if (open) el.innerHTML = editorHtml(el.dataset.editor);
    });
    dlg.querySelectorAll('.rc-edit').forEach((b) => {
      const open = b.dataset.edit === state.editing;
      b.setAttribute('aria-expanded', open);
      b.textContent = open ? 'Done' : 'Edit';
    });
  }
  function setPlaying(on) {
    playing = on;
    const b = dlg.querySelector('.rc-play');
    b.textContent = playing ? '❚❚' : '▶';
    b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  }
  /** Pause the preview on a slide, finished, so changes to it show straight away. */
  function showSlide(section) {
    const i = slides.findIndex((x) => x.section === section);
    if (i < 0) return;
    if (playing) setPlaying(false);
    pausedAt = i + 1 < timing.starts.length ? timing.starts[i + 1] - 0.01 : timing.total;
  }
  /** A change in an Edit panel. */
  function applyEdit(el) {
    const [key, field] = (el.dataset.e || el.dataset.eList || el.dataset.eText).split('.');
    const e = (state.edits[key] ||= {});
    if (el.dataset.e) { if (el.checked) delete e[field]; else e[field] = false; }
    else if (el.dataset.eList) {
      const list = new Set(e[field] || []);
      if (el.checked) list.delete(el.value); else list.add(el.value);
      e[field] = [...list];
    } else e[field] = el.value;
    clearReady();
    // Typing keeps the panel as it is (so the cursor stays put); ticks redraw it (which favourites fit can change).
    build({ keepEditor: Boolean(el.dataset.eText) });
  }

  // The preview's clock: seconds into the recap. Playing, it loops (with a short rest at the end);
  // paused, it stays where it was.
  const LOOP_REST = 1.2;
  const now = () => {
    if (!playing) return pausedAt;
    const t = (performance.now() - t0) / 1000;
    return t % (timing.total + LOOP_REST);
  };
  const seek = (t) => { if (playing) t0 = performance.now() - t * 1000; else pausedAt = t; };
  /** The slide on screen at t: the last one that has finished fading in. */
  const slideAt = (t) => {
    const { starts } = timing;
    let i = 0;
    while (i + 1 < starts.length && t >= starts[i + 1] + FADE / 2) i++;
    return i;
  };

  function frame() {
    raf = requestAnimationFrame(frame);
    if (!slides.length) { pctx.clearRect(0, 0, preview.width, preview.height); return; }
    const t = Math.min(now(), timing.total);
    pctx.setTransform(preview.width / RECAP_W, 0, 0, preview.width / RECAP_W, 0, 0);
    drawRecapFrame(pctx, slides, draw(), t, timing);
    const counter = dlg.querySelector('.rc-n');
    const text = `${slideAt(t) + 1} / ${slides.length}`;
    if (counter.textContent !== text) counter.textContent = text;
  }
  /** Go to the previous or next slide. Playing, it starts there (once it has faded in); paused, it shows it finished. */
  function jump(by) {
    const { starts } = timing;
    const i = Math.max(0, Math.min(slides.length - 1, slideAt(Math.min(now(), timing.total)) + by));
    const begin = i === 0 ? 0 : starts[i] + FADE;
    const end = i + 1 < starts.length ? starts[i + 1] - 0.01 : timing.total;
    seek(playing ? begin : end);
  }

  function open() {
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.className = 'rc-dialog';
      dlg.innerHTML = `
        <div class="rc-wrap">
          <div class="rc-head"><h2>Make a recap</h2><button type="button" class="rc-x" aria-label="Close">✕</button></div>
          <div class="rc-body">
            <div class="rc-player">
              <canvas width="${RECAP_W / 2}" height="${RECAP_H / 2}" aria-label="Preview of the recap"></canvas>
              <div class="rc-controls">
                <button type="button" class="rc-prev" aria-label="Previous slide">‹</button>
                <button type="button" class="rc-play" aria-label="Pause">❚❚</button>
                <button type="button" class="rc-next" aria-label="Next slide">›</button>
                <span class="rc-n" aria-live="off"></span>
              </div>
            </div>
            <div class="rc-opts">
              <fieldset><legend>Period</legend><div class="bgf-chips">
                ${periods.map((p) => `<button type="button" class="bgf-chip" data-period="${p.key}">${esc(p.label)}</button>`).join('')}
              </div></fieldset>
              <fieldset><legend>Media</legend><div class="bgf-chips">
                ${present.map((t) => `<button type="button" class="bgf-chip" data-type="${t}">${esc(TYPES[t].plural)}</button>`).join('')}
              </div></fieldset>
              <fieldset><legend>Slides</legend><div class="rc-slides">
                ${RECAP_SECTIONS.map((s) => `<div class="rc-slide">
                  <label><input type="checkbox" data-section="${s.key}"${s.on ? ' checked' : ''}> ${esc(s.label)}</label>
                  <button type="button" class="rc-edit" data-edit="${s.key}" aria-expanded="false" aria-controls="rc-ed-${s.key}">Edit</button>
                </div>
                <div class="rc-editor" id="rc-ed-${s.key}" data-editor="${s.key}" hidden></div>`).join('')}
              </div></fieldset>
              <fieldset><legend>Save as</legend><div class="bgf-chips">
                <button type="button" class="bgf-chip" data-format="jpg">Pictures (JPG)</button>
                <button type="button" class="bgf-chip" data-format="mp4">Video (MP4)</button>
              </div>
              <p class="rc-hint" data-for="jpg">One 1080×1920 picture per slide, the size of a phone story. A zip on a computer, the share sheet on a phone.</p>
              <p class="rc-hint" data-for="mp4" hidden>A 1080×1920 video with the slides animating in, made on this device. Takes a few seconds.</p>
              </fieldset>
              <p class="rc-count"></p>
              <div class="rc-save">
                <button type="button" class="save-picture-btn rc-go">Save recap</button>
                <progress class="rc-progress" max="1" value="0" hidden></progress>
                <span class="rc-ready" hidden>
                  <button type="button" class="save-picture-btn rc-share">Share</button>
                  <button type="button" class="save-picture-btn rc-open rc-download">Download</button>
                </span>
              </div>
              <p class="rc-msg" role="status"></p>
            </div>
          </div>
        </div>`;
      document.body.append(dlg);
      preview = dlg.querySelector('canvas');
      pctx = preview.getContext('2d');
      const sync = () => {
        dlg.querySelectorAll('[data-period]').forEach((b) => b.classList.toggle('on', b.dataset.period === state.period));
        dlg.querySelectorAll('[data-type]').forEach((b) => { b.classList.toggle('on', state.types.has(b.dataset.type)); b.setAttribute('aria-pressed', state.types.has(b.dataset.type)); });
        dlg.querySelectorAll('[data-format]').forEach((b) => b.classList.toggle('on', b.dataset.format === state.format));
        dlg.querySelectorAll('.rc-hint').forEach((p) => { p.hidden = p.dataset.for !== state.format; });
      };
      dlg.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (e.target === dlg || b?.classList.contains('rc-x')) return dlg.close();
        if (!b) return;
        if (b.dataset.period) state.period = b.dataset.period;
        else if (b.dataset.type) {
          if (state.types.has(b.dataset.type)) { if (state.types.size > 1) state.types.delete(b.dataset.type); } else state.types.add(b.dataset.type);
        } else if (b.dataset.format) { state.format = b.dataset.format; clearReady(); sync(); return; }
        else if (b.classList.contains('rc-play')) {
          const t = now();
          setPlaying(!playing);
          seek(t);
          return;
        } else if (b.dataset.edit) {
          state.editing = state.editing === b.dataset.edit ? null : b.dataset.edit;
          renderEditor();
          if (state.editing) {
            // Make sure the slide is on, then show it.
            if (!state.sections.has(state.editing)) {
              state.sections.add(state.editing);
              dlg.querySelector(`[data-section="${state.editing}"]`).checked = true;
              clearReady();
              build({ keepEditor: true });
            }
            showSlide(state.editing);
          } else setPlaying(true);
          return;
        } else if (b.classList.contains('rc-prev')) return jump(-1);
        else if (b.classList.contains('rc-next')) return jump(1);
        else if (b.classList.contains('rc-go')) return save();
        else if (b.classList.contains('rc-share') && ready) {
          const r = ready, msg = dlg.querySelector('.rc-msg');
          navigator.share({ files: r.files, title: 'My recap' }).then(() => { msg.textContent = 'Shared.'; }, (err) => {
            if (err?.name !== 'AbortError') msg.textContent = `Couldn't share: ${err?.message || err}. Try Download instead.`;
          });
          return;
        } else if (b.classList.contains('rc-download') && ready) {
          const msg = dlg.querySelector('.rc-msg');
          Promise.resolve(ready.save()).then((m) => { msg.textContent = m; });
          return;
        }
        else return;
        clearReady();
        sync();
        build();
      });
      dlg.addEventListener('input', (e) => { if (e.target.dataset?.eText) applyEdit(e.target); });
      dlg.addEventListener('change', (e) => {
        if (e.target.dataset?.e || e.target.dataset?.eList) return applyEdit(e.target);
        const k = e.target.dataset?.section;
        if (!k) return;
        if (e.target.checked) state.sections.add(k); else state.sections.delete(k);
        clearReady();
        build();
      });
      dlg.addEventListener('close', () => cancelAnimationFrame(raf));
      sync();
    }
    dlg.showModal();
    fontsReady().then(() => { build(); cancelAnimationFrame(raf); frame(); });
  }

  /** Back to the Save button after an option changes (the file that was ready no longer matches). */
  function clearReady() {
    if (!ready) return;
    ready = null;
    dlg.querySelector('.rc-ready').hidden = true;
    dlg.querySelector('.rc-go').hidden = false;
    dlg.querySelector('.rc-msg').textContent = '';
  }

  async function save() {
    if (busy || !slides.length) return;
    busy = true;
    const go = dlg.querySelector('.rc-go'), bar = dlg.querySelector('.rc-progress'), msg = dlg.querySelector('.rc-msg');
    go.disabled = true;
    bar.hidden = false;
    bar.value = 0;
    msg.textContent = state.format === 'mp4' ? 'Making the video…' : 'Making the pictures…';
    const p = periods.find((x) => x.key === state.period);
    const base = `${data.slug || 'myshelf'}-recap-${p.key === 'month' || p.key === 'year' ? `${p.key}-${p.to}` : p.from.slice(0, p.key === 'last-month' ? 7 : 4)}`;
    try {
      // Make sure every cover is loaded before drawing the real thing.
      const want = recapImages(slides).filter((s) => !images.has(s));
      if (want.length) for (const [k, v] of await loadImages(want)) images.set(k, v);
      await fontsReady();
      const onProgress = (v) => { bar.value = v; };
      msg.textContent = state.format === 'mp4' ? await saveVideo(slides, draw(), base, onProgress) : await saveJpgs(slides, draw(), base, onProgress);
    } catch (err) {
      if (err instanceof NeedsTap) {
        // It's made, but the browser wants a fresh tap before it opens the share sheet.
        ready = err;
        dlg.querySelector('.rc-ready').hidden = false;
        go.hidden = true;
        msg.textContent = `Your ${state.format === 'mp4' ? 'video is' : 'pictures are'} ready. Tap Share to send ${state.format === 'mp4' ? 'it' : 'them'}, or Download to keep ${state.format === 'mp4' ? 'it' : 'them'}.`;
        return;
      }
      msg.textContent = `Couldn't make the recap: ${err?.message || err}`;
      window.myshelfDebug?.add({ message: 'Recap failed', detail: String(err?.stack || err) });
    } finally {
      busy = false;
      go.disabled = false;
      bar.hidden = true;
    }
  }

  btn.addEventListener('click', open);
}
