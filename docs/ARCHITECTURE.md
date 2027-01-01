# Whitelark — architecture (v0 proposal)

Goal: one map that fuses terrain, weather, avalanche forecast and field observations for
ski touring in Norway, usable offline on a phone. First areas: **Jotunheimen** and **Hemsedal**.

## Decisions

### 1. Client: TypeScript + React + MapLibre GL JS, shipped with Capacitor

One codebase runs as a web app (PWA) and as iOS and Android apps (Capacitor wraps it in a native shell).

Why this and not React Native, MapLibre Native or Flutter:

- The key feature is the **danger overlay**: colouring the slopes that match today's avalanche problems
  (aspect × elevation × steepness). That requires a custom GPU shader over our own terrain tiles.
  MapLibre GL JS supports custom WebGL layers and has mature 3D terrain. The native SDKs don't
  support custom shader layers.
- The same map code works in the browser, which helps while developing and planning trips at a desk.
- Native features (GPS, background tracking, file system, download manager) come through Capacitor plugins.

Risks to watch:

- Rendering performance inside the phone's WebView. Test early on a mid-range Android phone.
- Background GPS tracking needs a native plugin, not the web geolocation API.
- Escape hatch: if the WebView fails, the data layer and tiles stay the same and only the map view is rewritten natively.

### 2. Offline-first: area packs + small conditions files

The app must work with no reception. Two kinds of data:

| Kind                               | Content                                                               | Format on device                                                                      | Updates                              |
| ---------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------ |
| **Area packs** (large, static)     | Base map, elevation data for 3D terrain (DEM), terrain-analysis tiles | **PMTiles** files on the phone's storage, read by MapLibre via the `pmtiles` protocol | Rarely (months)                      |
| **Conditions files** (small, live) | Avalanche forecast, regObs observations, weather tiles                | Files named by a manifest, in the Cache API; a pack holds its own copy                | The manifest every 5 min when online |

- Everything shown carries an "as of" time. Old data is shown, never hidden, but marked stale.
  Example: yesterday's forecast with a warning badge.
- Sync opportunistically: whenever there's signal, plus a "refresh before leaving" button.
- Area packs are downloaded explicitly, like "Download Jotunheimen (≈ N MB)", with resume support.

### 3. Terrain analysis is precomputed, colouring happens on the phone

The pipeline computes slope angle, aspect and elevation per pixel from Kartverket's elevation model
(10 m first, 1 m later where useful) and packs them into the RGB channels of image tiles.
The client shader then colours each pixel from the current forecast:

```
problem: wind slab, aspects N–E, above 800 m  →  red where slope ≥ 30°, aspect ∈ N,NE,E, elev ≥ 800
```

No server work per forecast: the same tiles serve every day and work offline.
The terrain tiles also give the slope-angle map and route statistics.

### 4. Backend: thin, mostly static

```
                 ┌──────────────────────────┐
 Varsom API ───▶ │ conditions builder (TS)  │ ──▶ conditions files ─────────┐
 regObs API ───▶ │  normalise → own schema  │                               ├──▶ object storage + CDN ──▶ app
 MET API    ───▶ └──────────────────────────┘                               │
                 ┌──────────────────────────┐                               │
 Kartverket DEM ▶│ terrain pipeline (Python │ ──▶ area packs (PMTiles) ─────┘
 Kartverket topo▶│  GDAL/rasterio, manual)  │
                 └──────────────────────────┘
```

- The worker proxies and caches all upstream APIs. Clients never call MET, NVE or regObs directly.
  This respects MET's terms (identifying User-Agent, caching) and lets the same files serve offline use.
- Hosting: Cloudflare R2 + a Worker with a cron trigger, or any S3-compatible storage + CDN. Cheap and stateless.
- Accounts are optional and a Worker of their own with their own database (D1): `docs/PLAN-accounts.md`. Nothing else has a
  database. Add Postgres/PostGIS if we get our own observations.

### 5. Ports and adapters for every data source

The domain (`packages/core`) defines **ports**: interfaces in our own vocabulary. Each upstream service gets an
**adapter** (`packages/adapters`) that translates its API into those types. Nothing outside an adapter knows
Varsom field names or Open-Meteo URLs.

