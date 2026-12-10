# Roadmap: features and UI, before phone layout

What we want next, what it needs from the architecture, and the order to build it.

## UI principles

1. **Readable outdoors first.** High contrast: black, white, a few greys. Thin borders, no decoration. Colour only
   where it carries data (gradients, danger levels).
2. **Symbols over text.** Icons (react-icons to start, black/white) for layers, variables and actions. Text where
   a symbol would be ambiguous. A legend box in the bottom-right explains every symbol and gradient on screen.
3. **Absolute scales.** A colour means the same amount everywhere and always (10 m/s is always the same colour), so
   users build an intuition. No auto-ranging to the data.
4. **Time is the main control.** One time slider drives everything: weather layers, the avalanche forecast day,
   history (past days), and route timing.
5. **Graphs over tables.** Meteograms, elevation profiles, sparklines. Numbers on demand (tap / hover).
6. **Customisable.** Themes, colour scales, wind symbol, and saved map + layer combinations ("views").

## Features

### Map providers

A `BasemapProvider` port, like the data sources:

```ts
type BasemapProvider = {
  id: string; name: string; icon: string;
  coverage: BBox[];            // where it has data; the picker hides providers that don't cover the view
  tiles: { url: string; tileSize: number; maxzoom: number; scheme?: 'xyz' | 'wmts' };
  attribution: string;
  packable: boolean;           // allowed/possible to put in an offline pack
};
```

- **Now:** Kartverket topo (current), satellite. Satellite options checked today:
  - Esri World Imagery: works, high resolution, free for development, not for a published app.
  - Sentinel-2 cloudless (EOX): works, 10 m, open (CC BY-NC-SA). Good for the overview, blurry close up.
  - Norge i bilder (Kartverket orthophoto): the best for Norway; the open endpoints did not answer. Needs a
    Geonorge agreement or token later.
- **As examples of scaling out, not wired to UI yet:** swisstopo (Switzerland), Lantmäteriet topowebb (Sweden, the
  maps the Swedish Tourist Association uses). Each is one entry in a provider list.
- Offline packs take a provider id, so a pack can hold topo, satellite, or both.

### Points and routes

- **Tap a point:** a card with elevation, slope and aspect (from our DEM), the forecast danger for that slope, and the
  weather at the slider's time, plus a small meteogram (next 72 h) and the recent-days strip.
- **Route:** add points by tapping, or import GPX (export too). Shows:
  - distance per leg and total, ascent / descent;
  - elevation profile with slope angle coloured along it, avalanche terrain (≥ 30°) marked;
  - **timing:** a pace model gives an arrival time at every point from a start time. Default: the Munter method
    (standard in ski touring: distance and climb combined into "effort km" per hour), adjustable pace;
  - **weather along the route:** each point's weather at its arrival time (wind, temperature, precipitation,
    freezing level vs. elevation), as a graph aligned with the elevation profile.
- Core pieces (pure, in `packages/core`): `Route`, `routeStats`, `sampleProfile` (DEM along a line), `munterTimes`,
  `weatherAlong` (space + time interpolation of `WeatherGrid`), GPX parse/write. The DEM sampler reuses the tile decode
  from `analysisProtocol.ts`, so it also works from offline packs.

### Saved views

A view = provider + layers (with opacity) + colour scales + theme + camera. Stored locally, exportable as JSON.
Ships with a few: "Touring" (topo, slope, danger), "Wind loading" (satellite, wind history, arrows), "Snow" (snow
depth, new snow).

## Architecture changes

- **One time model.** Global `time` (an instant) and `window` (for history: 24 h / 3 d / 7 d / 14 d before `time`).
  The slider spans the 14 days of history through +7 days of forecast (hourly to 72 h, then 3-hourly). This replaces the "hourly / recent days"
  switch: past = history products, future = forecast models.
- **Theme and scales as data.** Colour scales move from `grid.ts` constants into a `Scale` type
  (`{ id, unit, stops: [value, colour][] }`) with defaults, editable and stored locally. The map layers, the legend
  and the charts all read the same scale object.
