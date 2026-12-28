// The accounts Worker, asked by the main one (services/edge) for /api/account: signing in with an e-mail address and a code,
// sync, hearts, tags and export; and for /api/routes/user: the routes people share. Only the library's endpoints we use are open.
import { readSyncRequest, SYNC_LIMITS, type AccountExport } from '@whitelark/core/src/sync';
import { readPhotoFacts } from '@whitelark/core/src/routePhotos';
import { PICTURE, readProfileChange } from '@whitelark/core/src/profile';
import { readModeratorAct, readReport, REPORT_LIMITS } from '@whitelark/core/src/report';
import { readSharedWords, readShareDraft, SHARED_SOURCE } from '@whitelark/core/src/sharedRoute';
import { ROUTE_ZOOM } from '@whitelark/core/src/routeLibrary';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { error, tooMany } from './answers';
import { BASE, makeAuth } from './auth';
import { d1Everyone } from './everyone';
import { d1Items } from './items';
import { forgetOld, take, type Limit } from './limits';
import { endpointOf, log, setLevel } from './log';
import { mailSender, type MailEnv, type MailSender } from './mail';
import { d1Photos, isSize } from './photos';
import { cleanPicture } from './picture';
import { d1Profiles } from './profiles';
import { d1Reports } from './reports';
import { photosOf, reviewed, scan } from './scan';
import { d1Shared, hasAddress } from './shared';
import { d1Standing } from './standing';
import { isPhotoId, readUpload } from './upload';

/** `ACCOUNTS_ORIGINS`: the addresses the app is served from, comma-separated, the web address first. Without a secret and mail: no accounts. */
export type Env = MailEnv & {
  ACCOUNTS_DB?: D1Database;
  ACCOUNTS_SECRET?: string;
  ACCOUNTS_ORIGINS?: string;
  /** debug, info (the default), warn, error or silent (log.ts). */
  LOG_LEVEL?: string;
  /** 'on': routes can be shared. Whoever turns it on looks after what people share (docs/PLAN-sharing.md). */
  SHARING?: string;
  /** The e-mail addresses of the accounts that look after shared routes, comma-separated. */
  MODERATORS?: string;
  /** 'on': photos on one's own routes are kept here, once there is a scanner. 'off': no longer, but deleted ones are still cleared. */
  PHOTOS?: string;
  PHOTOS_BUCKET?: R2Bucket;
  /** What the scanner signs in with (scan.ts), 32 characters or more. */
  PHOTOS_SCANNER_KEY?: string;
  /** 'off': nothing is looked at first, and no scanner is needed. For a copy among people who know each other. */
  REVIEW?: string;
};

/** Where the iOS app's page says it is from (Capacitor). */
const APP_ORIGIN = 'capacitor://localhost';
const HOUR = 3600;
const SEND_SENDER: Limit = { name: 'send-sender', max: 10, seconds: HOUR };
const SEND_ADDRESS: Limit = { name: 'send-address', max: 5, seconds: HOUR };
const TRY_SENDER: Limit = { name: 'try-sender', max: 30, seconds: HOUR };
/** Per account: a device asks when something changed, when it is looked at, and every few minutes. */
const SYNC_USER: Limit = { name: 'sync-user', max: 1200, seconds: HOUR };
const EXPORT_USER: Limit = { name: 'export-user', max: 20, seconds: HOUR };

/** Also what keeps anyone from trying long lists of tags. */
const PROFILE_USER: Limit = { name: 'profile-user', max: 120, seconds: HOUR };

const SHARED_USER: Limit = { name: 'shared-user', max: 240, seconds: HOUR };
const SHARE_NEW: Limit = { name: 'share-new', max: 10, seconds: 24 * HOUR };
/** Characters in a request to share: SHARE_LIMITS' points and words, with room. */
const SHARE_REQUEST = 150_000;

