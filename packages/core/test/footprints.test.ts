// Footprints pick what the country profiles picked (docs/PLAN-footprints.md, decision G): a frozen copy of the
// registry as it was before footprints (each country's lists, the world's, the sources' boxes), and the old way of
// choosing, compared with `ranked` over a grid of places across Norway, Sweden, Switzerland, Austria and around them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { BBox, LatLon } from '../src/domain';
import { countryAt, inShape, shape } from '../src/shapes';
import {
  BUILD_AREAS,
  ORDER,
  areaModels,
  countriesFor,
  placeCountries,
  placeParts,
  placeSources,
  ranked,
  sourceInfo,
  sourcesIn,
  type Port,
} from '../src/sources';

const NORWAY: BBox = { south: 57.9, west: 4.5, north: 71.3, east: 31.3 };
const SVALBARD: BBox = { south: 74.0, west: 10.0, north: 81.0, east: 34.0 };
const SWEDEN: BBox = { south: 55.3, west: 10.9, north: 69.1, east: 24.2 };
const SWITZERLAND: BBox = { south: 45.8, west: 5.9, north: 47.9, east: 10.6 };
const AUSTRIA: BBox = { south: 46.3, west: 9.5, north: 49.1, east: 17.2 };
const TIROL: BBox = { south: 46.6, west: 10.0, north: 47.8, east: 13.0 };
const EUREGIO_SOUTH: BBox = { south: 45.6, west: 10.3, north: 47.1, east: 12.5 };
const ALPS: BBox = { south: 43.2, west: 1.5, north: 49.5, east: 16.3 };
const NORDIC: BBox = { south: 54.5, west: 1.0, north: 71.5, east: 32.0 };

/** The old catalog's coverage, by source. */
const OLD_COVERAGE: Record<string, 'world' | BBox[]> = {
  'met-nordic': [NORDIC],
  'icon-ch': [ALPS],
  ecmwf: 'world',
  icon: 'world',
  gfs: 'world',
  'met-nordic-daily': [NORDIC],
  senorge: [NORWAY],
  'uv-daily': 'world',
  snowgrid: [AUSTRIA],
  varsom: [NORWAY, SVALBARD],
  regobs: [NORWAY, SVALBARD, SWEDEN],
  slf: [SWITZERLAND],
  'eaws-at': [AUSTRIA, EUREGIO_SOUTH],
  frost: [NORWAY, SVALBARD],
  nve: [NORWAY],
  vegvesen: [NORWAY],
  smhi: [SWEDEN],
  meteoswiss: [SWITZERLAND],
  imis: [SWITZERLAND],
  tawes: [AUSTRIA],
  'lwd-tirol': [TIROL],
  rainviewer: 'world',
  'kartverket-names': [NORWAY, SVALBARD],
  'geoadmin-names': [SWITZERLAND],
};

type Prefer = Partial<Record<Port, string[]>>;
const OLD_WORLD: Prefer = {
  weather: ['met-nordic', 'icon-ch', 'ecmwf', 'icon', 'gfs'],
  aloft: ['ecmwf', 'icon', 'gfs'],
  uv: ['uv-daily'],
  radar: ['rainviewer'],
};
const OLD_REGIONS: Record<string, Prefer> = {
  no: {
    weather: ['met-nordic', 'ecmwf', 'icon', 'gfs'],
    aloft: ['ecmwf', 'icon', 'gfs'],
    dailyWeather: ['met-nordic-daily'],
    snowpack: ['senorge'],
    avalanche: ['varsom'],
    observations: ['regobs'],
    stations: ['frost', 'nve', 'vegvesen'],
    places: ['kartverket-names'],
    uv: ['uv-daily'],
    radar: ['rainviewer'],
  },
  se: {
    weather: ['met-nordic', 'ecmwf', 'icon', 'gfs'],
    aloft: ['ecmwf', 'icon', 'gfs'],
    dailyWeather: ['met-nordic-daily'],
    observations: ['regobs'],
    stations: ['smhi'],
    uv: ['uv-daily'],
    radar: ['rainviewer'],
  },
  ch: {
    weather: ['icon-ch', 'icon', 'ecmwf', 'gfs'],
    aloft: ['icon', 'ecmwf', 'gfs'],
    avalanche: ['slf'],
    stations: ['meteoswiss', 'imis'],
    places: ['geoadmin-names'],
    uv: ['uv-daily'],
    radar: ['rainviewer'],
  },
  at: {
    weather: ['icon-ch', 'icon', 'ecmwf', 'gfs'],
    aloft: ['icon', 'ecmwf', 'gfs'],
    avalanche: ['eaws-at'],
    snowpack: ['snowgrid'],
    stations: ['tawes', 'lwd-tirol'],
    uv: ['uv-daily'],
    radar: ['rainviewer'],
  },
};
/** The ports each source filled. */
const PORTS: Record<string, Port[]> = {};
for (const [port, ids] of Object.entries(ORDER) as [Port, string[]][])
  for (const id of ids) (PORTS[id] ??= []).push(port);

