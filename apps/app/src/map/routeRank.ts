// Which of the routes in a square show at which zoom (docs/PLAN-sharing.md).
import { isOfficial, type LibraryRoute } from '@whitelark/core';

/**
 * Each route's place among those of its activity, 0 for the most hearts: its best one of the squares it goes through, so that
 * it doesn't matter which of them came first, and all of a route shows or none. Official ones count as the most popular: first,
 * always, and without taking a place from the others.
 */
export class RouteRank {
  private readonly squares = new Map<string, Map<string, number>>();

  /** What a square holds now, the most hearts first, as the server sends them. Answers whose place that changed. */
  set(square: string, routes: LibraryRoute[]): string[] {
    const count = new Map<string, number>(),
      places = new Map<string, number>();
    for (const r of routes) {
      if (isOfficial(r.credit)) continue;
      const a = r.meta.activities[0],
        n = count.get(a) ?? 0;
      places.set(r.id, n);
      count.set(a, n + 1);
    }
    const touched = [...new Set([...(this.squares.get(square)?.keys() ?? []), ...places.keys()])],
      were = touched.map((id) => this.best(id));
    this.squares.set(square, places);
    return touched.filter((id, i) => this.best(id) !== were[i]);
  }
  drop(square: string) {
    this.squares.delete(square);
  }
  of(r: LibraryRoute): number {
    return isOfficial(r.credit) ? 0 : this.best(r.id);
  }
  private best(id: string): number {
    let best = Infinity;
    for (const places of this.squares.values()) best = Math.min(best, places.get(id) ?? Infinity);
    return best;
  }
}