/** Per account. A new device asks for every picture there is, in both sizes. */
const PHOTO_USER: Limit = { name: 'photo-user', max: 3000, seconds: HOUR };
const PHOTO_NEW: Limit = { name: 'photo-new', max: 600, seconds: 24 * HOUR };

const REPORT_USER: Limit = { name: 'report-user', max: 30, seconds: 24 * HOUR };
const REPORT_SENDER: Limit = { name: 'report-sender', max: 10, seconds: 24 * HOUR };
const MODERATE_USER: Limit = { name: 'moderate-user', max: 1200, seconds: HOUR };
const REPORTED_MAIL: Limit = { name: 'reported-mail', max: 1, seconds: 24 * HOUR };

const OPEN = new Set([
  'POST /email-otp/send-verification-otp',
  'POST /sign-in/email-otp',
  'GET /get-session',
  'POST /sign-out',
  'POST /delete-user',
]);

const listOf = (setting?: string) => (setting ?? '').split(',').flatMap((v) => v.trim() || []);
const originsOf = (env: Env) => listOf(env.ACCOUNTS_ORIGINS);
const moderatorsOf = (env: Env) => listOf(env.MODERATORS?.toLowerCase());

export const accounts = new Hono<{ Bindings: Env }>()
  .basePath(BASE)
  // Our own addresses only; the open data's rule (worker.ts) is not for these.
  .use((c, next) =>
    cors({
      origin: (o) => (originsOf(c.env).includes(o) ? o : null),
      allowMethods: ['GET', 'POST'],
      allowHeaders: ['Content-Type', 'Authorization'],
      exposeHeaders: ['set-auth-token', 'Retry-After'],
    })(c, next),
  )
  .post('/sync', (c) => sync(c))
  // The signed-in user's tag and avatar: changes what the body names ({}: nothing), and answers both.
  .post('/profile', (c) =>
    forUser(c, PROFILE_USER, async ({ db, who }) => {
      const text = await c.req.text();
      if (text.length > PICTURE.length + 1000) return error(413, 'too large', 'PICTURE_INVALID');
      const change = readProfileChange(parsed(text));
      if (!change) return error(400, 'not a profile');
      if (change === 'tag') return error(400, 'not a tag we can use', 'TAG_INVALID');
      if (change.avatar && 'picture' in change.avatar) {
        const picture = cleanPicture(change.avatar.picture);
        if (!picture) return error(400, 'not a picture we can use', 'PICTURE_INVALID');
        change.avatar = { picture };
      }
      const now = await d1Profiles(db).change(who.user.id, change);
      if (now === 'taken') return error(409, 'someone else has that tag', 'TAG_TAKEN');
      return now === 'needed' ? error(409, 'shared routes are credited to it', 'TAG_NEEDED') : Response.json(now);
    }),
  )
  // Something is wrong with a shared route. From anyone, but only accounts count towards marking or hiding it.
  .post('/report', async (c) => {
    if (c.env.SHARING !== 'on') return error(404, 'no sharing here');
    const act = async ({ db, secret, who }: Asker) => {
      const report = readReport(parsed(await c.req.text()));
      if (!report) return error(400, 'not a report');
      if (await d1Reports(db).add(who?.user.id, report)) return error(404, 'not shared any more', 'ROUTE_GONE');
      c.executionCtx.waitUntil(tellModerators(c.env, db, secret));
      return Response.json({ ok: true });
    };
    return forAnyone(c, (who) => (who ? [REPORT_USER, who.user.id] : [REPORT_SENDER, senderOf(c)]), act);
  })
  // The moderators' list, after doing what the body says ({}: nothing).
  .post('/moderate', (c) => {
    if (c.env.SHARING !== 'on') return error(404, 'no sharing here');
    return forUser(c, MODERATE_USER, async ({ db, who }) => {
      if (!moderatorsOf(c.env).includes(who.user.email.toLowerCase())) return error(403, 'only for moderators');
      const body = parsed(await c.req.text()),
        act = readModeratorAct(body);
      if (act) await d1Reports(db).decide(act);
      else if (!body || Object.keys(body).length) return error(400, 'not something a moderator can do');
      return Response.json(await d1Reports(db).list());
    });
  })
  // The signed-in user's shared routes: `add` one, `edit` its words, `remove` it, or only ask. All answer the list.
  .post('/shared/:act{list|add|edit|remove}', (c) => {
    if (c.env.SHARING !== 'on') return error(404, 'no sharing here');
    return forUser(c, SHARED_USER, async ({ db, secret, who: { user } }) => {
      const text = await c.req.text();
      if (text.length > SHARE_REQUEST) return error(413, 'too large', 'ROUTE_INVALID');
      const body = parsed(text) as { id?: unknown } | null | undefined,
        id = typeof body?.id === 'string' ? body.id : '',
        store = d1Shared(db);
      switch (c.req.param('act')) {
        case 'add': {
          const draft = readShareDraft(body);
          if (!draft) return error(400, 'not a route we can share', 'ROUTE_INVALID');
          if (hasAddress(draft)) return error(400, 'no web addresses', 'HAS_ADDRESS');
          const { strikes, stopped } = await store.standing(user.id);
          if (stopped || strikes >= REPORT_LIMITS.strikes) return error(403, 'can’t share now', 'SHARING_STOPPED');
          if (!(await d1Profiles(db).of(user.id)).tag) return error(409, 'pick a tag first', 'TAG_NEEDED');
          const wait = await take(db, secret, SHARE_NEW, user.id);
          if (wait) return tooMany(wait);
          if (await store.add(user.id, draft)) return error(409, 'no more room', 'SHARED_FULL');
          break;
        }
        case 'edit': {
          const words = readSharedWords(body);
          if (!words || !id) return error(400, 'not a route we can share', 'ROUTE_INVALID');
          if (hasAddress(words)) return error(400, 'no web addresses', 'HAS_ADDRESS');
          await store.edit(user.id, id, words);
          break;
        }
        case 'remove':
          await store.remove(user.id, id);
      }
      c.executionCtx.waitUntil(tellModerators(c.env, db, secret));
      return Response.json({
        shared: await store.of(user.id),
        person: await store.person(user.id),
        standing: await d1Standing(db, user.id),
        ...(moderatorsOf(c.env).includes(user.email.toLowerCase()) && { moderator: true }),
      });
    });
  })
  // The signed-in user's photos: what is known of them all, a new one (a form, upload.ts), what is known of one changed, or one gone.
  .post('/photos/:act{list|add|change|remove}', (c) => {
    const on = photosOf(c.env);
    if (!on) return error(404, 'no photos here');
    return forUser(c, PHOTO_USER, async ({ db, secret, who: { user } }) => {
      const store = d1Photos(db),
        act = c.req.param('act');
      if (act === 'list')
        return Response.json({
          photos: await store.of(user.id, reviewed(c.env)),
          deleted: await store.deleted(user.id),
          reviewed: reviewed(c.env),
        });
      if (act === 'add') {
        const wait = await take(db, secret, PHOTO_NEW, user.id);
        if (wait) return tooMany(wait);
        const photo = await readUpload(c.req.raw);
        if (photo === 'large') return error(413, 'too large', 'PHOTO_LARGE');
        if (!photo) return error(400, 'not a photo we can keep', 'PHOTO_INVALID');
        const not = await store.add(on.bucket, user.id, photo);
        c.executionCtx.waitUntil(clearPhotos(c.env));
        if (not === 'full') return error(409, 'no more room', 'PHOTOS_FULL');
        if (not === 'gone') return error(409, 'its route is deleted', 'ROUTE_GONE');
        if (not === 'deleted') return error(409, 'it was deleted', 'PHOTO_GONE');
        if (not === 'other') return error(409, 'another photo has that id', 'PHOTO_INVALID');
        return Response.json({ ok: true });
      }
      const body = parsed(await c.req.text()) as { id?: unknown } | null | undefined;
      if (!isPhotoId(body?.id)) return error(400, 'which photo?');
      if (act === 'remove') {
        await store.remove(user.id, body.id);
        c.executionCtx.waitUntil(clearPhotos(c.env));
        return Response.json({ ok: true });
      }
      const facts = readPhotoFacts(body);
      if (!facts) return error(400, 'not what is known of a photo', 'PHOTO_INVALID');
      return (await store.change(user.id, body.id, facts)) ? Response.json({ ok: true }) : error(404, 'no such photo');
    });
  })
  // One of their pictures. A POST, as only our own pages can ask then.
  .post('/photos/picture', (c) => {
    const on = photosOf(c.env);
    if (!on) return error(404, 'no photos here');
    return forUser(c, PHOTO_USER, async ({ db, who }) => {
      const { id, size } = (parsed(await c.req.text()) ?? {}) as Record<string, unknown>;
      if (!isPhotoId(id) || !isSize(size)) return error(400, 'which photo?');
      const picture = await d1Photos(db).picture(on.bucket, who.user.id, id, size);
      return picture
        ? new Response(picture, { headers: { 'Content-Type': 'image/jpeg' } })
        : error(404, 'no such photo');
    });
  })
  .route('/scan', scan)
  // Everything we keep about the signed-in user. A POST, as sync is: only our own pages can ask.
  .post('/export', (c) =>
    forUser(c, EXPORT_USER, async ({ db, who }) => {
      const items = await d1Items(db).everything(who.user.id),
        profile = await d1Profiles(db).of(who.user.id),
        store = d1Shared(db),
        shared = await store.of(who.user.id),
        sharing = await store.standing(who.user.id),
        reports = await store.reported(who.user.id),
        photos = await d1Photos(db).of(who.user.id, reviewed(c.env)),
        deleted = [
          ...items.deleted,
          ...(await d1Photos(db).deleted(who.user.id)).map((id) => ({ kind: 'photo' as const, id })),
        ];
      return Response.json({ ...items, profile, shared, sharing, reports, photos, deleted } satisfies AccountExport);
    }),
  )
  // For anyone, signed in or not: only the number.
  .get('/hearts', async (c) => {
    const { ACCOUNTS_DB: db, ACCOUNTS_SECRET: secret } = c.env;
    if (!db || !secret || !mailSender(c.env)) return error(404, 'no accounts here');
    const route = c.req.query('route');
    if (!route || route.length > SYNC_LIMITS.id) return error(400, 'which route?');
    return Response.json({ hearts: await d1Items(db).hearts(route) }, { headers: { 'Cache-Control': 'no-store' } });
  })
  .all('*', async (c) => {
    const { ACCOUNTS_DB: db, ACCOUNTS_SECRET: secret } = c.env,
      mail = mailSender(c.env);
    if (!db || !secret || !mail) return error(404, 'no accounts here');
    const url = new URL(c.req.url),
      path = url.pathname.slice(BASE.length);
    if (!OPEN.has(`${c.req.method} ${path}`)) return error(404, 'not served here');

    const sender = senderOf(c);
    const limits: [Limit, string][] = [];
    if (path === '/email-otp/send-verification-otp') {
      const body = await c.req.raw
        .clone()
        .json<{ email?: unknown; type?: unknown }>()
        .catch(() => undefined);
      if (typeof body?.email !== 'string' || body.type !== 'sign-in') return error(400, 'an e-mail address is needed');
      limits.push([SEND_SENDER, sender], [SEND_ADDRESS, body.email.trim().toLowerCase()]);
    } else if (path === '/sign-in/email-otp') limits.push([TRY_SENDER, sender]);
    for (const [limit, who] of limits) {
      const wait = await take(db, secret, limit, who);
      if (wait) return tooMany(wait);
    }
    if (limits.length) c.executionCtx.waitUntil(forgetOld(db));

    // The library answers "sent" also when the sending failed: we keep an eye on it ourselves.
    let failed = false;
    const watched: MailSender = {
      ...mail,
      sendCode: (to, code) =>
        mail.sendCode(to, code).catch((e) => {
          failed = true;
          // Only the code: the message may hold the address.
          log.error('the mail was not sent', { reason: String(e?.code ?? 'no code') });
        }),
    };
    const res = new Response(
      ...(await answer(
        makeAuth({ db, secret, mail: watched, origins: originsOf(c.env) }, originsOf(c.env)[0] ?? url.origin),
        c.req.raw,
      )),
    );
    if (failed) return error(502, 'the mail was not sent');
    if (path === '/delete-user') c.executionCtx.waitUntil(clearPhotos(c.env));
    res.headers.set('Cache-Control', 'no-store');
    // Only the iOS app needs the token; on the web the cookie does it, out of reach of the page's own scripts.
    if (c.req.header('Origin') !== APP_ORIGIN) res.headers.delete('set-auth-token');
    return res;
  })
  .notFound(() => error(404, 'not served here'))
  .onError((e, c) => {
    log.error('something went wrong', { endpoint: endpointOf(c), status: 500, err: e });
    return error(500, 'something went wrong');
  });

