// The colour scales in use: core's defaults, with the user's edits on top. Absolute scales stay absolute; the user
// only changes which colour means which amount, once, for every map layer, legend and chart.
import { useSyncExternalStore } from 'react';
import { DEFAULT_SCALES, type Scale, type ScaleId } from '@whitelark/core';

const KEY = 'whitelark.scales';

type Scales = Record<ScaleId, Scale>;

function load(): Scales {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Scales>;
    const out = { ...DEFAULT_SCALES };
    for (const id of Object.keys(saved) as ScaleId[]) {
      const s = saved[id];
      if (DEFAULT_SCALES[id] && s?.stops?.length && (s.rev ?? 0) === (DEFAULT_SCALES[id].rev ?? 0))
        out[id] = { ...DEFAULT_SCALES[id], stops: s.stops, mode: s.mode ?? DEFAULT_SCALES[id].mode };
    }
    return out;
  } catch {
    return { ...DEFAULT_SCALES };
  }
}

let scales: Scales = load();
let version = 0;
const listeners = new Set<() => void>();

/** Current scales, for code outside React (map tile renderers). */
export const getScales = () => scales;
export const scalesVersion = () => version;

function commit(next: Scales) {
  scales = next;
  version++;
  const edited = Object.fromEntries(
    (Object.keys(next) as ScaleId[]).filter((id) => next[id] !== DEFAULT_SCALES[id]).map((id) => [id, next[id]]),
  );
  localStorage.setItem(KEY, JSON.stringify(edited));
  listeners.forEach((l) => l());
}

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
