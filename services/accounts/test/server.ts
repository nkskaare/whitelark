// The accounts Worker over a database in memory, asked as the app asks it, with made-up addresses.
import assert from 'node:assert/strict';
import worker, { type Env } from '../src/worker';
import { memoryD1 } from './d1';
import { memoryR2 } from './r2';

export const SCANNER_KEY = 'scanner-test-only-0123456789abcdef';
export const WEB = 'https://app.test',
  APP = 'capacitor://localhost';

/** A server of its own, with the mails it sent. */
export function server(more: Partial<Env> = {}) {
  const { d1, db } = memoryD1();
  const bucket = memoryR2();
  const sent: { to: string; from: unknown; subject: string; text?: string }[] = [];
  const env = {
    ACCOUNTS_DB: d1,
    ACCOUNTS_SECRET: 'test-only-0123456789abcdef0123456789',
    ACCOUNTS_MAIL: 'cloudflare',
    ACCOUNTS_MAIL_FROM: 'codes@app.test',
    ACCOUNTS_ORIGINS: `${WEB},${APP}`,
    SHARING: 'on',
    PHOTOS: 'on',
    PHOTOS_BUCKET: bucket.r2,
    PHOTOS_SCANNER_KEY: SCANNER_KEY,
    EMAIL: { send: async (m: (typeof sent)[number]) => (sent.push(m), { messageId: 'm' }) },
    ...more,
  } as unknown as Env;
  const work: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => void work.push(p), passThroughOnException() {}, props: {} };
  const call = async (
    path: string,
    o: { body?: object; form?: FormData; sender?: string; headers?: Record<string, string> } = {},
  ) => {
    const res = await worker.fetch(
      new Request(`https://app.test${path.startsWith('/api/') ? path : `/api/account${path}`}`, {
        method: o.body || o.form ? 'POST' : 'GET',
        headers: {
          Origin: WEB,
          'X-Whitelark-Sender': o.sender ?? '192.0.2.1',
          ...(o.body ? { 'Content-Type': 'application/json' } : {}),
          ...o.headers,
        },
        ...(o.body || o.form ? { body: o.form ?? JSON.stringify(o.body) } : {}),
      }) as Parameters<typeof worker.fetch>[0],
      env,
      ctx as unknown as ExecutionContext,
    );
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (res.headers.get('Content-Type') === 'image/jpeg')
      return { status: res.status, headers: res.headers, body: bytes };
    const text = new TextDecoder().decode(bytes);
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : undefined };
  };
  /** As the app's own client asks (apps/app/src/account/client.ts), with this cookie. */
  const asApp = (headers: Record<string, string>) =>
    (async (url: string, init: RequestInit) => {
      const req = new Request(url, init);
      for (const [k, v] of Object.entries({ Origin: WEB, ...headers })) req.headers.set(k, v);
      return worker.fetch(req as Parameters<typeof worker.fetch>[0], env, ctx as unknown as ExecutionContext);
    }) as typeof fetch;
  const send = (email: string, sender?: string) =>
    call('/email-otp/send-verification-otp', { body: { email, type: 'sign-in' }, sender });
  const code = () => sent.at(-1)!.subject.slice(0, 6);
  const enter = (email: string, otp: string, headers?: Record<string, string>) =>
    call('/sign-in/email-otp', { body: { email, otp }, headers });
  /** Signs in with a new code; answers the cookie, to send along. */
  const signIn = async (email: string) => {
    assert.equal((await send(email)).status, 200);
    const res = await enter(email, code());
    assert.equal(res.status, 200);
    return {
      Cookie: res.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; '),
    };
  };
  const who = async (headers: Record<string, string>) =>
    (await call('/get-session', { headers })).body?.user?.email as string | undefined;
  const count = (table: string) => (db.prepare(`select count(*) n from "${table}"`).get() as { n: number }).n;
  /** What the Worker does after its answers, done; then the daily run too, if asked for. */
  const settled = async (daily = false) => {
    if (daily) worker.scheduled({} as ScheduledController, env, ctx as unknown as ExecutionContext);
    while (work.length) await work.shift();
  };
  return { call, asApp, send, enter, signIn, who, code, sent, db, count, work, bucket, settled, env };
}
