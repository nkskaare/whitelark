// The wind service: runs the local wind model (@whitelark/windmodel) for a box the app asks for. Terrain from the
// elevation tiles, the inflow wind by height from the forecast (Open-Meteo) at the box centre and hour, solved on
// the CPU here rather than on the phone.
//
//   GET /wind?lat=61.48&lon=8.40&size=6&time=<ms>&model=met-nordic&stable=0[&from=270&speed=12]
//
// from/speed: wind set by hand (10 m above ground) instead of the forecast. Answers are cached by their inputs.
import { createServer } from 'node:http';
import { onNotice, windProfile } from '@whitelark/adapters';
import type { WindProfile } from '@whitelark/core';
import { boxCorners, meanWind, solveBox, streamlines, uniformInflow, type Inflow } from '@whitelark/windmodel';
import { logUncaught, nodeLogger } from '@whitelark/log/node';
import { elevationSampler } from './dem';

const log = nodeLogger({ service: 'wind' });
logUncaught(log);
onNotice((message, about) => log.warn(message, about));

const PORT = Number(process.env.PORT ?? 5200);
const CELLS = Number(process.env.WIND_CELLS ?? 128);

/** The free-air wind from a forecast profile: heights 100 m and more above the model's ground (lower ones already
 * carry the ground's slowing, which the model adds itself over the real terrain). */
function inflowOf(p: WindProfile): Inflow {
  const free = p.levels.filter((l) => l.z >= p.ground + 100);
  const use = free.length ? free : p.levels.slice(0, 1).map((l) => ({ ...l, speed: l.speed / 0.7 }));
  const comp = (l: { speed: number; fromDeg: number }, f: typeof Math.sin) => -l.speed * f((l.fromDeg * Math.PI) / 180);
  return { z: use.map((l) => l.z), east: use.map((l) => comp(l, Math.sin)), north: use.map((l) => comp(l, Math.cos)) };
}

const cache = new Map<string, Promise<unknown>>();

async function solve(q: URLSearchParams) {
  const lat = Number(q.get('lat') ?? NaN),
    lon = Number(q.get('lon') ?? NaN),
    sizeM = Math.min(12, Math.max(2, Number(q.get('size') ?? 6))) * 1000;
  const time = Number(q.get('time') ?? Date.now()),
    model = q.get('model') ?? 'met-nordic',
    stable = q.get('stable') === '1';
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) throw new Error('lat and lon are needed');
  const t0 = performance.now();
  const manual =
    q.has('from') && q.has('speed') ? { fromDeg: Number(q.get('from')), speed10: Number(q.get('speed')) } : undefined;
  const profile = manual ? undefined : await windProfile(lat, lon, time, model);
  const inflow = manual ? uniformInflow(manual.fromDeg, manual.speed10) : inflowOf(profile!);
  if (!inflow.z.length) throw new Error('no wind in the forecast here');

  // Terrain: sample the centre first to face the box into the wind of the lowest 1.5 km above it.
  const r = (sizeM / 2) * Math.SQRT2,
    dLat = r / 111320,
    dLon = r / (111320 * Math.cos((lat * Math.PI) / 180));
  const elev = await elevationSampler(sizeM <= 8000 ? 12 : 11, lon - dLon, lat - dLat, lon + dLon, lat + dLat);
  const centre = elev(lat, lon);
  const { fromDeg } = manual ?? meanWind(inflow, centre, centre + 1500);
  const box = { lat, lon, sizeM, fromDeg, inflow, vertical: stable ? 0.15 : 1 };
  const t1 = performance.now();
  const { domain, surface } = solveBox(box, CELLS, elev);
  const t2 = performance.now();

  let best = 0,
    maxRatio = 0;
  for (let c = 0; c < surface.speed.length; c++) {
    if (surface.speed[c] > surface.speed[best]) best = c;
    maxRatio = Math.max(maxRatio, surface.ratio[c]);
  }
  const round = (a: Float32Array) => Array.from(a, (x) => Math.round(x * 10) / 10);
  return {
    box: { lat, lon, sizeM, fromDeg, stable, corners: boxCorners(box) },
    // The wind that came in, by height (forecast levels, or the hand-set wind).
    inflow: profile
      ? { ground: profile.ground, model: profile.model, time: profile.time, levels: profile.levels }
      : { manual },
    grid: {
      n: CELLS,
      nz: domain.nz,
      h: domain.h,
      floor: domain.floor,
      lid: domain.lid,
      terrain: { min: Math.min(...domain.terrain), max: Math.max(...domain.terrain) },
    },
    surface: {
      agl: surface.agl,
      residual: surface.residual,
      speed: round(surface.speed),
      u: round(surface.u),
      v: round(surface.v),
    },
    lines: streamlines(box, surface),
    max: { speed: surface.speed[best], ratio: maxRatio },
    ms: { input: Math.round(t1 - t0), solve: Math.round(t2 - t1) },
  };
}

createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname !== '/wind') {
    res.writeHead(404).end();
    return;
  }
  const q = url.searchParams;
  const key =
    ['lat', 'lon', 'size', 'model', 'stable', 'from', 'speed'].map((k) => q.get(k)).join('|') +
    `|${Math.floor(Number(q.get('time')) / 3600e3)}`;
  let job = cache.get(key);
  if (!job) {
    job = solve(q);
    cache.set(key, job);
    job.catch(() => cache.delete(key));
    if (cache.size > 200) cache.delete(cache.keys().next().value!);
  }
  try {
    const body = JSON.stringify(await job);
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(body);
  } catch (e) {
    // Asked with no place: the app only wants to know whether there is a wind service here.
    if (q.has('lat'))
      log.warn('wind not solved', { endpoint: '/wind', status: 400, model: q.get('model') ?? undefined, err: e });
    res
      .writeHead(400, { 'Content-Type': 'application/json' })
      .end(JSON.stringify({ error: String((e as Error).message ?? e) }));
  }
}).listen(PORT, () => log.info(`wind service on http://localhost:${PORT}/wind`, { reason: `${CELLS} cells a side` }));
