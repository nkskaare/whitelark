# Snowy

Local POC: terrain, weather, avalanche forecast and observations on one map. Area: Jotunheimen – Hemsedal.
Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

```bash
pnpm install
pnpm ingest   # Varsom, regObs, 4 weather models, 14 days of history + seNorge snow → apps/app/public/data/<area>/ (~40 s)
pnpm dev      # http://localhost:5199
```

### Offline packs

```bash
cd pipeline/packs
uv run build_pack.py hemsedal "Hemsedal" 8.30 60.80 8.75 60.98   # ≈ 3 min first time, 22 MB
```

This writes `apps/app/public/packs/` (topo + elevation as WebP PMTiles, plus a manifest). In the app, open
**Offline areas**, pick a detail level, then **Download → Use offline map**. For Hemsedal (25 × 20 km):

| Detail | Map down to | Terrain | Size |
|---|---|---|---|
| Overview | ~1:70 000 (z13) | ~20 m (z12) | 5 MB |
| Standard | ~1:35 000 (z14) | 10 m (z13) | 13 MB |
| Detailed | ~1:17 000 (z15) | 10 m (z13) | 22 MB |

There is one file per layer on the server. Tiles are stored zoom by zoom, so a lower detail level is just the first
part of the file: the app downloads it with an HTTP range request (the manifest's `zoomBytes`). Zipping the packs
gains nothing (0.1%): WebP is already compressed. In pack mode, the map, 3D terrain, slope and danger layers come from
local storage (OPFS) and make no network requests. Elevation comes from Kartverket's DTM 10 m (z12–14), with the global set at z8–11.

### Conditions bundle

Small, refreshed often, kept offline in the browser: avalanche forecasts, observations, a 7-day forecast from up to four
models (hourly for 72 h, then 3-hourly; amounts are summed over each step), and daily values for the last 14 days plus
the next 2 (MET Nordic: new snow, rain, strongest wind and its direction, temperature; NVE seNorge snow model: snow
depth, new snow, wet snow).

It is written in parts: `data/<area>/index.json` lists them with their sizes, and each part is a gzipped JSON file
(core: forecasts, regions, observations ~12 KB; MET Nordic ~120 KB; ECMWF ~60 KB; daily ~26 + 8 KB). Under
"Conditions data kept offline" the user picks which parts to download and keep; the core and at least one weather
model always stay. The choice is stored as the skipped ids, so new parts default to on.

The time slider at the bottom covers the 14 days of history and the forecast: past (hatched) shows history and
the snow model, future shows the selected forecast model. Amount layers (new snow, rain) total over a window (Σ 24 h to
14 d) ending at the slider's time. Colour scales are absolute and live in `packages/core/src/scales.ts`.

### Base maps, layers and views

Base maps are a provider list in `packages/core/src/basemaps.ts` (`BasemapProvider`: tiles, coverage, attribution,
whether to draw our relief shading, packable). The picker shows the ones covering the area: Kartverket topo, Kartverket
grey (weather colours stand out), Esri satellite (sharp; development use only), Sentinel-2 cloudless (10 m, open).
swisstopo and Lantmäteriet (needs a key) are in the list as examples of other countries and stay hidden in Norway.

The Map section sets each layer on/off and its opacity. A **view** is base map + layers + opacities + weather field +
window + model + theme, optionally with the camera. Built-in: Touring, Wind loading, Snow, New snow. Your own views are
saved with "+", updated or deleted when selected, and exported/imported as JSON. The current look is restored on start.
All in localStorage (`snowy.views`, `snowy.current`).

### Map controls and legend

Top right: zoom, compass/tilt, **3D** (terrain on/off; off also flattens the view), location. The legend (bottom right)
holds the scale ruler and the map scale (1:N at the centre of the view). Minimised it shows just that and the active
layer's colours on one line; expanded it shows every layer on screen plus base map, zoom, tilt and bearing.

### Freezing level on the terrain

The freezing level is drawn against the terrain, not as colours: the freezing-level height is compared with the
elevation under every pixel (from the same elevation tiles as slope and danger, so it works from offline packs too). Terrain above
it (below 0 °C) is shaded, and a black line with a white halo marks where the terrain crosses it. Core only knows a
height per grid cell. How it is drawn is the map adapter's choice (`apps/app/src/map/fieldRenderers.ts`: `colour` for
most fields, `terrain-threshold` for heights); the pixel work is the `snowy-field://` protocol in `analysisProtocol.ts`.
Open-Meteo gives the freezing level for ICON and GFS only. For MET Nordic and ECMWF the Open-Meteo adapter derives it
from the temperature profile (2 m plus 1000–500 hPa levels at their heights). When the whole column is below 0 °C it
extrapolates below ground with the standard lapse rate, but never below sea level.

### Point card

