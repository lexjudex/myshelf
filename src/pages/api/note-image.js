import { json, route } from '../../../server/util.js';
import { storeNoteImage } from '../../../server/note-images.js';

// POST /api/note-image  (body: the picture itself, Content-Type: image/webp etc.) → { url: "/img/note-….webp" }
// The editor has already shrunk and compressed it (src/scripts/note-images.js).
export const POST = route(async ({ request, env }) => {
  const buf = await request.arrayBuffer();
  return json({ url: await storeNoteImage(env, buf, request.headers.get('content-type')) });
});