- **Symbols registry.** Semantic ids (`wind`, `snow`, `temperature`, `observation.avalanche`, …) map to icons; the
  legend and the layer list are generated from it.
- **Wind rendering** behind an interface: arrows (cleaned up), barbs, or animated particles/streamlines (Windy
  style, WebGL custom layer). User picks.
- **Charts:** small custom SVG components (d3-scale / d3-shape for maths), so they follow the theme exactly and stay
  light. No chart framework.

## Documentation

- **Visual explainers in the README** (asked 2026-12-10): diagrams for how the pieces fit, starting with the
  conditions service: the tile lattice and its levels, the land mask along a coast and a border, and how `/cells`
  cuts a point's cells out of the level-0 tiles. Simple SVGs in `docs/img/`, drawn from real data where possible.
- **Tile storage in detail** (asked 2026-12-10): paths in the store, the binary tile format and its encoding, gzip
  and cache headers, how runs are kept and pruned, sizes per level and region, what a CDN in front would serve.

## Order

1. ✅ **Foundations:** theme tokens and the high-contrast restyle (light + dark), global time model + time slider,
   scales as data, legend box, icons. Code: `packages/core/src/{scales,conditions}.ts`, `apps/app/src/ui/`.
   ✅ 7-day forecast; the conditions bundle in parts, with a per-part offline choice and sizes.
2. ✅ **Map providers** (port + satellite) and the layer panel, then saved views. Code: `packages/core/src/basemaps.ts`,
   `apps/app/src/{views.ts,ViewsPanel.tsx,ui/LayerPanel.tsx}`. Not yet: offline packs per provider (packs are
   Kartverket topo only), Norge i bilder orthophoto (needs a Geonorge agreement), a labels layer over imagery.
   ✅ Also: 3D as a map control, scale ruler in a minimisable legend, freezing level drawn against the terrain
   (field renderers in the map module; freezing level derived in the Open-Meteo adapter where the model lacks it).
3. ✅ **Point card** with elevation/slope/danger, weather at time, meteogram. Code: `apps/app/src/PointCard.tsx`,
   `apps/app/src/ui/{PointTimeline,chart}`. Not yet: temperature corrected to the point's elevation.
4. ✅ **Routes:** drawing, GPX, profile, distance, Munter timing, weather along route. Code: `packages/core/src/route.ts`,
   `apps/app/src/route/`. Not yet: inserting a point mid-route, snapping to trails, separate pace for flat/foot.
5. ✅ **Wind rendering options** (arrows, barbs, animated particles) and the customisation UI (colour scale editor,
   themes: light, dark, night, paper; which layer buttons sit on the rail). Code: `apps/app/src/map/wind.ts`,
   `apps/app/src/{scales,themes,rail}.ts`, `apps/app/src/ui/{Customise,ScaleEditor}.tsx`.
   ✅ Also: layout for small screens. Side panel folds to an icon rail; the footer holds the time slider, the legend
   (right corner) and a drawer with the point or route graphs at full width, the point's on the slider's own time
   axis; base maps, overlays and opacity in a menu from the map controls. Not yet: theme editor (themes are fixed
   sets), sharing scales between devices, particle colour by speed.

6. ✅ **Layer groups and new layers.** Weather layers (move with time; side panel) and map features (terrain and
   season; map-layers menu). New: aspect (map feature); cloud base and top against the terrain, weather radar
   (RainViewer, last 2 hours), sun exposure with cast shadows (weather layers). Legend integrated in the footer.
   Not yet: points of interest (huts, peaks, trailheads, e.g. from OpenStreetMap), radar in our own colours (MET Norway
   radar), radar nowcast, sun hours per day, cloud from the model's own levels for MET Nordic (it falls back to ECMWF).

7. ✅ **Footer, hotkeys, settings.** Time track on the footer's top edge; lean legend with details; desktop hotkeys;
   a settings dialog (appearance, full legend with editable colours, rail, hotkeys, release notes). Sun exposure made
   ~10× faster (no main-thread stalls). A light sun model (no cast shadows) for small devices.
   Not yet: rebinding hotkeys, per-theme custom accents.
