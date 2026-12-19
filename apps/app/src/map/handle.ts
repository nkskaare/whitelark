// The live map, for code outside the map component that must drive it (the performance check, perf/). In dev it is
// also window.whitelarkMap for the console.
import type { Map as MlMap } from 'maplibre-gl';

let current: MlMap | undefined;
export const setMapHandle = (m: MlMap | undefined) => {
  current = m;
};
export const mapHandle = () => current;
