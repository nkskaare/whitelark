# Plan: the app's data loading on TanStack Query

From the user (2026-12-19), after the Worker moved to Hono: look for small libraries that make our own code easier to
read. The app's data loading is the clearest case.

## Today

The app loads its data with about 15 hand-written hooks and effects, each repeating the same pattern: `useEffect`, a
`live` flag (or an `AbortController`) so a late answer doesn't land after the inputs changed, `setX((old) => same ?
old : new)` so an equal answer doesn't redraw, `JSON.stringify(...)` in the dependency list, and for some a
`setInterval` with a visibility check. Where:

| Data                        | Where                                                               | Extra                                                |
| --------------------------- | ------------------------------------------------------------------- | ---------------------------------------------------- |
| Manifest                    | `App.tsx` (+ `getManifest`'s own 60 s throttle, `startConditions`)  | every 5 min while visible                            |
| Core files                  | `App.tsx`, `getCore` (own promise memo)                             | started before the map                               |
| Weather tiles in view       | `App.tsx` (`weatherInView` / `loadView`)                            | draw what is in memory, then again when loaded       |
| Daily tiles in view         | `App.tsx` (`dailyInView` / `loadDaily`)                             | same                                                 |
| Wind aloft in view          | `App.tsx` (`aloftInView` / `loadAloft`)                             | same, plus a loading flag                            |
| Cells (point, route)        | `App.tsx` `cellsAt`: a function that calls `useState` / `useEffect` |                                                      |
| Local wind model            | `App.tsx`                                                           | 250 ms wait, abort, running/error state              |
| Stations, latest, an hour   | `stations.ts`                                                       | every 5 min; keep the last hour while the next loads |
| A station's series          | `StationCard.tsx`                                                   | keep while the same station                          |
| Radar frames                | `data/radar.ts`                                                     | every 5 min                                          |
| Terrain, sky, route profile | `PointCard.tsx`, `sunHours.ts`, `route/profile.ts`                  | 120–150 ms wait; work in a worker, not the network   |

What stays as it is: the storage under it. Tiles and core files live in the Cache API and work offline
(`cachedFetch`), map packs in OPFS, and decoded tiles in `data/conditions.ts`' own memory (least recently used,
coarse tiles filling in for missing fine ones). That layer is about tiles, not about React, and it is good.

## Proposal

**[TanStack Query](https://tanstack.com/query)** (`@tanstack/react-query`, MIT, one dependency of its own:
`@tanstack/query-core`; 34 KB minified, about 10 KB gzipped, for what we would use: about 1.4 % on top of the app's 731 KB). It does what the pattern above does by hand:

- the query key is the dependency list, and an answer for an old key never shows up under a new one (no `live`);
- the same key asked twice is one request (replaces `getManifest`'s and `getCore`'s memos);
- `refetchInterval` and refetch on focus replace the timers and visibility checks;
- `placeholderData` keeps the last answer while the next one loads, or shows what is in memory now (the tiles);
- `enabled: !pack` keeps pack mode off the network in one place;
- `signal` cancels the wind model's request when its inputs change.

Each table row becomes a small hook in the file that already owns the data (`useManifest()` in
`data/conditions.ts`, `useStations()` in `stations.ts`, …), so `App.tsx` reads `const manifest = useManifest()`
instead of an effect. The tiles keep their memory layer, and Query sits on top of it, per view:

```ts
useQuery({
  queryKey: ['weather', manifest?.generatedAt, tileModel, viewKey, groups],
  queryFn: async () => {
    await loadView(manifest, tileModel, view, groups);
    return weatherInView(manifest, tileModel, view, groups);
  },
  placeholderData: (last) => weatherInView(manifest, tileModel, view, groups) ?? last, // what is in memory now
  enabled: !!manifest && !!view && !pack,
});
```

## Decisions (confirmed 2026-12-19)

- **A. Scope: every row of the table**, also terrain, sky and the route profile, which come from a worker, not the
  network: the same pattern, and one way to load things is easier to follow than two. Not the map's own tile loading
  (MapLibre and `map/terrainTiles.ts`), which runs per map tile outside React.
- **B. Storage stays ours.** Query only holds answers in memory. No `persistQueryClient`: the Cache API already keeps
  tiles, core files and the last manifest for offline use, and map packs stay in OPFS.
- **C. `networkMode: 'always'`.** By default Query pauses when the browser says it is offline, but our fetchers answer
  from the Cache API then, so they must still run. Also safer in the native app, where `navigator.onLine` is not
  always right.
- **D. Quiet defaults, set once:** no retries (`retry: false`; a missing tile is asked again after a minute, as now),
  no `structuralSharing` (answers hold large grids and typed arrays: comparing them deeply costs more than it saves;
  keys say when something changed), refetch on focus off except where the app does it today (manifest, stations).
  Decoded grids leave memory soon (`gcTime` 30 s for the per-view queries): the tile layer keeps the tiles.
- **E. Waits before asking** (wind model 250 ms, sky 150 ms, route profile 120 ms) become a small `useSettled(value,
  ms)` hook that feeds the key, since Query has no debounce of its own.
- **F. No Query DevTools** (another dependency; the queries are few).
- **G. Validating upstream responses** in the adapters is not part of this plan: Zod, later, in its own plan.

## Steps (after the decisions)

1. `QueryClientProvider` in `main.tsx` with the defaults of D; manifest and core files as queries
   (`startConditions` becomes `queryClient.prefetchQuery`). Measure the bundle before and after.
2. Weather, daily and wind-aloft tiles in view, with the memory layer under them. Check that the map doesn't flicker
   on pan and zoom, and that the country's coarse tiles still draw first.
3. Cells for the point and the route (and `cellsAt`'s hooks inside a function go).
4. Stations (list, latest, an hour, a station's series) and the radar frames.
5. The wind model, terrain, sky and the route profile, with `useSettled`.
6. Docs: `apps/app/README.md` (how data loads), `docs/ARCHITECTURE.md` if it describes the effects. No release note:
   users won't notice (`no-release-note`).

Each step: typecheck, tests, the app build, and the browser (map, point card, route, stations, pack mode offline).

## Status

- 2026-12-19: plan written; decisions A–G confirmed.
- 2026-12-19: step 1 done. `data/query.ts` holds the client with the defaults of D; `manifestQuery` / `useManifest`
  and `useCore` in `data/conditions.ts` replace the two effects in `App.tsx` and the hand-made memos (`getManifest`,
  `getCore`); `startConditions` fills the client early. One manifest request at start (was: one, through a memo); an
  unchanged manifest keeps its object; with the network failing the manifest still comes from the Cache API. Bundle:
  2 457.6 → 2 491.0 KB (730.7 → 740.1 KB gzipped, +1.3 %).
- 2026-12-19: step 2 done. `useWeatherInView`, `useDailyInView` and `useAloftInView` in `data/conditions.ts`, on one
  shared `useInView`: the view's tiles drawn from memory at once (`placeholderData`, worked out once per view), then
  again when loaded; a result with the same key keeps its object. Three effects leave `App.tsx`. Checked in the
  browser: tiles load on pan and zoom, a jump into unloaded tiles draws coarse weather at once (no worse than before), layer switches load the right groups and daily products.
- 2026-12-19: step 3 done. `useCells` in `data/conditions.ts` (one query per box, asked again when the manifest
  changes, the last answer for the same box kept meanwhile) and a plain `withCells` in `App.tsx` replace `cellsAt`,
  which called hooks inside a function. Checked in the browser: the point card reads all four models' cells for each
  tap, and a route's cells follow its box as points are added, with the timing shown.
- 2026-12-19: step 4 done. Stations (`data/stations.ts`: the list, the latest values, each past hour, a station's
  series) and the radar frames (`data/radar.ts`) are queries. Past hours are kept for the session's last 72 hours (was:
  a hand-made map of promises). One change: the radar's 5-minute refresh now pauses while the app is in the
  background, as the stations' already did. Checked in the browser: 1 485 stations and their latest values, a station
  card's 14-day series, a past hour (its four hours merged, 489 stations), 13 radar frames.
- 2026-12-19: step 5 done. `useSettled` (`data/useSettled.ts`) waits for inputs to settle; `useWindModel`
  (`windModel.ts`: 250 ms, a request no longer wanted is cancelled, the last result stays while the next runs and
  after a failure), `useTerrain` (`PointCard.tsx`), `useSky` / `skyAt` (`sunHours.ts`: 150 ms; the query client
  replaces the hand-made map of 300 places), `useRouteProfile` (120 ms) and `useRouteSun` are queries. No `live` flag
  is left in the app. Checked in the browser, with the wind service running: a point's terrain and sun, a route's
  profile (189 points) and sun (24 places), the wind model (stepping the box size 7 → 4 km asked for 7 km, cancelled
  it, skipped 6 and 5 and solved 4).
- 2026-12-19: step 6 done: `apps/app/README.md`, "How it loads data". `docs/ARCHITECTURE.md` described none of the
  effects: unchanged. **Plan done.**
- Found on the way, not part of this plan: the station list still asks the network in pack mode (its fetcher asks
  the network first, then the Cache API), as it did before; the rule is that nothing in pack mode does.