8. ✅ **Sun shadows on the GPU.** WebGPU compute per tile with an elevation atlas; ~10× faster than the CPU and off
   the main thread; the sun animates in 10-minute steps while playing. Not yet: a WebGL2 fallback (WebGPU-less
   browsers use the CPU).
9. ✅ **Sun hours and a local wind model.** The timeline carries the sun at a place (colours); sun hours on the point
   and route cards. A mass-consistent wind model in a box turned to the wind, fed by the forecast's wind by height,
   solved in a service (`services/wind`, solver in `packages/windmodel`). Not yet: momentum (lee eddies, separation:
   would need a real Navier-Stokes solver), a vertical cross-section view, particles in the box, wind at heights
   other than ~25 m, feeding the model's wind into the point card or route timing, the service deployed somewhere
   the phone can reach (today: the dev machine), solving in a worker so requests don't queue.

10. **UV index** (`docs/PLAN-uv.md`): the model's UV index as an option under Sun. Not yet: corrected for height
    and for snow's reflection on the real terrain, clear-sky UV, CAMS and DSA's measured UV.

11. **New regions: Sweden and Switzerland** (`docs/PLAN-regions.md`). First a source registry (which source fills
    each port, in which order, per region, with "Auto: the best model here" and a manual choice), then the open
    sources: SMHI stations, MeteoSwiss ICON-CH1/CH2, the SLF bulletin, swisstopo, finer weather tiles where the model
    is finer. **Later, they need a key, an account or a mailing list:**
    - Lantmäteriet topowebb (Sweden's topo map): free key from an account at Lantmäteriet's API portal; served
      through our service so the key stays on the server.
    - Trafikverket road weather stations (Sweden): free API key.
    - SLF IMIS snow and weather stations (Switzerland), live API: join SLF's mailing list; older data is a download.
    - Sweden's avalanche forecasts (Naturvårdsverket, lavinprognoser.se): no open feed found; ask them for one.

Phone layout comes after this: the small-screen basics are in (rail, minimised footer, compact legend), still to do
are touch gestures beyond the footer handle, bottom-sheet cards and safe areas.

## Later: our own conditions archive, and avalanche prediction models

Today nothing is stored: every ingest re-fetches the last 14 days from the providers (Open-Meteo stitches past model
runs together, up to ~3 months back; seNorge goes back to 1957; Varsom forecasts and regObs observations have their own
archives). That's enough for the app, but not for learning anything from the data.

An archive of our own, filled by the same adapters on a schedule:

- **What to keep, per grid cell and day:** weather history (new snow, rain, wind speed and direction, temperature,
  freezing level), snowpack state (seNorge depth, new snow, wetness, and later SNOWPACK/Crocus-style layer
  simulations), terrain statistics per cell (share of slopes over 30° per aspect and elevation band), the published
  danger level and problems per region, and observations (avalanches, signs, profiles) as labelled events.
- **Backfill** from provider archives: Open-Meteo Historical Forecast API (archived model runs, 2021→) and ERA5
  reanalysis (1940→), seNorge (1957→), Varsom forecasts (~2012→), regObs (~2013→).
- **Storage:** columnar files (Parquet or Zarr, partitioned by area and month) queried with DuckDB to start; a
  time-series database only if it gets busy. Cheap, portable, and works for both the app's needs and model training.
- **Uses:** faster ingest (fetch only what's new), longer history in the app (whole season), and training data.

**Prediction models** on top of it, in increasing ambition:
1. Reproduce the published regional danger level from weather and snowpack features (a sanity check, and a way to
   estimate danger between forecast days or outside forecast regions).
2. Predict avalanche activity per region and day from observations (labels are sparse and biased to popular areas:
   handle with care).
3. Slope-scale hazard: combine the regional prediction with terrain (slope, aspect, elevation, wind exposure) for a
   per-slope indication, clearly marked as experimental.

