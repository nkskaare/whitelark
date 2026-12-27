// Which of the routes users share show at which zoom, and how strongly (docs/PLAN-sharing.md).
import type { LibraryRoute } from '@whitelark/core';

/** From this many hearts a line is drawn at its strongest. */
const MANY = 50;
/**
 * 0 to 1: how strongly a route's line is drawn. From the number of hearts alone, not from the routes around it, so that it
 * looks the same everywhere. The first hearts count for the most.
 */
export const strengthOf = (hearts: number) => Math.min(1, Math.log1p(hearts) / Math.log1p(MANY));

/**
 * Each route's place among those of its activity, 0 for the most hearts: its best one of the squares it goes through, so that
 * it doesn't matter which of them came first, and all of a route shows or none.
 */
export class SharedRank {
  private readonly squares = new Map<string, Map<string, number>>();

  /** What a square holds now, the most hearts first, as the server sends them. */
  set(square: string, routes: LibraryRoute[]) {
    const count = new Map<string, number>(),
      places = new Map<string, number>();
    for (const r of routes) {
      const a = r.meta.activities[0],
        n = count.get(a) ?? 0;
      places.set(r.id, n);
      count.set(a, n + 1);
    }
    this.squares.set(square, places);
  }
  drop(square: string) {
    this.squares.delete(square);
  }
  of(id: string): number {
    let best = Infinity;
    for (const places of this.squares.values()) best = Math.min(best, places.get(id) ?? Infinity);
    return best;
  }
}
