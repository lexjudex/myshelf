// Pictures in your notes: pick (or paste, or drop) a picture into the notes box, and it's shrunk and compressed
// here in the browser before it's uploaded, so it takes little space in your Cloudflare storage. The picture goes
// into the notes as Markdown (![](/img/note-….webp)) where the cursor is. See server/note-images.js.

const MAX_SIDE = 1600;   // longest side, in pixels (plenty for a phone or a laptop screen)
const QUALITY = 0.8;     // WebP/JPEG quality
const MAX_INPUT = 40 * 1024 * 1024;

/** Shrink and compress a picture file. Returns a Blob (WebP where the browser can make it, else JPEG). */
export async function compressImage(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('That isn’t a picture.');
  if (file.size > MAX_INPUT) throw new Error('That picture is too big to use.');
  // Animated GIFs would lose their animation on a canvas: keep small ones as they are.
  if (file.type === 'image/gif' && file.size < 1.5 * 1024 * 1024) return file;
  const bmp = await loadBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  const blob = (await toBlob(canvas, 'image/webp')) || (await toBlob(canvas, 'image/jpeg'));
  if (!blob) throw new Error('Couldn’t read that picture.');
  // A small PNG/JPEG that's already smaller than our version: keep the original.
  if (scale === 1 && file.size <= blob.size && /^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  return blob;
}

async function loadBitmap(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } catch {
    throw new Error('Couldn’t read that picture. (HEIC photos from an iPhone may need converting first: share it as a JPG.)');
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

const toBlob = (canvas, type) => new Promise((resolve) => canvas.toBlob((b) => resolve(b && b.type === type ? b : null), type, QUALITY));

/**
 * Wire a notes textarea: a button that opens the picker, plus paste and drag-and-drop onto the textarea.
 * upload(blob) must return the picture's URL. say(msg, kind) shows a message.
 */
export function bindNoteImages({ textarea, button, upload, say = () => {} }) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.multiple = true;
  input.hidden = true;
  button.after(input);
  let busy = 0;
  const label = button.textContent;

  const insert = (text) => {
    const { selectionStart: a = textarea.value.length, selectionEnd: b = a, value } = textarea;
    const before = value.slice(0, a), after = value.slice(b);
    const pre = before && !before.endsWith('\n\n') ? (before.endsWith('\n') ? '\n' : '\n\n') : '';
    const post = after && !after.startsWith('\n') ? '\n\n' : '';
    textarea.value = before + pre + text + post + after;
    const at = (before + pre + text).length;
    textarea.setSelectionRange(at, at);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  };

  async function add(files) {
    const pics = [...files].filter((f) => /^image\//.test(f.type));
    if (!pics.length) return;
    busy++;
    textarea.dataset.uploading = '1'; // the editor waits for this before saving
    button.disabled = true;
    button.textContent = 'Adding picture…';
    try {
      for (const f of pics) {
        const blob = await compressImage(f);
        const url = await upload(blob);
        const alt = String(f.name || '').replace(/\.[^.]+$/, '').replace(/[[\]\\]/g, '').replace(/^(image|img|photo|IMG_?\d+|\d+)$/i, '').slice(0, 80);
        insert(`![${alt}](${url})`);
      }
      say(pics.length === 1 ? 'Picture added. It’s saved with your notes when you save.' : `${pics.length} pictures added.`);
    } catch (err) {
      say(err.message || 'Couldn’t add that picture.', 'error');
    } finally {
      if (--busy === 0) { button.disabled = false; button.textContent = label; delete textarea.dataset.uploading; }
      textarea.focus();
    }
  }

  button.addEventListener('click', () => input.click());
  input.addEventListener('change', () => { add(input.files); input.value = ''; });
  textarea.addEventListener('paste', (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.some((f) => /^image\//.test(f.type))) { e.preventDefault(); add(files); }
  });
  textarea.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.items || [])].some((i) => i.kind === 'file')) e.preventDefault(); });
  textarea.addEventListener('drop', (e) => {
    const files = [...(e.dataTransfer?.files || [])];
    if (files.some((f) => /^image\//.test(f.type))) { e.preventDefault(); add(files); }
  });
}
