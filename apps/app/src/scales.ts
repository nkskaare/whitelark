// The colour scales in use: core's defaults, with the user's edits on top. Absolute scales stay absolute; the user
// only changes which colour means which amount, once, for every map layer, legend and chart.
import { useSyncExternalStore } from 'react';
import { DEFAULT_SCALES, type Scale, type ScaleId } from '@whitelark/core';
import { readScales } from './scaleEdits';
import { items } from './store';
import { trackedSetting } from './store/tracked';

type Scales = Record<ScaleId, Scale>;

const saved = trackedSetting(items, 'scales', (v) => {
  const { usable, newer } = readScales(v);
  return { ...newer, ...usable };
});
const inUse = (v: unknown): Scales => ({ ...DEFAULT_SCALES, ...readScales(v).usable });
let kept = saved.load();
let scales = inUse(kept);
let version = 0;
const listeners = new Set<() => void>();

/** Current scales, for code outside React (map tile renderers). */
export const getScales = () => scales;
export const scalesVersion = () => version;

function show(next: Scales) {
  scales = next;
  version++;
  listeners.forEach((l) => l());
}

function commit(next: Scales) {
  const edited = Object.fromEntries(
    (Object.keys(next) as ScaleId[]).filter((id) => next[id] !== DEFAULT_SCALES[id]).map((id) => [id, next[id]]),
  );
  kept = { ...readScales(kept).newer, ...edited };
  saved.save(kept);
  show(next);
}
saved.onElsewhere((v) => {
  kept = v;
  show(inUse(v));
});

export function setScale(s: Scale) {
  const stops = [...s.stops].sort((a, b) => a[0] - b[0]);
  commit({ ...scales, [s.id]: { ...s, stops } });
}
export const resetScale = (id: ScaleId) => commit({ ...scales, [id]: DEFAULT_SCALES[id] });
export const isEdited = (id: ScaleId) => scales[id] !== DEFAULT_SCALES[id];

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** The scales, re-rendering when the user edits one. */
export const useScales = () => useSyncExternalStore(subscribe, getScales);

/** Opaque version of a scale stop's colour, for chart fills that set their own alpha. */
export const solid = (hex: string) => hex.slice(0, 7);
