// "Make a recap" on the Stats page: pick a month or a year, the media types and the slides, watch a preview,
// then save the slides as JPG pictures or as an MP4 video. Everything is drawn and encoded here in the browser.
import { buildRecap, recapPeriods, recapImages, localDay, RECAP_SECTIONS, RECAP_DEFAULT } from '../lib/recap.js';
import { drawRecapSlide, drawRecapFrame, recapTiming, RECAP_W, RECAP_H, RECAP_FPS } from '../lib/recap-slides.js';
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
  };
  let dlg, preview, pctx, slides = [], timing, images = new Map(), playing = true, t0 = 0, raf = 0, busy = false, ready = null;
  const draw = () => ({ accent: data.accent, mode: data.mode, owner: data.owner, title: data.title, images });

  function build() {
    const p = periods.find((x) => x.key === state.period);
    const res = buildRecap(data.items, { ...p, types: [...state.types], sections: [...state.sections], owner: data.owner, title: data.title, host: data.host });
    slides = res.slides;
    timing = recapTiming(slides);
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
    t0 = performance.now();
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    if (!slides.length) { pctx.clearRect(0, 0, preview.width, preview.height); return; }
    const t = playing ? ((performance.now() - t0) / 1000) % (timing.total + 1.2) : (performance.now() - t0) / 1000;
    pctx.setTransform(preview.width / RECAP_W, 0, 0, preview.width / RECAP_W, 0, 0);
    drawRecapFrame(pctx, slides, draw(), Math.min(t, timing.total), timing);
    const { starts } = timing;
    let i = 0;
    while (i + 1 < starts.length && Math.min(t, timing.total) >= starts[i + 1]) i++;
    const counter = dlg.querySelector('.rc-n');
    const text = `${i + 1} / ${slides.length}`;
    if (counter.textContent !== text) counter.textContent = text;
  }
  /** Jump to a slide (paused shows it finished). */
  function jump(by) {
    const t = ((performance.now() - t0) / 1000) % (timing.total + 1.2);
    const { starts } = timing;
    let i = 0;
    while (i + 1 < starts.length && t >= starts[i + 1]) i++;
    i = Math.max(0, Math.min(slides.length - 1, i + by));
    // Paused: the end of that slide, so it's shown finished. Playing: its start.
    const at = playing ? starts[i] + 0.01 : Math.min(timing.total, (starts[i + 1] ?? timing.total) - 0.02);
    t0 = performance.now() - at * 1000;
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
              <fieldset><legend>Slides</legend><div class="rc-checks">
                ${RECAP_SECTIONS.map((s) => `<label><input type="checkbox" data-section="${s.key}"${s.on ? ' checked' : ''}> ${esc(s.label)}</label>`).join('')}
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
          const t = ((performance.now() - t0) / 1000) % (timing.total + 1.2);
          playing = !playing;
          t0 = performance.now() - t * 1000;
          b.textContent = playing ? '❚❚' : '▶';
          b.setAttribute('aria-label', playing ? 'Pause' : 'Play');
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
      dlg.addEventListener('change', (e) => {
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
