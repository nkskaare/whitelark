// The way in for the scanner (README.md, "The scanner"): the program, apart from this one, that looks at each photo before
// anyone but its owner may see it. It asks with a key of its own, and gets to nothing else.
import { Hono } from 'hono';
import { error, tooMany } from './answers';
import { keyedHash, take, type Limit } from './limits';
import { d1Scan, isSize } from './photos';
import type { Env } from './worker';

/** Tries with a wrong key. */
const SCAN_SENDER: Limit = { name: 'scan-sender', max: 20, seconds: 3600 };
const NO_STORE = { 'Cache-Control': 'no-store' };

/** Shorter could be guessed: then photos are off. */
const KEY_LENGTH = 32;

/** Whether what people send is looked at first. Whoever runs the copy says so in words if not: a missing key is no answer. */
export const reviewed = ({ REVIEW }: Env) => REVIEW !== 'off';

/**
 * The bucket and what goes with it, when photos are on: never without a scanner, unless reviewing is turned off. This
 * holds also where deploy.sh, which checks the same, wasn't used.
 */
export function photosOf(env: Env) {
  const { PHOTOS, PHOTOS_BUCKET: bucket, PHOTOS_SCANNER_KEY: key = '', ACCOUNTS_DB: db, ACCOUNTS_SECRET: secret } = env;
  return PHOTOS === 'on' && bucket && (key.length >= KEY_LENGTH || !reviewed(env)) && db && secret
    ? { bucket, key, db, secret }
    : undefined;
}

export const scan = new Hono<{ Bindings: Env }>()
  .use(async (c, next) => {
    const on = photosOf(c.env);
    if (!on || !reviewed(c.env)) return error(404, 'no scanner here');
    const given = /^Bearer (.+)$/.exec(c.req.header('Authorization') ?? '')?.[1] ?? '';
    // Compared as hashes: how long that takes says nothing of the key.
    if ((await keyedHash(on.secret, given)) !== (await keyedHash(on.secret, on.key))) {
      const wait = await take(on.db, on.secret, SCAN_SENDER, c.req.header('X-Whitelark-Sender') ?? 'unknown');
      return wait ? tooMany(wait) : error(401, 'not the scanner');
    }
    await next();
  })
  .get('/waiting', async (c) =>
    Response.json(
      { photos: await d1Scan(c.env.ACCOUNTS_DB!).waiting(c.req.query('after') ?? '') },
      { headers: NO_STORE },
    ),
  )
  .get('/picture/:key/:size', async (c) => {
    const size = c.req.param('size');
    const picture = isSize(size)
      ? await d1Scan(c.env.ACCOUNTS_DB!).picture(c.env.PHOTOS_BUCKET!, c.req.param('key'), size)
      : undefined;
    return picture
      ? new Response(picture, { headers: { ...NO_STORE, 'Content-Type': 'image/jpeg' } })
      : error(404, 'not waiting');
  })
  .post('/verdict', async (c) => {
    const { key, hash, verdict } = (await c.req.json<Record<string, unknown>>().catch(() => null)) ?? {};
    if (typeof key !== 'string' || typeof hash !== 'string' || (verdict !== 'clear' && verdict !== 'refused'))
      return error(400, 'not a verdict');
    return (await d1Scan(c.env.ACCOUNTS_DB!).decide(key, hash, verdict))
      ? Response.json({ ok: true }, { headers: NO_STORE })
      : error(409, 'no such photo waits');
  });