/** What the main Worker and the browser may keep: five minutes in all, so that what is taken down is soon gone. */
const SOON = 'public, max-age=60, s-maxage=240';
const SHARED_ROUTES = `/api/routes/${SHARED_SOURCE}`;

/** Shared routes, for everyone (everyone.ts). `/`: whether there are any here. */
export const everyone = new Hono<{ Bindings: Env }>()
  .basePath(SHARED_ROUTES)
  .use(async (c, next) => {
    const on = c.env.SHARING === 'on' && !!c.env.ACCOUNTS_DB && !!c.env.ACCOUNTS_SECRET && !!mailSender(c.env);
    if (!on) return error(404, 'no sharing here');
    await next();
    if (c.res.ok) c.header('Cache-Control', SOON);
  })
  .get('/', () => Response.json({ sharing: true }))
  .get(`/${ROUTE_ZOOM}/:x{[0-9]{1,4}}/:y{[0-9]{1,4}}`, async (c) =>
    Response.json({
      routes: await d1Everyone(c.env.ACCOUNTS_DB!).inSquare(Number(c.req.param('x')), Number(c.req.param('y'))),
    }),
  )
  .get('/route/:id', async (c) => {
    const route = await d1Everyone(c.env.ACCOUNTS_DB!).route(c.req.param('id'));
    return route ? Response.json({ route }) : error(404, 'not shared any more');
  })
  .get('/person/:id', async (c) => {
    const person = await d1Everyone(c.env.ACCOUNTS_DB!).person(c.req.param('id'));
    return person ? Response.json({ person }) : error(404, 'shares nothing any more');
  })
  .notFound(() => error(404, 'not served here'))
  .onError((e, c) => {
    log.error('something went wrong', { endpoint: endpointOf(c), status: 500, err: e });
    return error(500, 'something went wrong');
  });

