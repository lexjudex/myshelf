// Pictures in your notes (My notes / journal). The editor shrinks and compresses each picture in the browser
// (src/scripts/note-images.js), then sends it here; it's kept in the same KV store as covers and put in the notes
// as Markdown: ![](/img/note-….webp). Pictures taken out of the notes are deleted when you save.
import { HttpError } from './util.js';
import { EXT, IMG_PREFIX } from './covers.js';

export const MAX_NOTE_IMAGE = 3 * 1024 * 1024; // after compression they're usually 100–400 KB
const NOTE_NAME = /\/img\/(note-[a-z0-9-]{1,80}\.(?:webp|jpg|png|gif))/g;

/** Every note picture a body of Markdown uses: ['note-….webp', …]. */
export function noteImageNames(body) {
  return [...new Set([...String(body || '').matchAll(NOTE_NAME)].map((m) => m[1]))];
}

/** Store one picture. buf: ArrayBuffer, type: its MIME type. Returns "/img/note-….ext". */
export async function storeNoteImage(env, buf, type) {
  if (!env?.COVERS) throw new HttpError(500, 'Picture storage is not connected (no COVERS KV binding).');
  const t = String(type || '').split(';')[0].trim().toLowerCase();
  const ext = EXT[t];
  if (!ext || ext === 'avif') throw new HttpError(400, 'That isn’t a picture MyShelf can keep (use JPG, PNG, WebP or GIF).');
  if (!buf?.byteLength) throw new HttpError(400, 'The picture was empty.');
  if (buf.byteLength > MAX_NOTE_IMAGE) throw new HttpError(413, 'That picture is too big, even after shrinking it. Try a smaller one.');
  if (!looksLike(new Uint8Array(buf), ext)) throw new HttpError(400, 'That file doesn’t look like a picture.');
  const id = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
  const name = `note-${id}.${ext}`;
  await env.COVERS.put(name, buf, { metadata: { type: t === 'image/jpg' ? 'image/jpeg' : t } });
  return IMG_PREFIX + name;
}

/** Delete pictures that were in `before` but aren't in `after` any more. */
export async function dropUnusedNoteImages(env, before, after = '') {
  if (!env?.COVERS) return;
  const keep = new Set(noteImageNames(after));
  for (const name of noteImageNames(before)) if (!keep.has(name)) await env.COVERS.delete(name).catch(() => {});
}

// The first bytes of each format, so nothing else gets stored as a "picture".
function looksLike(b, ext) {
  if (ext === 'jpg') return b[0] === 0xff && b[1] === 0xd8;
  if (ext === 'png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (ext === 'gif') return b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46;
  if (ext === 'webp') return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45;
  return false;
}
