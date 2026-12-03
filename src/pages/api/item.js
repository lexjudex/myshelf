import { json, route, HttpError } from '../../../server/util.js';
import { assertSlug } from '../../../server/paths.js';
import { getItem, putItem } from '../../../server/db.js';
import { normalizeItem } from '../../../server/markdown.js';
import { bump, cleanCounters, recordCounters } from '../../../src/lib/counters.js';

// GET /api/item?slug=book-dune-1965
export const GET = route(async ({ url, env }) => {
  const slug = assertSlug(url.searchParams.get('slug'));
  const row = await getItem(env, slug);
  if (!row) throw new HttpError(404, 'Item not found');
  return json({ slug, item: row.item, body: row.body });
});

// POST /api/item { slug, dateFinished: "YYYY-MM-DD" } → change just the finished date of a Finished item
// (the ✕ on Recently Finished moves it back past the shelf's time window; Undo puts the old date back).
export const POST = route(async ({ request, env }) => {
  const body = await request.json().catch(() => ({}));
  const slug = assertSlug(String(body.slug || ''));
  const row = await getItem(env, slug);
  if (!row) throw new HttpError(404, 'Item not found');
  if (body.bump) return json(await bumpItem(env, slug, row, body));
  if (row.item.status !== 'finished') throw new HttpError(400, 'Only finished items have a finished date.');
  const date = body.dateFinished == null || body.dateFinished === '' ? null : String(body.dateFinished);
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new HttpError(400, 'dateFinished must look like 2025-01-31');
  const item = { ...row.item };
  if (date) item.dateFinished = date; else delete item.dateFinished;
  await putItem(env, slug, item, row.body);
  return json({ slug, item });
});

// POST /api/item { slug, bump: 'plays' | 'hours' | 'episode' | 'season', by?, today? } → the quick +1 buttons on
// an item's page: one more play, more hours, the next episode or season. Logged like an edit in the editor.
async function bumpItem(env, slug, row, body) {
  const by = Number(body.by ?? 1);
  if (!Number.isFinite(by) || Math.abs(by) > 1000) throw new HttpError(400, 'That number looks wrong.');
  const change = bump(row.item, String(body.bump), by);
  if (!change) throw new HttpError(400, "This item doesn't count that.");
  const next = cleanCounters(normalizeItem({ ...row.item, ...change }));
  for (const [k, v] of Object.entries(next)) if (v == null) delete next[k];
  recordCounters(row.item, next, { today: body.today });
  await putItem(env, slug, next, row.body);
  return { slug, item: next };
}
