// Which saved colour scale edits this version of the app can use.
import { DEFAULT_SCALES, type Scale, type ScaleId } from '@whitelark/core';

type Edited = Partial<Record<ScaleId, Scale>>;

/**
 * The edited scales we can use, of those saved: not one whose default has changed since. `newer`: those from a newer
 * version of the app on another device, kept as they are and saved along, so that an edit here doesn't lose them.
 */
export function readScales(saved: unknown): { usable: Edited; newer: Record<string, unknown> } {
  const usable: Edited = {},
    newer: Record<string, unknown> = {};
  if (typeof saved !== 'object' || !saved) return { usable, newer };
  for (const [key, s] of Object.entries(saved as Edited)) {
    const id = key as ScaleId,
      ours = DEFAULT_SCALES[id],
      ahead = (s?.rev ?? 0) - (ours?.rev ?? 0);
    if (!ours || ahead > 0) newer[key] = s;
    else if (s?.stops?.length && ahead === 0) usable[id] = { ...ours, stops: s.stops, mode: s.mode ?? ours.mode };
  }
  return { usable, newer };
}
