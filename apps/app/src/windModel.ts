// The local wind model is solved by the wind service (services/wind, with the solver in packages/windmodel): this asks
// it for a box and gets back the wind near the ground, streamlines and the inflow profile it used.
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

/** Where the service answers: the dev server proxies /api/wind to it; set VITE_WIND_URL elsewhere (the iOS app). */
const WIND_URL: string = import.meta.env.VITE_WIND_URL ?? '/api/wind';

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
