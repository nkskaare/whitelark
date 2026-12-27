// A photo as the app sends it: a form with its two pictures and what is known of it.
import { PHOTO_BYTES, PHOTO_LIMITS, readPhotoFacts } from '@whitelark/core/src/routePhotos';
import { SYNC_LIMITS } from '@whitelark/core/src/sync';
import type { NewPhoto } from './photos';
import { cleanJpeg } from './picture';

/** Bytes in the whole form: both pictures and some words. */
const MOST = PHOTO_BYTES.large + PHOTO_BYTES.small + 10_000;

/** The ids are the device's own: the photo's a UUID, the route's as in sync. */
export const isPhotoId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v);

export async function readUpload(req: Request): Promise<NewPhoto | 'large' | undefined> {
  const body = await readUpTo(req, MOST);
  if (!body) return 'large';
  // Not a form at all: it throws.
  const form = await new Response(body, { headers: { 'Content-Type': req.headers.get('Content-Type') ?? '' } })
    .formData()
    .catch(() => undefined);
  if (!form) return;
  const id = form.get('id'),
    route = form.get('route'),
    facts = readPhotoFacts(parsed(form.get('facts')));
  if (!isPhotoId(id) || typeof route !== 'string' || !route || route.length > SYNC_LIMITS.id || !facts) return;
  const [large, small] = await Promise.all((['large', 'small'] as const).map((size) => picture(form.get(size), size)));
  if (large === 'large' || small === 'large') return 'large';
  return large && small ? { id, route, facts, large, small } : undefined;
}

/** Cleaned of all but the picture, as the app has already done: a caller can send anything. */
async function picture(v: unknown, size: 'large' | 'small'): Promise<Uint8Array | 'large' | undefined> {
  if (!(v instanceof Blob)) return;
  if (v.size > PHOTO_BYTES[size]) return 'large';
  return cleanJpeg(new Uint8Array(await v.arrayBuffer()), PHOTO_LIMITS[size]);
}

/** The body, given up as soon as it is too long: what a caller says of its length is only their word. */
async function readUpTo(req: Request, most: number): Promise<Uint8Array | undefined> {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const part of req.body ?? []) {
    length += part.length;
    if (length > most) return;
    parts.push(part);
  }
  const all = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

function parsed(text: unknown): unknown {
  try {
    return JSON.parse(String(text));
  } catch {
    return undefined;
  }
}