const inBox = (p: LatLon, b: BBox) => p.lat >= b.south && p.lat <= b.north && p.lon >= b.west && p.lon <= b.east;

/**
 * The Alps' order (Switzerland's and Austria's lists) where the `alps` build area's drawn shape reaches past them:
 * the one change since footprints (decision E), in France's, Italy's, Germany's and Slovenia's Alps.
 */
const ALPS_ORDER: Prefer = { weather: OLD_REGIONS.ch.weather, aloft: OLD_REGIONS.ch.aloft };

/** The old `ranked`: the place's country's list, then the world's, those that cover it and are available. */
function oldRanked(port: Port, p: LatLon, country: string | undefined, available: (id: string) => boolean): string[] {
  const region =
    OLD_REGIONS[country ?? ''] ?? (inShape(shape('alps'), p) ? { ...OLD_WORLD, ...ALPS_ORDER } : OLD_WORLD);
  const ids = [...(region[port] ?? []), ...(OLD_WORLD[port] ?? [])];
  return [...new Set(ids)].filter((id) => {
    const c = OLD_COVERAGE[id];
    return PORTS[id]?.includes(port) && (c === 'world' || c.some((b) => inBox(p, b))) && available(id);
  });
}

/** A coarse grid over northern Europe and the Alps, finer along the borders that matter. */
function* places(): Generator<LatLon> {
  for (let lat = 36; lat <= 81; lat += 0.5) for (let lon = -10; lon <= 35; lon += 0.5) yield { lat, lon };
  // Norway–Sweden, the Swedish mountains, Svalbard's coast.
  for (let lat = 59; lat <= 70; lat += 0.2) for (let lon = 10.5; lon <= 21; lon += 0.2) yield { lat, lon };
  // Switzerland, Austria and their neighbours (France, Italy, Germany, Liechtenstein, Slovenia).
  for (let lat = 45.5; lat <= 49.3; lat += 0.08) for (let lon = 5.5; lon <= 17.3; lon += 0.08) yield { lat, lon };
}

/** Sources that came after the profiles: place names in France and Italy (docs/PLAN-search.md), and routes. */
const LATER = new Set([
  'tirol-names',
  'southtyrol-names',
  'igmi-names',
  'ign-names',
  'swiss-snow-routes',
  'swiss-hiking',
  'swiss-cycling',
  'swiss-mountainbiking',
  'southtyrol-hiking',
  'southtyrol-mountainbiking',
  'tirol-cycling',
  'norway-cycling',
  'norway-ski-tracks',
  'norway-foot-trails',
  'norway-closed',
  'swiss-closed',
]);

const PORT_LIST = Object.keys(ORDER) as Port[];
const AVAILABILITY: [string, (id: string) => boolean][] = [
  ['everything', () => true],
  ['no ICON-CH', (id) => id !== 'icon-ch'],
  ['no MET Nordic', (id) => id !== 'met-nordic'],
  ['no ECMWF', (id) => id !== 'ecmwf'],
];

