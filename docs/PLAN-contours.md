# Plan: contour lines from our own terrain

Some official maps have no contour lines: basemap.at (Austria's base map, `docs/PLAN-austria.md`), and the satellite
maps. BEV's ÖK 50, which has them, is not open. So we draw contours ourselves, from the terrain tiles the app already
loads, for any map that lacks them.

## How

- **`maplibre-contour`** (onthegomap, BSD-3-Clause, no dependencies, 0.2.0 from 2026-11): turns terrain tiles into
  contour vector tiles in the browser, as a MapLibre protocol. We draw them as a line layer.
- **Nothing new to store.** Contours are worked out from the elevation tiles, which are already cached online (the
  `whitelark-dem://` protocol, `map/MapView.tsx`) and already in every offline pack (`dem-pack`). So contours work
  offline wherever a pack has terrain, and from the pack's finer terrain model (Kartverket 10 m, swissALTI3D) they
  come out finer than online (Terrarium, about 30 m). Its `LocalDemManager` takes our own tile fetcher, so it reads
  through `whitelark-dem` and the pack, not the network.
- **In the map registry, like relief shading.** A map entry in `packages/core/src/basemaps.ts` says whether it wants
  them, next to `hillshade`: `contours: true` for the satellite maps (and any map without contours). Maps
  with their own (Kartverket, swisstopo, OpenTopoMap) say nothing. The layer sits right over the map, under relief
  shading and everything else, so it reads as part of the map.
- **A control in the layer panel**, as relief shading has: on with a map that asks for contours, a strength slider,
  off for everyone else. Saved in the view (`views.ts`, a default in `complete()`).
- In a stack (Topo Auto), contours draw only over the parts whose map asks for them (basemap.at's box), so
  Kartverket and swisstopo don't get a second set.

## Decisions (to confirm)

1. Contours from the terrain in the browser, nothing stored; offline through the pack's terrain.
2. `contours` per map in the registry. Since KM50-R (with contours) is Austria's topo map, the first users are the
   satellite maps (Esri, Sentinel-2, basemap.at's orthophoto).
3. Interval by zoom: 100 m below zoom 12, 50 m at 12, 20 m from 13; every fifth line thicker (index lines).
4. No height labels to start: our map style has no fonts (`glyphs`), and fonts from the network would break pack
   mode. Labels later, with fonts in the app.
5. No longer needed for Austria's topo map: built after `docs/PLAN-austria.md`, on its own.

## Status

- 2026-12-18: plan written; `maplibre-contour`'s package checked (licence, no dependencies, takes its own tile
  fetcher). Waiting for the decisions.