export default {
  fetch(req, env, ctx) {
    setLevel(env.LOG_LEVEL);
    const shared = `${new URL(req.url).pathname}/`.startsWith(`${SHARED_ROUTES}/`);
    return (shared ? everyone : accounts).fetch(req, env, ctx);
  },
  /** Once a day (wrangler.jsonc). */
  scheduled(_, env, ctx) {
    setLevel(env.LOG_LEVEL);
    ctx.waitUntil(clearPhotos(env));
  },
} satisfies ExportedHandler<Env>;

async function answer(auth: ReturnType<typeof makeAuth>, req: Request): Promise<[BodyInit | null, ResponseInit]> {
  const res = await auth.handler(req);
  return [res.body, { status: res.status, headers: res.headers }];
}

type Who = { session: { id: string }; user: { id: string; email: string } };
type Asked = { db: D1Database; secret: string; who: Who };
type Asker = Omit<Asked, 'who'> & { who?: Who };

/** Written by the main Worker, the only one that reaches this one (services/edge/src/accounts.ts). */
const senderOf = (c: Context<{ Bindings: Env }>) => c.req.header('X-Whitelark-Sender') ?? 'unknown';

/** The pictures of deleted photos, out of the bucket: after each change, and daily for what failed. Also while photos are off. */
async function clearPhotos({ ACCOUNTS_DB: db, PHOTOS_BUCKET: bucket }: Env) {
  if (!db || !bucket) return;
  await d1Photos(db)
    .clearGone(bucket)
    .catch((err) => log.error('the pictures of deleted photos are still there', { err }));
}