test('footprints pick what the country profiles picked, everywhere on the grid', () => {
  let n = 0;
  for (const p of places()) {
    n++;
    const country = countryAt(p);
    for (const port of PORT_LIST)
      for (const [what, available] of port === 'weather' || port === 'aloft'
        ? AVAILABILITY
        : AVAILABILITY.slice(0, 1)) {
        const now = ranked(port, p, available)
            .map((s) => s.id)
            .filter((id) => !LATER.has(id))
            .join(),
          before = oldRanked(port, p, country, available).join();
        // The message only on a difference: building it for every check took most of the test's time.
        if (now !== before)
          assert.fail(`${port} at ${p.lat.toFixed(2)}, ${p.lon.toFixed(2)} (${what}): ${now}, was ${before}`);
      }
  }
  assert.ok(n > 15_000, `${n} places`);
});

test('every country with place names has a name to show', () => {
  for (const id of placeCountries()) assert.ok(shape(id).name, id);
  assert.deepEqual(placeSources('it'), ['southtyrol-names', 'igmi-names']);
  assert.deepEqual(placeParts('at'), ['Tirol']);
  assert.deepEqual(placeParts('it'), [], 'IGMI has the whole country');
});

test('the builder builds what it built for each country (step 2)', () => {
  const built = BUILD_AREAS.flatMap((a) => a.countries);
  assert.deepEqual(
    built.map((c) => c.id),
    Object.keys(OLD_REGIONS),
    'the same countries, in the same order',
  );
  // Weather models: each country's build area's, as its own list was.
  for (const a of BUILD_AREAS)
    for (const c of a.countries) assert.deepEqual(areaModels(a), OLD_REGIONS[c.id].weather, `weather in ${c.id}`);
  // Daily products, snow models, station networks, avalanche services and observations: where the countries' lists
  // named them, now from their footprints.
  for (const port of ['dailyWeather', 'snowpack', 'uv', 'stations', 'avalanche', 'observations'] as Port[])
    for (const id of ORDER[port]) {
      const before = built.filter((c) => OLD_REGIONS[c.id][port]?.includes(id)).map((c) => c.id);
      assert.deepEqual(
        countriesFor(sourceInfo(id)!, built).map((c) => c.id),
        before,
        `${port} ${id}`,
      );
    }
  // A country's core file: its first avalanche service and observation source, as its lists' first.
  for (const c of built)
    for (const port of ['avalanche', 'observations'] as Port[])
      assert.equal(sourcesIn(port, c)[0]?.id, OLD_REGIONS[c.id][port]?.[0], `core ${c.id} ${port}`);
});

test('the app loads the core files near the map, and every file without a box', async () => {
  const { coresNear } = await import('../src/tiles');
  const e = (box?: { south: number; west: number; north: number; east: number }) => ({
    path: 'p',
    generatedAt: 't',
    box,
  });
  const m = {
    generatedAt: 't',
    models: {},
    cores: {
      varsom: e({ south: 58.5, west: 5, north: 71.3, east: 29 }),
      'AT-07': e({ south: 46.65, west: 10.1, north: 47.75, east: 12.96 }),
      'IT-32-TN': e({ south: 45.67, west: 10.45, north: 46.53, east: 11.96 }),
      old: e(),
    },
  };
  const near = (lat: number, lon: number) =>
    coresNear(m, { south: lat, north: lat, west: lon, east: lon }).map((c) => c.part);
  assert.deepEqual(near(61.6, 8.3), ['varsom', 'old'], 'Jotunheimen');
  assert.deepEqual(near(47.27, 11.39), ['AT-07', 'IT-32-TN', 'old'], 'Innsbruck: Trentino is 80 km away');
  assert.deepEqual(near(46.8, 9.84), ['AT-07', 'IT-32-TN', 'old'], 'Davos');
  assert.equal(coresNear(m).length, 4, 'without a box, all');
  assert.deepEqual(
    coresNear({ generatedAt: 't', models: {}, core: { path: 'c', generatedAt: 't' } }).map((c) => c.part),
    ['no'],
    'the oldest builders: one file',
  );
});