| Port                      | Returns                                                                    | Adapters now                              | Adapters later                                |
| ------------------------- | -------------------------------------------------------------------------- | ----------------------------------------- | --------------------------------------------- |
| `AvalancheForecastSource` | `AvalancheForecast` (danger level, problems with aspects + elevation band) | Varsom                                    | EAWS / CAAML (Alps), avalanche.org (US)       |
| `ObservationSource`       | `Observation` (point, time, kind, summary)                                 | regObs                                    | own observations, Strava/route logs           |
| `WeatherModelSource`      | `WeatherGrid` (regular lat/lon grid × times × variables)                   | Open-Meteo (MET Nordic, ECMWF, ICON, GFS) | MET THREDDS (MEPS direct), seNorge snow grids |

**Weather models are data, not code paths.** One adapter can offer several models (Open-Meteo serves many). Every
model produces the same `WeatherGrid`, so the UI does model switching and comparisons, like Windy, without knowing
the source. Every result carries `source`, `model` and `fetchedAt`.

**The map is also behind a boundary.** Map-specific code lives in `apps/app/src/map/`. Terrain analysis
(slope, aspect, danger matching) and grid rendering are pure functions over arrays in `packages/core`, so they can move
to a GPU shader or a native map without changes.

### How Windy does it (reference)

Windy decodes weather data client-side: model output is packed into image tiles, and the browser
colours and animates it (gradients, wind particles) with WebGL. The server does no colouring per layer.
We copy that idea: ship numbers, render on the device. That's also what makes it work offline.

### 6. Repo layout (pnpm workspace)

```
apps/app            Vite + React + MapLibre GL JS + Capacitor (web, iOS, Android)
packages/core       domain types, ports, tile format, terrain + danger logic (pure)
packages/adapters   one file per upstream API, by provider's country: global/, norway/, sweden/ (+ common/)
packages/log        the log all programs share (pino), and what may be in a line
services/conditions the builder: Varsom + regObs + weather models → files in the bucket
pipeline/terrain    Python: DEM → terrain-RGB PMTiles + slope/aspect/elevation PMTiles; base map packs
```

## Data sources (checked 2026-12-07, all reachable)

| Source                                                                   | Use                                                            | Notes                                                                                                                                                             |
| ------------------------------------------------------------------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NVE Varsom API v6.3 (`api01.nve.no/hydrology/forecast/avalanche/v6.3.0`) | Daily danger level, avalanche problems, aspects/elevations     | Jotunheimen = region 3028. **Hemsedal municipality spans 3028, 3029 (Indre Sogn) and 3032 (Hallingdal)**: assign forecasts by region polygon, not by municipality |
| regObs API v5 (`api.regobs.no/v5`)                                       | Observations: avalanches, snow profiles, danger signs, photos  | Search endpoint, filter by area and time                                                                                                                          |
| MET Locationforecast 2.0                                                 | Point forecasts                                                | Requires identifying User-Agent and caching                                                                                                                       |
| MET MEPS grids (thredds.met.no)                                          | 2.5 km gridded wind, precipitation, temperature for map layers | Phase 2                                                                                                                                                           |
| seNorge / Xgeo                                                           | Snow depth, new snow, wind drift grids                         | Phase 2                                                                                                                                                           |
| Kartverket topo WMTS (`cache.kartverket.no`)                             | Base map                                                       | Raster; pre-render to PMTiles for packs                                                                                                                           |
| Kartverket DTM 10 m / 1 m (høydedata)                                    | 3D terrain + slope/aspect analysis                             |                                                                                                                                                                   |

Licences: Kartverket and MET use CC BY 4.0, NVE and regObs use NLOD. **To confirm before release**,
especially caching and redistributing Kartverket tiles in offline packs, and regObs photos, which may have their own rights.
Attribution is shown in the app.

## v0 scope (Jotunheimen + Hemsedal)

1. Web app: 3D terrain, Kartverket topo map, slope-angle shading.
2. Varsom forecast for the visible region, plus the danger overlay shader.
3. regObs observations (last 7 days) as pins.
4. Point weather (MET) at a tapped location, with a timeline.
5. Offline: download area pack + bundles, run in airplane mode.
6. Wrap with Capacitor and test on a real phone.
