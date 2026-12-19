// The local wind model is solved by the wind service (services/wind, with the solver in packages/windmodel): this asks
// it for a box and gets back the wind near the ground, streamlines and the inflow profile it used.
import { DATA_BASE } from './data/base';
export type WindQuery = {
  lat: number; lon: number; sizeKm: number; time: number; model: string; stable: boolean;
  /** Wind set by hand (10 m above ground) instead of the forecast. */
  manual?: { fromDeg: number; speed10: number };
};

export type WindLevel = { z: number; speed: number; fromDeg: number; label: string };

export type WindModelResult = {
  box: { lat: number; lon: number; sizeM: number; fromDeg: number; stable: boolean; corners: [number, number][] };
  inflow: { ground: number; model: string; time: string; levels: WindLevel[] } | { manual: { fromDeg: number; speed10: number } };
  grid: { n: number; nz: number; h: number; floor: number; lid: number; terrain: { min: number; max: number } };
  /** n × n, row j across the box (to the left of the wind), column i along it (upwind first). */
  surface: { agl: number; residual: number; speed: number[]; u: number[]; v: number[] };
  lines: { path: [number, number][]; speed: number }[];
  max: { speed: number; ratio: number };
  ms: { input: number; solve: number };
};

/** Where the service answers: behind the Worker, as the rest of /api (services/edge, WIND_ORIGIN). */
const WIND_URL = `${DATA_BASE}/api/wind`;

/**
 * Whether a wind service answers here: asked with no place, it says what it needs (400). Where none is set up (the
 * Worker answers 404, as on whitelark.app for now) or it doesn't answer, the app hides the wind model.
 */
export const windServed = (): Promise<boolean> =>
  fetch(WIND_URL).then((r) => r.status === 400, () => false);

export async function fetchWindModel(q: WindQuery, signal: AbortSignal): Promise<WindModelResult> {
  const p = new URLSearchParams({
    lat: q.lat.toFixed(4), lon: q.lon.toFixed(4), size: String(q.sizeKm), time: String(q.time), model: q.model, stable: q.stable ? '1' : '0',
    ...(q.manual ? { from: String(q.manual.fromDeg), speed: String(q.manual.speed10) } : {}),
  });
  const res = await fetch(`${WIND_URL}?${p}`, { signal }).catch(() => {
    throw new Error('the wind service is not running (pnpm wind)');
  });
  const body = await res.json().catch(() => ({ error: `the wind service answered ${res.status}` }));
  if (!res.ok || body.error) throw new Error(body.error ?? `the wind service answered ${res.status}`);
  return body as WindModelResult;
}
