// What the routes share: the app's types, how an answer goes out, and the error answer.
import type { Context } from 'hono';
import type { Answer, Bucket, S3Env } from './bucket';

/** The Worker's settings (wrangler.jsonc, secrets) and what a request carries through the routes. */
/** `SEARCH_CONTACT`: an e-mail address or URL for the place-name APIs' User-Agent (geo.admin.ch asks for one). */
/** The accounts Worker (services/accounts, accounts.ts): `ACCOUNTS`, bound on Cloudflare; `ACCOUNTS_ORIGIN`, its address elsewhere. */
/** `MAP_KEY_<NAME>`: a key a map needs (relay.ts `mapKeys`), a secret like the bucket's. */
/** `LOG_LEVEL`: debug, info (the default), warn, error or silent (log.ts). */
export type Env = S3Env & {
  WIND_ORIGIN?: string;
  SEARCH_CONTACT?: string;
  LOG_LEVEL?: string;
  ACCOUNTS?: Pick<Fetcher, 'fetch'>;
  ACCOUNTS_ORIGIN?: string;
} & {
  [key: `MAP_KEY_${string}`]: string | undefined;
};
export type App = { Bindings: Env; Variables: { bucket: Bucket } };

/** Packed bytes go out as they are ('manual') and the browser unpacks them. */
export const send = (body: BodyInit | null, a: { gzip: boolean; cache: string; type?: string; status?: number }) =>
  new Response(body, {
    status: a.status ?? 200,
    headers: {
      'Content-Type': a.type ?? 'application/json',
      'Cache-Control': a.cache,
      ...(a.gzip ? { 'Content-Encoding': 'gzip' } : {}),
    },
    encodeBody: a.gzip ? 'manual' : 'automatic',
  });

/** An answer from the bucket, or the 404 when there is none. */
export const reply = (c: Pick<Context, 'notFound'>, a: Answer | undefined) => (a ? send(a.body, a) : c.notFound());

export const error = (status: number, message: string) =>
  Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
