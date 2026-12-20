# The app (`apps/app`)

React 19, MapLibre GL JS 6 and Vite; shipped to iOS with Capacitor. All MapLibre code is in `src/map/`, storage in
`src/data/`, the panels and controls in `src/ui/`. Paths below are under `src/` unless they say otherwise.

```bash
pnpm dev      # http://localhost:5199, from the repo root
```

The dev server proxies `/api` to the Worker (8787, `services/edge` in Docker Compose, or `WORKER_URL`), as on
whitelark.app: the conditions, our map tile sets, and the wind model, which the Worker passes on to the wind service
(`pnpm wind`, 5200). Where no wind service answers, the wind model's tab is hidden (`windServed` in `windModel.ts`).

## Where the data comes from

- **Weather tiles** built ahead by the conditions builder for each region ([services/conditions](../../services/conditions/README.md))
  and served by the Worker, read by `data/conditions.ts`, decoded in a worker. The point card and routes ask
  `/api/conditions/cells` for every model at the finest cells around them.
- **The area's bundle** from `pnpm ingest` ([services/ingest](../../services/ingest/README.md)): kept in the Cache API,
  it answers offline and in pack mode.
- **Map and terrain tiles** straight from each provider (`map/tileFetch.ts`), or from a provider's PMTiles archive by
  range (swisstopo's, for packs); our prebuilt tile sets from our own
  `/api/tilesets/<name>/{z}/{x}/{y}` (the Worker).
- **Offline packs** in OPFS (`data/packStore.ts`). In pack mode nothing goes to the network. A pack of any box is
  built on the device (`data/packBuild.ts`): each map tile made as the map shows it (core's `mapStack.ts`), through
  `map/tileFetch.ts`, re-encoded (WebP, or JPEG/PNG where the browser can't write WebP), in batches that resume after
  a stop. Its conditions (`data/packWeather.ts`): the files the app reads online, at the same paths, for the box only
  (one model, its wind aloft, the daily products, the avalanche parts; no stations, whose values would be stale), in the
  folder `<id>.conditions`; "Update weather" fetches the latest run. In pack mode every read of the conditions API answers
  from that folder (`setPackConditions` in `data/conditions.ts`): the map's weather and daily tiles, wind aloft, the
  avalanche parts, and the point card's cells, cut out of the pack's tiles as the service cuts them (core's
  `cellsFor`). The model picker offers the pack's model only, and no stations show.
  The offline panel (`OfflinePanel.tsx`) makes one: "New offline area" draws a box over the map in sight
  (`map/packBox.ts`: corner handles to change it, the middle one to move it; on a phone the panel folds away), and
  shows the size at each detail level against the limit (core's `planPack`), the forecast model, the maps' credits,
  and what part of the box will be blank. A stopped download is listed to continue. The maintainer's prebuilt packs
  are no longer offered; one already installed still opens.

## How it loads data

Everything the app asks for goes through [TanStack Query](https://tanstack.com/query) (`docs/PLAN-query.md`): one
client in `data/query.ts`, and a small hook per kind of data in the file that owns it, so a component reads
`useManifest(pack)` instead of an effect. The query key is what the answer depends on; an answer for an old key never
shows under a new one, and the same key asked twice is one request.

| Hook                                                                     | File                                                             | What it does besides loading                                                                          |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `useManifest`, `useCore`                                                 | `data/conditions.ts`                                             | manifest every 5 min while in front and on coming back; `startConditions` asks before the map is made |
| `useWeatherInView`, `useDailyInView`, `useAloftInView`                   | `data/conditions.ts`                                             | draws what is in memory at once, then again when the view's tiles are in                              |
| `useCells`                                                               | `data/conditions.ts`                                             | the point's and the route's cells; the last answer for the same box stays while a new run loads       |
| `useStations`, `useStationSeries`                                        | `stations.ts`, `StationCard.tsx` (queries in `data/stations.ts`) | the last hour's values stay while the next hour loads                                                 |
| `useRadarFrames`                                                         | `data/radar.ts`                                                  | every 5 min while in front                                                                            |
| `useWindModel`, `useTerrain`, `useSky`, `useRouteProfile`, `useRouteSun` | `windModel.ts`, `PointCard.tsx`, `sunHours.ts`, `route/`         | wait for their inputs to settle (`data/useSettled.ts`)                                                |

The client's defaults: queries run whatever the browser says about the network (`networkMode: 'always'`: our
fetchers answer from the Cache API when offline), no retries, no deep comparison of answers (they hold large grids;
a query that should keep an equal answer says how), and no refetch on focus unless a query asks. The storage stays
ours: tiles, core files and the last manifest in the Cache API, decoded tiles in `data/conditions.ts`' own memory,
packs in OPFS. Query only holds answers in memory. A new kind of data: a `queryOptions` next to its fetcher and a
`useX` hook, with `skipToken` while it has nothing to ask for.

## Screen

The map fills the screen; the middle stays free.

- **Two rails**, one component (`ui/Rail.tsx`, `docs/PLAN-rails.md`): columns of icons that always stay, float over
  the map, and never move.
  - **Left** (`ui/SidePanel.tsx`): the panel's tabs (weather and data, map layers, the wind model, the picked point,
    the route) and the layer buttons you pinned there. A tab opens the panel beside it.
  - **Right** (`App.tsx`, `map/MapButtons.tsx`): settings, 3D, location, the map's sources, compass. No zoom buttons.
- **Where the map opens** (`map/startCamera.ts`): where it was last time on this device; on a first visit, a guess
  from the time zone (`guessStartPlace` in core: no permission, no network), then the device's position if location
  is already allowed. It never asks for location at start.
- **Your location** (`map/userMarker.ts`, `map/heading.ts`): a dot in the theme's accent, the accuracy circle, and a
  cone towards where the phone faces, from its compass (on an iPhone asked for with the first tap on location), else
  the direction you move in. A second look, the wind direction arrow in the accent, is built in but not in settings
  yet (`locationMarker` in `prefs.ts`). MapLibre's GeolocateControl does the watching and following, its own dot turned
  off.
- **Footer** along the bottom (`ui/Footer.tsx`): the time track, the legend, and when big (F, or drag it up) the graphs
  for the picked point or route. On a phone it is a bottom sheet, and picks open in it as pages you swipe between
  (`ui/SheetPages.tsx`).
- **On a phone** (below 720 px): the side panel is a drawer from the left, down to just above the footer; each rail
  can be swiped away towards its edge; settings fill the screen; a first tap on the map closes what is open, the next
  one picks.

Shared parts: `ui/Rail.tsx`, `ui/Button.tsx` (`Button`, `ButtonGroup`, `Segmented`, `Chip`, `Tile`), `ui/Drawer.tsx`,
`ui/CardHead.tsx`, `ui/NearbyList.tsx`, `ui/GraphDrawer.tsx`, `ui/TimeChart.tsx`, `ui/ScaleBar.tsx` (every colour
bar). Each component has its CSS file next to it; `styles.css` is only the base. Plans: `docs/PLAN-rails.md`, `PLAN-sidebar.md`,
`PLAN-mobile.md`, `PLAN-phone-sheet.md`, `PLAN-sheet-pages.md`, `PLAN-consolidate.md`, `PLAN-css-split.md`.

**Time** is the main control. Past hours (hatched) show history and the snow model, future hours the chosen model.
Sums (new snow, rain) total over a window of 24 h to 7 days before or after the slider. While dragging, the thumb
follows the finger on its own and the map follows in a React transition, so a slow map never holds it back
(`ui/TimeSlider.tsx`). Move the finger up over the map while dragging and time slows to a half, a quarter or an eighth
of the finger's movement, for fine scrubbing.

## Layers

Registry: `ui/symbols.tsx`. Colour scales are absolute and live in `packages/core/src/scales.ts`.

- **Weather layers** move with time, one at a time, as six buttons with options (`WEATHER_GROUPS`):
  - **Wind:** speed, gusts, and wind aloft in 3D.
  - **Temperature:** air, freezing level.
  - **Precipitation:** per hour (snow in blues, rain in greens), rain or snow on the terrain, rain sum, radar.
  - **Snow:** new snow, snow depth, wet snow.
  - **Cloud:** cover, terrain in cloud.
  - **Sun:** sun or shade on the terrain, UV index.
- **Map features**, any number at once: slope, aspect, avalanche danger, the terrain filter, observations, forecast
  regions, weather stations.

How some of them work:

- **Freezing level and cloud** are drawn against the terrain: the height is compared with the elevation under every
  pixel, terrain above the freezing level (or inside the lowest cloud layer) is shaded, and a line marks where they
  meet. MET Nordic and ECMWF have no freezing level of their own; it comes from the pressure-level column
  (`packages/core/src/atmosphere.ts`).
- **Rain or snow on the terrain** puts the snow line 300 m below the freezing level, with a 300 m sleet band around it.
  It is our estimate, behind the `PhaseEstimator` interface (`packages/core/src/phase.ts`) so it can be swapped.
- **Sun exposure** is worked out on the device: the sun's position, whether each slope faces it, and cast shadows
  (a ray marched towards the sun over ~75 m terrain), dimmed by cloud. While it is on, time moves in 10-minute
  steps, so play sweeps the shadows through the day. Settings → Advanced has a lighter model without shadows.
- **Terrain filter** (E, `docs/PLAN-terrain-filter.md`): up to four rules of slope, aspect and height, each in its own
  colour. **From the forecast** fills it with the avalanche problems at the map centre.
- **Radar** is RainViewer's last 2 hours, online only (`packages/adapters/src/global/rainviewer.ts`).
- **UV index** is the day's highest from GFS (the daily product `uv-daily`, per 9 km cell), in WHO's bands
  (`docs/PLAN-uv.md`).

## Drawing on the graphics card

WebGL2 is required; there is no CPU fallback.

- **Terrain overlays** (slope, aspect, danger, the filter, freezing level and cloud, rain or snow, sun): one fragment
  shader draw per elevation tile, in a worker (`map/terrainGl.ts`, `map/terrainWorker.ts`), handed to MapLibre as an
  image and draped on the terrain. Each elevation tile is downloaded once and shared with the 3D terrain and relief.
  The CPU versions in `map/terrainTiles.ts` stay as the reference: `whitelarkTiles.compareTile(kind, url)` in the dev
  console draws a tile both ways and counts the pixels that differ.
- **Weather fields** (`map/weatherGl.ts`): bicubic between the grid's nodes, through the absolute scales, into a canvas
  MapLibre drapes on the terrain (`whitelarkWeather.compare()` checks it against the CPU).
- **Wind** (`map/windGl.ts`, `map/windGlyph.ts`): arrows, barbs or particles from one texture of the hour's wind.
  Arrows and barbs have a fixed size on screen; zoomed out, the ground ones thin out to stay at least 48 px apart
  (`windStride` in `windAloft.ts`).
  **Wind aloft** (`map/windAloftLayer.ts`, `windAloft.ts`) stands a profile of arrows on each column from 1000 to
  6000 m, with a band slider on the right edge to pick the heights (`ui/AltitudeBand.tsx`). The built tiles hold the
  next two days at 9 and 18 km, from ECMWF, ICON or GFS (MET Nordic and ICON-CH have no levels of their own).

## Point card, stations and routes

- **Point card** (tap the map): the terrain under the point (height, slope, aspect), a weather symbol and values for
  the hour, the day's sun (`ui/SunDay.tsx`), the avalanche forecast for that slope, and observations and stations
  nearby. Its graphs (`ui/chart.ts`, d3) cover the slider's whole span: the past day by day, the forecast hour by hour.
  Weather values are at the model's ground height, not the point's.
- **Weather stations** (`stations.ts`): each station shows what the weather layer shows, in the same colours. The
  station card has its latest values and what it measured hour by hour, carried on by the forecast at its spot
  (`ui/StationTimeline.tsx`). The networks are in [packages/adapters](../../packages/adapters/README.md#weather-stations).
- **Routes** (`route/`): draw one or import GPX. Time by the Munter method, starting at the slider's time. The
  profile shows, at the hour you get there: the freezing level, slope classes, where the slope matches that day's
  avalanche problem, temperature, wind and precipitation, and time in sun. GPX export with a timed track.
  Core: `packages/core/src/route.ts`.

## Avalanche insight

One switch in the view (`avalanche`), on by default November to May. It turns on the forecast in the side panel, the
danger, observations and regions map features, the danger for the picked slope and along a route, and observations on
the cards. Every avalanche feature checks it (`AVALANCHE_FEATURES` in `ui/symbols.tsx`).

- **Forecasts** from each region's service: Varsom in Norway, SLF in Switzerland, the states' services in Austria
  (with South Tyrol and Trentino). Texts stay in the service's words. A forecast's day is the middle of its validity
  (`forecastDay`): SLF's and Austria's run from 17:00 the day before.
- **Observation card**: danger signs, avalanches, the observer's assessment, weather, snow profile and tests, and
  photos, which open big inside the app (`ui/PhotoViewer.tsx`: the whole screen on a phone, a box on a computer).
  Free text is never translated.
- **What is picked is ringed** on the map (an observation or a station). Opened from a "nearby" list, the map moves
  there too, at the same zoom (`map/moveTo.ts`).
- **Snow profile** (`ui/SnowProfileGraph.tsx`, `ui/GrainSymbol.tsx`): layers as wide as they are hard, in the IACS
  grain colours and symbols, weak layers hatched, tests at their depth. Plain-language reading from NVE's field
  handbook (`packages/core/src/snowInsight.ts`), always next to the original notation, and never an assessment of the
  slope. Plan: `docs/PLAN-avalanche-insight.md`.

## Maps, views and settings

- **Base maps** (`packages/core/src/basemaps.ts`): **Topo** and **Topo grey** stack each country's own map
  (Kartverket, BEV in Austria, swisstopo, Plan IGN in France, IGMI in Italy, over OpenTopoMap), so there is no choice to make. BEV's map is a tile set we
  cut ourselves (`pipeline/packs/build_bev_map.py`) and host (`tileset` in `tileSources.ts`, `docs/PLAN-tilesets.md`):
  `map/tileFetch.ts` asks the app's own `/api/tilesets`, from zoom 8; under it lies basemap.at's web map (no contour
  lines), for the coarser zooms and wherever BEV has no tile or the API can't be reached. In the stack, each national map is drawn only in its own country (`area`;
  `map/tileMask.ts` clips the tiles across the border and never fetches those outside): swisstopo in Switzerland and
  Liechtenstein and 2 km past their border, BEV and basemap.at in Austria up to 1.5 km short of its border (past it
  their tiles are blank or white), Plan IGN in France (with Monaco) and 1 km past it, IGMI in Italy (with San Marino
  and the Vatican). Each country gets its own map; swisstopo, which draws its neighbours as fully as Switzerland, lies
  above the others, so it is favoured where they meet, and Plan IGN (which draws its neighbours faintly) above IGMI
  (white past Italy), so the slivers between two outlines are covered. Tests walk the Swiss borders and Mont Blanc's;
  along Austria's other borders (Italy's too) OpenTopoMap shows the last stretch. Plan IGN (IGN's open WMTS, no key)
  has faint contour lines of its own, so IGN's contour layer (`ign-contours`, `layerOnly`: an overlay, never offered on
  its own and never counted as filling a tile) lies over it from zoom 13. Not in offline packs yet: France is blank
  there until IGN's terms for tiles kept on a device are read (`docs/PLAN-france.md`). IGMI's map (CC BY 4.0, a faint
  IGM logo on each tile) sends no CORS header, so it comes through our Worker (`relay` in `tileSources.ts`,
  `/api/relay/igmi`, cached at the edge) and is packable. France is a country (`countryAt`: its name, e.g. in the
  offline panel); Italy is an outline only. Their Alps are in the `alps` build area (a shape of our own,
  `packages/core/src/drawn.ts`), so ICON-CH is built ahead there, as in Switzerland and Austria. Tiles a
  map above fills are never downloaded. **Satellite** does the same with imagery (basemap.at's 30 cm orthophoto in Austria, IGN's in France, over Esri). swisstopo's
  winter map with ski routes can be picked too.
- **Views** (`views.ts`): base map, layers, opacities, wind style, model, avalanche insight, theme and optionally the
  camera. Built-in ones double as activities (Touring, Trail running, Wind loading, Snow, New snow); your own are
  saved with "+" and can be exported as JSON. A new view field needs a default in `complete()`.
- **Settings** (the gear at the top of the right rail, or `,`; `ui/Settings.tsx`): themes (light, dark, paper, ink, and night: red on black), the legend
  with editable colour scales, which buttons stay on the rail, the sun model and map detail, hotkeys, release notes
  (`releaseNotes.ts`: one file per release in `release-notes/`, read at build time; the newest is the version shown, and a
  release not yet seen puts a dot on the gear. Notes for the next release go in `release-notes/next/`, see its README).
- **Search** (`ui/SearchBar.tsx`, `data/search.ts`, `docs/PLAN-search.md`): the magnifier at the top of the right
  rail, `/` or Ctrl/⌘ K. Place names in Norway (Kartverket) and Switzerland (swisstopo), asked live through the
  Worker's `/api/search/<region>/<text>`, one query per country, ranked in the app by `rankPlaces` in core (how well
  the name matches, the kind, the distance from the map's centre); and coordinates in decimal degrees or degrees and
  minutes (`parseCoordinate`). Picking one flies the map there (closer for a peak than for an area) and opens the
  point card, as a tap there would. The last eight picks show before typing (`whitelark.search.recent`). Offline and
  in pack mode only coordinates and recent picks; nothing is kept for offline. Off in Settings → Appearance (a device
  preference, `prefs.search`).
- **Hotkeys** (`ui/hotkeys.ts`, one list for the keys and the help): Space play · ←/→ an hour (Shift: a day) · N now ·
  1–6 a weather layer · W wind · S A D O R E map features · B base map · T 3D · L map layers · P side panel ·
  F footer · / or Ctrl/⌘ K search · ? legend · , settings · Esc close.
- **Disclaimer** (`ui/Disclaimer.tsx`): accepted once per device and per version of its text, before the map loads.
- Stored in localStorage under `whitelark.*`.

**Performance check** (`perf/`, `docs/PLAN-performance.md`): open with `?perf` or Settings → Advanced. Six fixed actions,
how long each blocked the app and how many frames it dropped, against a saved baseline.

## iOS (Capacitor)

```bash
pnpm dev                                # keep running: the app downloads data from it
pnpm --filter @whitelark/app ios        # build, sync to ios/, run in the simulator
```

The app shell is bundled into the iOS app, so it starts without network. Data comes from `VITE_DATA_BASE`
(`.env.native`, default `http://localhost:5199`). `pnpm --filter @whitelark/app exec cap open ios` opens Xcode.

**On a real iPhone** (free Apple ID, the install lasts 7 days):

1. Put the Mac's Wi-Fi address in `.env.native.local` (git ignores it): `VITE_DATA_BASE=http://<ip>:5199`
   (`ipconfig getifaddr en0`). Keep `pnpm dev` running, the phone and the
   Mac on the same Wi-Fi.
2. `pnpm --filter @whitelark/app build:native`, then `cap open ios`.
3. Connect the phone by cable, trust the Mac, turn on Developer Mode (Settings → Privacy & Security), restart it.
4. In Xcode: App target → Signing & Capabilities → Team: your Personal Team. If the bundle id is taken, change it.
5. Pick the phone and press Run. The first time, trust the developer on the phone (Settings → General → VPN & Device
   Management), and allow Whitelark on the local network.

Notes: MapLibre 6 only finds its worker on http(s) pages, so the app starts it from a `blob:` URL (`map/MapView.tsx`);
without that, terrain and pack mode silently do nothing on iOS. Location needs `NSLocationWhenInUseUsageDescription`
in `ios/App/App/Info.plist`: without it iOS refuses the position without asking. On a phone's browser, location
and the compass need https (whitelark.app, not the Mac's `http://<ip>:5199`). OPFS works in WKWebView, so packs need no native
plugin. `index.html` shows uncaught errors on screen, since a phone has no console.

## Known shortcuts

- The danger layer picks one forecast region per 8 × 8 pixel block, so slopes right at a region border can show the
  neighbour's forecast.
- Online terrain is ~30 m (Mapzen Terrarium); packs have Kartverket's 10 m or swissALTI3D. Slopes are smoother online.
- Changing a pack's detail level means delete and download again. Pack mode shows nothing outside the pack.
- In the browser the app shell still needs the dev server; the iOS app bundles it.
