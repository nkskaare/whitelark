// Codes shared by NVE's services (Varsom forecasts and Regobs observations).
import { ASPECTS, type Aspect, type ElevationBand } from '@whitelark/core';

/** '01111000' (N..NW, clockwise) → the aspects marked 1. */
export const nveAspects = (bits: string | null | undefined): Aspect[] => ASPECTS.filter((_, i) => bits?.[i] === '1');

/**
 * NVE's elevation fill: 1 above H1, 2 below H1, 3 above H1 and below H2 (outside the band), 4 between H2 and H1.
 * In Regobs the same codes are named after their icon: 1 "bottom white", 2 "bottom black", 4 "middle black".
 */
export function nveBand(
  fill: number | null | undefined,
  h1: number | null | undefined,
  h2?: number | null,
): ElevationBand {
  const a = h1 ?? 0,
    b = h2 || a,
    lo = Math.min(a, b),
    hi = Math.max(a, b);
  switch (fill) {
    case 1:
      return a > 0 ? { kind: 'above', m: a } : { kind: 'all' };
    case 2:
      return { kind: 'below', m: a };
    case 3:
      return { kind: 'outside', lower: lo, upper: hi };
    case 4:
      return { kind: 'between', lower: lo, upper: hi };
    default:
      return { kind: 'all' };
  }
}