/** A mail to the moderators when there are reports they don't know of, once a day at most. Never in the way of an answer. */
async function tellModerators(env: Env, db: D1Database, secret: string) {
  try {
    const mail = mailSender(env),
      to = moderatorsOf(env),
      reports = d1Reports(db);
    if (!mail || !to.length) return;
    const count = await reports.untold();
    if (!count || (await take(db, secret, REPORTED_MAIL, 'moderators'))) return;
    const sent = await Promise.allSettled(to.map((address) => mail.sendReported(address, count)));
    // When none got through, it is tried again tomorrow.
    if (sent.some((s) => s.status === 'fulfilled')) await reports.told();
    else log.error('no mail to the moderators was sent');
  } catch (e) {
    log.error('telling the moderators failed', { err: e });
  }
}

/** For the signed-in user's own things: who asks comes from the session alone, never from the body. */
const forUser = (c: Context<{ Bindings: Env }>, limit: Limit, act: (asked: Asked) => Promise<Response>) =>
  forAnyone(
    c,
    (who) => who && [limit, who.user.id],
    ({ who, ...on }) => act({ ...on, who: who! }),
  );

/** `limit`: how often this one may ask, and what is counted; undefined when they may not. */
async function forAnyone(
  c: Context<{ Bindings: Env }>,
  limit: (who?: Who) => [Limit, string] | undefined,
  act: (asked: Asker) => Promise<Response>,
): Promise<Response> {
  const { ACCOUNTS_DB: db, ACCOUNTS_SECRET: secret } = c.env,
    mail = mailSender(c.env),
    origins = originsOf(c.env);
  if (!db || !secret || !mail) return error(404, 'no accounts here');
  // A page of another site could send the user's cookie along.
  if (!origins.includes(c.req.header('Origin') ?? '')) return error(403, 'not from here');

  const origin = origins[0]!,
    headers = new Headers({ Origin: c.req.header('Origin')! });
  for (const name of ['Cookie', 'Authorization']) {
    const value = c.req.header(name);
    if (value) headers.set(name, value);
  }
  const asked = await makeAuth({ db, secret, mail, origins }, origin).handler(
    new Request(`${origin}${BASE}/get-session`, { headers }),
  );
  if (!asked.ok) return error(500, 'something went wrong');
  const who = (await asked.json<Who | null>()) ?? undefined,
    counted = limit(who);
  if (!counted) return error(401, 'not signed in');

  const wait = await take(db, secret, ...counted);
  if (wait) return tooMany(wait);
  const res = await act({ db, secret, who });
  res.headers.set('Cache-Control', 'no-store');
  // The library renews a session in use: the cookie with it.
  for (const cookie of asked.headers.getSetCookie()) res.headers.append('Set-Cookie', cookie);
  return res;
}

/** The signed-in user's own items, and nobody else's. */
const sync = (c: Context<{ Bindings: Env }>) =>
  forUser(c, SYNC_USER, async ({ db, who }) => {
    const text = await c.req.text();
    if (text.length > SYNC_LIMITS.request + 100_000) return error(413, 'too much at once');
    const req = readSyncRequest(parsed(text));
    if (!req) return error(400, 'not a sync request');
    return req.user !== who.user.id
      ? Response.json({ error: 'another account', user: who.user.id }, { status: 409 })
      : Response.json(await d1Items(db).sync({ user: who.user.id, session: who.session.id }, req));
  });

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
