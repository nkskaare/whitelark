// /api/account and /api/routes/user, passed on to the accounts Worker (services/accounts), the only one that reaches the
// accounts' database.
import { error, type Env } from './http';
import { log } from './log';

/**
 * On Cloudflare through the service binding, in Docker Compose over HTTP. Who asks goes along in a header of ours, always
 * written here so that a caller can't choose it: Wrangler's local runtime takes `CF-Connecting-IP` off a request sent on.
 */
export async function passToAccounts(req: Request, env: Pick<Env, 'ACCOUNTS' | 'ACCOUNTS_ORIGIN'>): Promise<Response> {
  const { ACCOUNTS: worker, ACCOUNTS_ORIGIN: origin } = env;
  if (!worker && !origin) return error(404, 'no accounts here');
  const url = new URL(req.url);
  const on = new Request(worker ? req.url : origin!.replace(/\/$/, '') + url.pathname + url.search, req);
  on.headers.set('X-Whitelark-Sender', req.headers.get('CF-Connecting-IP') ?? 'unknown');
  if (worker) return worker.fetch(on);
  on.headers.set('Accept-Encoding', 'identity'); // passed on as it comes, also to a caller who can't unpack it
  return fetch(on, { redirect: 'manual' }).catch((err) => {
    log.error('the accounts service did not answer', { status: 502, err });
    return error(502, 'the accounts service did not answer');
  });
}

/**
 * The routes people share (docs/PLAN-sharing.md), as everyone sees them: asked with nothing about who asks, as the answer
 * is kept for others (worker.ts). `/api/routes/user` says whether there are any here.
 */
export async function sharedRoutes(address: string, env: Pick<Env, 'ACCOUNTS' | 'ACCOUNTS_ORIGIN'>): Promise<Response> {
  const { pathname, search } = new URL(address),
    first = pathname === '/api/routes/user';
  // Anything after a ? would be the same answer, kept once more.
  const res = search ? undefined : await passToAccounts(new Request(address), env);
  if (res?.ok) return new Response(res.body, res);
  if (first) return Response.json({ sharing: false }, { headers: { 'Cache-Control': 'no-store' } });
  return res && res.status !== 404 ? error(502, 'the shared routes did not answer') : error(404, 'no such routes');
}
