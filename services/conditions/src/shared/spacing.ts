// How often a model is built: a minimum spacing between built runs, for a machine that can't build every run in time
// (BUILD_MIN_HOURS). Pure, so the rule is tested without a store or a source (test/spacing.test.ts).
import { TILE_FORMAT, type BBox, type ManifestModel } from '@whitelark/core';
import { log } from './log';

/**
 * Hours per model from the setting's text, `met-nordic:3,icon-ch:6`. An entry that isn't a model and a number above 0
 * is left out and named in a warning: a typo must not stop the builder.
 */
export function parseMinHours(text = '', warn: (message: string) => void = log.warn): Record<string, number> {
  const out: Record<string, number> = {};
  for (const entry of text.split(',').map((s) => s.trim())) {
    if (!entry) continue;
    const [model, hours, ...rest] = entry.split(':').map((s) => s.trim());
    const h = Number(hours);
    if (model && !rest.length && Number.isFinite(h) && h > 0) out[model] = h;
    else warn(`BUILD_MIN_HOURS: "${entry}" is not <model>:<hours>, left out`);
  }
  return out;
}

const boxKey = (boxes: BBox[]) => boxes.map((b) => [b.south, b.west, b.north, b.east].join()).join(';');

/**
 * Is the source's latest run to be built, given what the manifest says was built last? Not the same run again, unless
 * its files are in an older format. A newer run once it is `minHours` after the built one, by the runs' own times: how
 * long a build took, or when it started, doesn't move the next one. The spacing doesn't hold back a run where the built
 * files are in an older format or over other boxes than today's.
 */
export function runDue(
  built: Pick<ManifestModel, 'run' | 'format' | 'built' | 'builtAll'> | undefined,
  latestRun: string,
  boxes: BBox[],
  minHours = 0,
): boolean {
  if (!built || built.format !== TILE_FORMAT) return true;
  if (built.run === latestRun) return false;
  if (!minHours || boxKey(built.builtAll ?? (built.built ? [built.built] : [])) !== boxKey(boxes)) return true;
  return Date.parse(latestRun) - Date.parse(built.run) >= minHours * 3600e3;
}
