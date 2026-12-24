// Shared HTTP helper. MET and NVE ask clients to identify themselves.
import { notice } from './notice';

export const USER_AGENT = 'whitelark/0.1 (+https://whitelark.app)';

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(message);
  }
}

/** The source said to wait longer than is worth waiting in one request (its hourly or daily limit). */
export class RateLimited extends HttpError {
  constructor(
    message: string,
    body: string,
    readonly retryAfterSec: number,
  ) {
    super(message, 429, body);
  }
}

/** A live service's refusal or failure, with its status (429: busy). The Worker passes it on; nothing retries. */
export class LiveSourceError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
/** The same, from a place-name search. */
export class PlaceSearchError extends LiveSourceError {}

/** Longer waits than this are not waited out: the caller gets a RateLimited error and decides. */
const MAX_WAIT_S = 120;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * GET JSON. On 429 (rate limit) waits as long as the source asks and retries, up to `retries429` times, if that is at
 * most two minutes (the per-minute limit); a longer wait throws RateLimited.
 */
export async function getJson<T>(url: string, init: RequestInit = {}, retries429 = 2): Promise<T> {
  return JSON.parse(
    await getText(url, { ...init, headers: { Accept: 'application/json', ...(init.headers ?? {}) } }, retries429),
  ) as T;
}

/**
 * GET text (XML feeds, CSV files), with the same waiting on 429 as getJson. `encoding` for files that are not UTF-8
 * (MeteoSwiss's metadata is Latin-1).
 */
export async function getText(
  url: string,
  init: RequestInit = {},
  retries429 = 2,
  encoding = 'utf-8',
): Promise<string> {
  const res = await fetch(url, {
    // Never hang: a source that stops answering fails the request after two minutes (cold reads can take ~45 s).
    signal: AbortSignal.timeout(120_000),
    ...init,
    headers: { 'User-Agent': USER_AGENT, ...(init.headers ?? {}) },
  });
  if (res.status === 429) {
    const wait = Number(res.headers.get('retry-after')) || 61;
    if (wait > MAX_WAIT_S || retries429 <= 0) {
      const body = await res.text().catch(() => '');
      throw new RateLimited(
        `rate limited by ${new URL(url).host} for ${Math.round(wait / 60)} min: ${body.slice(0, 160)}`,
        body,
        wait,
      );
    }
    notice('rate limited, waiting', { source: new URL(url).host, reason: `trying again in ${wait} s` });
    await sleep(wait * 1000);
    return getText(url, init, retries429 - 1, encoding);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new HttpError(
      `${res.status} ${res.statusText} for ${url.slice(0, 120)}: ${body.slice(0, 200)}`,
      res.status,
      body,
    );
  }
  return encoding === 'utf-8' ? res.text() : new TextDecoder(encoding).decode(await res.arrayBuffer());
}
