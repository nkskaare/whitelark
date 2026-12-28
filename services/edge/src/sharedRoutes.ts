// The routes people share (docs/PLAN-sharing.md) as a source like any other: the adapter to our own database, which only
// the accounts Worker reaches. Asked with nothing about who asks, as the answers are kept for others.
import { LiveSourceError } from '@whitelark/adapters';
import {
  mercatorRange,
  ROUTE_ZOOM,
  SHARED_SOURCE,
  type BBox,
  type LibraryRoute,
  type RouteSource,
} from '@whitelark/core';
import { passToAccounts } from './accounts';
import type { Env } from './http';

export class SharedRoutes implements RouteSource {
  readonly id = SHARED_SOURCE;
  /** `origin`: ours. */
  constructor(
    private readonly env: Pick<Env, 'ACCOUNTS' | 'ACCOUNTS_ORIGIN'>,
    private readonly origin: string,
  ) {}

  async inBox({ box, signal }: { box: BBox; signal?: AbortSignal }): Promise<LibraryRoute[]> {
    // The database holds them by square. A hair inside the box, or rounding adds the squares beside it.
    const by = 1e-6;
    const { x0, x1, y0, y1 } = mercatorRange(
      { south: box.south + by, north: box.north - by, west: box.west + by, east: box.east - by },
      ROUTE_ZOOM,
    );
    const asked: Promise<{ routes: LibraryRoute[] } | undefined>[] = [];
    for (let x = x0; x <= x1; x++)
      for (let y = y0; y <= y1; y++) asked.push(this.ask(`${ROUTE_ZOOM}/${x}/${y}`, signal));
    const found = (await Promise.all(asked)).flatMap((a) => a?.routes ?? []);
    return [...new Map(found.map((r) => [r.id, r])).values()];
  }

  async byId({ id, signal }: { id: string; signal?: AbortSignal }): Promise<LibraryRoute | undefined> {
    return (await this.ask<{ route: LibraryRoute }>(`route/${encodeURIComponent(id)}`, signal))?.route;
  }

  /** Undefined where there is nothing, or no sharing here. */
  private async ask<T>(path: string, signal?: AbortSignal): Promise<T | undefined> {
    const res = await passToAccounts(new Request(`${this.origin}/api/routes/${this.id}/${path}`, { signal }), this.env);
    if (res.status === 404) return undefined;
    if (!res.ok) throw new LiveSourceError(res.status, `shared routes: ${res.status}`);
    return (await res.json()) as T;
  }
}
