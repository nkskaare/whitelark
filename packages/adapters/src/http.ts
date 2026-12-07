// Shared HTTP helper. MET and NVE ask clients to identify themselves.
export const USER_AGENT = 'snowy-poc/0.1 (local prototype)';

export class HttpError extends Error {
  constructor(message: string, readonly status: number, readonly body: string) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** GET JSON. On 429 (rate limit) waits a minute and retries, up to `retries429` times. */
export async function getJson<T>(url: string, init: RequestInit = {}, retries429 = 2): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...(init.headers ?? {}) },
  });
  if (res.status === 429 && retries429 > 0) {
    const wait = Number(res.headers.get('retry-after')) || 61;
    console.warn(`  rate limited by ${new URL(url).host}, retrying in ${wait} s`);
    await sleep(wait * 1000);
    return getJson(url, init, retries429 - 1);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new HttpError(`${res.status} ${res.statusText} for ${url.slice(0, 120)}: ${body.slice(0, 200)}`, res.status, body);
  }
  return (await res.json()) as T;
}