Tap the map: a card with the terrain under the point (elevation, slope at ~10 m, aspect, from the same elevation tiles
as the overlays, so it works from offline packs), the avalanche forecast for that exact slope (which problems match its
aspect and elevation, and whether it is steep enough to matter), and the conditions at the slider's time (same time
logic as the map: forecast ahead, daily history behind). Below, two graphs: the forecast ahead (temperature with the other
models in grey, snow and rain per hour, wind in the absolute wind colours with gusts, freezing level against the point's
elevation) and the last two weeks day by day (new snow and rain, snow depth, strongest wind and where it blew,
temperature range). Tap or drag on a graph to move the time slider. Charts are plain SVG (`apps/app/src/ui/chart.ts`).
Weather values are at the model's ground height, not the point's: no elevation correction yet.

### Routes

"Routes" in the side panel: **+** starts a route (tap the map to add points; drag to move; double-click or right-click
to remove), or import a GPX file (recorded tracks are simplified to a few hundred points). The route card shows
distance, climb, descent and time by the **Munter method** (effort units per hour: 1 km, or 100 m up / 200 m down;
default 4 up, 10 down, editable per route). The start time is the time slider's time: drag the slider to replan the day.
The line on the map is coloured by the slope under it.

The profile shows, on one distance axis: arrival hours, elevation with the freezing level *at the time you get there*
(blue = below 0 °C), slope classes, where the slope matches that day's avalanche problem for its region (in the danger
colour), and temperature, wind (with direction) and precipitation at arrival. Touch it for the numbers; a dot follows on
the map. Legs list distance, climb, descent, time and arrival. GPX export has the route points plus a timed track with
elevations. Core: `packages/core/src/route.ts` (densify, Munter, stats, simplify, GPX) and `sampleAt` (place + time).
Routes are stored in localStorage (`snowy.routes`).

### iOS (Capacitor)

```bash
pnpm dev                              # keep running: the app downloads data and packs from it
pnpm --filter @snowy/app ios          # build the web app, sync to ios/, run in the simulator
```

The app shell is bundled into the iOS app, so it starts without network. Data and packs come from
`VITE_DATA_BASE` (`apps/app/.env.native`, default `http://localhost:5199`, which the simulator reaches directly; use
the Mac's LAN IP for a real phone). `pnpm --filter @snowy/app exec cap open ios` opens the project in Xcode.

Checked on the iOS 27.2 simulator: map, 3D terrain, weather, danger overlay; pack download and pack mode (OPFS works in
WKWebView, so no native file plugin is needed); cold start with the dev server stopped (bundle from the saved copy,
map from the pack). Notes:
- MapLibre 6 only finds its web worker on http(s) pages. The app embeds the worker source and starts it from a
  `blob:` URL (`src/map/MapView.tsx`); without that, terrain, GeoJSON layers and pack mode silently do nothing on iOS.
- `index.html` has a small error reporter that shows uncaught errors on screen, since a phone has no console.
- The layout is still the desktop one: the side panel covers the lower half of a phone screen.

## Layout

| Path | What |
|---|---|
| `packages/core` | Domain types, **ports** (`AvalancheForecastSource`, `ObservationSource`, `WeatherModelSource`, `DailyConditionsSource`), pure terrain/danger/grid logic |
| `packages/adapters` | One adapter per upstream API: `varsom`, `regobs`, `openmeteo` (MET Nordic, ECMWF, ICON, GFS; daily history), `senorge` |
| `services/ingest` | Wires adapters together and writes an `AreaBundle` |
| `pipeline/packs` | Python (uv): builds offline area packs |
| `apps/app` | React UI. All MapLibre code is in `src/map/`. Local storage ports: `src/data/bundleStore.ts`, `src/data/packStore.ts` |

## Adding a data source

1. Implement the port in `packages/adapters/src/<name>.ts`, returning core types.
2. Register it in `services/ingest/src/main.ts`.

The app needs no change: a new weather model shows up in the model picker and the comparison table.

## Known POC shortcuts

- Danger overlay picks one forecast region per map tile (by tile centre), so tiles crossing region borders show seams.
- Online mode uses ~30 m global elevation (AWS Terrarium); pack mode uses Kartverket 10 m. Slope and danger are computed on
  the CPU per tile. Horn's kernel is clamped at tile edges, so faint seams can appear.
- Changing a pack's detail level means delete and download again.
- Daily values are sampled on the ~9 km weather grid, not seNorge's own 1 km grid (its API serves one point per
  request). Snow depth varies a lot more than that with elevation. seNorge days run 06:00 to 06:00; Open-Meteo days
  are calendar days. seNorge's wind-drift index is listed by the API but returns no data.
- The browser stores the parts unzipped in its cache (~5x the listed sizes), because the dev server marks them as
  gzip-encoded. The sizes shown are download sizes.
- MET Nordic (`metno_seamless`) is MEPS for ~2.5 days, then ECMWF underneath. Open-Meteo sometimes answers 503
  (overloaded); that model is then missing until the next ingest.
- Pack mode shows nothing outside the pack's bounds.
- Weather grid ≈ 9 × 8 km, bilinear interpolation, no elevation correction.
- Offline: the browser keeps the last data bundle (Cache API) and packs (OPFS). In the browser the app shell still
  needs the dev server; the iOS app bundles it.
