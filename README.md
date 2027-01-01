<h1 align="center"><img src="docs/logo/whitelark-logo.svg" alt="Whitelark" width="420"></h1>

Terrain, weather, avalanche forecast and field observations on one map, for planning a day in the mountains.
Web and iOS, offline-first. A working proof of concept, first tried in Jotunheimen – Hemsedal (Norway).
Home: [whitelark.app](https://whitelark.app).

![Air temperature on the 3D terrain at Årdal, looking up Utladalen into Jotunheimen: milder along the fjord and valleys, cold on the mountains](docs/img/temperature-terrain.jpg)

## Why Whitelark

**The data is already free.** Maps, terrain, weather models, avalanche forecasts and field observations are published
openly by national mapping agencies, weather services and avalanche warning services. Whitelark stands on their
shoulders: it only puts their data together on one map. Yet the apps that do this today are mostly closed and paid.
Building an app like this now costs little: this one was built with Claude, from a phone, in about a week. So there
should be a free and open one, and the community deserves it.

**One app for the whole year.** Planning a day in the mountains often takes four or five apps: one for the map and
routes, others for the weather, the avalanche forecast or the wind. But weather shapes the plan, so the map and the
weather belong in one view. The same app should work for ski touring in winter and hiking in summer, abroad as at
home, without a new app for each country.

**Configurable, because sports differ.** Each sport, and each person, needs to see different things, and no more than
that. At its core every one of them uses the same two things: a map and weather data. So rather than many apps over the
same data, Whitelark is one app that you set up for what you do. Views save that setup, and double as activities.
Sports we don't do ourselves should fit too.

**Open source, and free to use.** Anyone can use the app, guides and other professionals included, host it
themselves, host it for others, or add what their sport needs (see [Licence](#licence)). Hosting costs money, so there
will also be a hosted version at [whitelark.app](https://whitelark.app), which we hope sponsors and donations can pay
for. If they don't cover it, some features of the hosted version may one day cost money, only to pay for the servers.
The code stays open source.

### Licence

The code is open source under the [GNU Affero General Public License 3.0](LICENSE) (AGPL-3.0). In short:

- **Anyone may use it**, for any purpose, also at work: guides, schools, clubs and companies.
- **Anyone may change it and share it**, also for money.
- **Changes stay open.** Whoever shares a changed version, or runs one for others over the internet, must make its
  source code available under the same licence. Nobody can turn it into a closed app.
- **No warranty.** The app comes as it is.

The licence covers our code only. The maps, terrain and data come from their providers under their own licences and
credits (Settings → **Data sources**).

## What it shows

One time slider drives everything: drag it through the last 14 days and the coming week, and the map, the cards and the
graphs follow.

![Wind speed and direction on the 3D terrain at Gjende and Bessvatnet, Jotunheimen: stronger over the ridges, calmer along the lakes and valleys](docs/img/wind-terrain.jpg)

- **Weather on the terrain.** Wind, temperature, precipitation, snow, cloud and sun from the finest open model where
  you are (1 km in the Nordic countries and the Alps). Heights are drawn against the real terrain: where the
  freezing level and the cloud base cut the slopes, where rain turns to snow, which slopes are in sun or in shadow.
- **Wind** as arrows, barbs or drifting particles, in 3D up to 6000 m, and a local wind model that shows how the
  terrain bends the wind in a box of a few kilometres.
- **Terrain.** Slope, aspect, and your own filter of steepness, aspect and height.
- **Avalanche insight**, on by default November to May: the forecast for the slope you pick, matching slopes on the
  map, and observations with snow profiles explained in plain words.
- **Weather stations**: what was measured, next to what the models said.
- **Point card and routes**: the conditions where you tap, and along a route at the hour you get there.
- **Views** save a whole setup (map, layers, model, theme) and double as activities.
- **An account, if you want one**: your routes, views and settings on all your devices, and hearts on ready-made routes.
  What we keep about you: [PRIVACY.md](PRIVACY.md).
- **Offline**: download an area's map and terrain, and the latest conditions stay on the device.

![Sun and shade on the 3D terrain at Gjende, Jotunheimen, through a December day, 09:00 to 15:50: twilight blue, direct sun amber, cast shadows violet](docs/img/sun-day.gif)

How each feature works, and where its code is: [apps/app/README.md](apps/app/README.md).

## Countries and data sources

Supported today: **Norway**, **Sweden** and **Switzerland**; **Austria** is under way (`docs/PLAN-austria.md`). Elsewhere, the app shows a world map and global weather
models. Each source has a footprint, where it has data, and each kind of data one order for everywhere, finest first
(`packages/core/src/sources.ts`, `docs/PLAN-footprints.md`; maps in `basemaps.ts`): a place gets the first source
whose footprint covers it. Where a country's own source is missing, the global one fills in.

| Data                    | Norway                                                           | Sweden                                 | Switzerland                                                                           | Austria                                                                                    | Elsewhere                                                 |
| ----------------------- | ---------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| Topo map                | Kartverket (colour and grey)                                     | OpenTopoMap                            | swisstopo (vector and paper, grey, and a winter map with SAC ski and snowshoe routes) | BEV up close, drawn by us from BEV's data zoomed out (colour and grey), from our tile sets | France: drawn by us from IGN's data; else OpenTopoMap     |
| Satellite               | Esri, Sentinel-2 (EOX)                                           | same                                   | same                                                                                  | basemap.at orthophoto (30 cm), then the same                                               | IGN's orthophoto in France; Esri, Sentinel-2              |
| Terrain (3D, slope)     | Mapterhorn (Kartverket's laser scans); DTM 10 m in offline packs | Mapterhorn                             | Mapterhorn (swissALTI3D), and in offline packs swissALTI3D                            | Mapterhorn                                                                                 | Mapterhorn in France and Italy, else Mapzen terrain tiles |
| Weather forecast        | MET Nordic 1 km (MET Norway), then ECMWF, DWD ICON, NOAA GFS     | MET Nordic 1 km, then ECMWF, ICON, GFS | ICON-CH 1 km (MeteoSwiss), then ICON, ECMWF, GFS                                      | ICON-CH 1 km (MeteoSwiss), ICON east of 16.3° E, then ECMWF, GFS                           | ECMWF, ICON, GFS                                          |
| Weather history (daily) | MET Nordic                                                       | MET Nordic                             | –                                                                                     | –                                                                                          | –                                                         |
| Snow model              | seNorge (NVE, MET Norway)                                        | –                                      | –                                                                                     | SNOWGRID (GeoSphere Austria), to yesterday                                                 | –                                                         |
| Avalanche forecast      | Varsom (NVE)                                                     | – (no open feed yet)                   | SLF avalanche bulletin                                                                | The states' avalanche warning services, with South Tyrol and Trentino (Euregio)            | –                                                         |
| Field observations      | Regobs (NVE)                                                     | Regobs (few)                           | – (no open feed)                                                                      | – (no open feed)                                                                           | –                                                         |
| Weather stations        | Frost (MET Norway), NVE HydAPI, Statens vegvesen road weather    | SMHI                                   | SwissMetNet (MeteoSwiss), IMIS (SLF)                                                  | TAWES (GeoSphere Austria), LWD Tirol                                                       | –                                                         |
| Rain radar              | RainViewer                                                       | RainViewer                             | RainViewer                                                                            | RainViewer                                                                                 | RainViewer                                                |

**Notes:**

- **Weather models:** served through our own Open-Meteo server (`infra/open-meteo`).
- **Keys:** Frost, NVE HydAPI and Statens vegvesen need a free key or user. They are fetched by our servers only, never
  by the app.
- **Licences:**
  - Mostly CC BY 4.0 or NLOD (Norway's open licence); NOAA's is public domain.
  - OpenStreetMap-based maps are CC BY-SA.
  - SLF and RainViewer ask for credit.
  - IGN's maps and photos are under Etalab's open licence 2.0 (credit IGN).
  - Kartverket's maps may not go through a shared cache without their permission (asked, not yet given).
  - Each source's licence and credit is in Settings → **Data sources**.

A new country or source is a new adapter, not a new app: see
[Adding a data source](packages/adapters/README.md#adding-a-data-source).

## Run it

```bash
pnpm install
pnpm ingest   # Varsom, Regobs, 4 weather models, 14 days of history + seNorge snow → apps/app/public/data/<area>/ (~40 s)
pnpm dev      # http://localhost:5199
pnpm wind     # the local wind model service, http://localhost:5200 (optional; reached through the stack's Worker)
pnpm test     # unit tests (core, adapters): node:test via tsx
pnpm typecheck
```

The weather for whole countries comes from the conditions stack, which runs in Docker: see
[infra/README.md](infra/README.md). Without it, the app shows the map
but no weather or avalanche forecasts; `WORKER_URL` points the dev server at a stack running elsewhere. For the iOS app,
see [apps/app/README.md](apps/app/README.md#ios-capacitor).

### Offline packs

In the app, open **Offline areas**, tap **New offline area**, drag the box on the map, and download it: the device
builds the pack (map, terrain, forecast and avalanche data for the box). See
[apps/app/README.md](apps/app/README.md) and [docs/PLAN-packs.md](docs/PLAN-packs.md).

## Where things are

| Path                  | What                                                                                                                 | Read more                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `apps/app`            | The React app: all MapLibre code in `src/map/`, storage in `src/data/`                                               | [README](apps/app/README.md)                       |
| `packages/core`       | Domain types, ports and pure logic: scales, tiles, terrain, sun, routes, snow profiles                               | [README](packages/core/README.md)                  |
| `packages/adapters`   | One file per upstream API, translating it into core types                                                            | [README](packages/adapters/README.md)              |
| `packages/windmodel`  | The local wind model's solver, pure TypeScript                                                                       | [README](packages/windmodel/README.md)             |
| `packages/log`        | The log the app, the Worker and the services share, and what may be in it                                            | [README](packages/log/README.md)                   |
| `services/conditions` | The builder: weather tiles, daily products, stations and the avalanche data's core files, made ahead into the bucket | [README](services/conditions/README.md)            |
| `services/ingest`     | Writes one area's conditions bundle, for offline and for running without the stack                                   | [README](services/ingest/README.md)                |
| `services/wind`       | HTTP service that runs the wind model for a box                                                                      | [README](packages/windmodel/README.md#the-service) |
| `services/edge`       | The Worker: the hosted app, and the whole `/api`, from the bucket (also run locally)                                 | [README](services/edge/README.md)                  |
| `infra`               | Docker Compose for the whole conditions stack                                                                        | [README](infra/README.md)                          |
| `pipeline/packs`      | Python (uv): builds the map tile sets we host                                                                        | [README](pipeline/packs/README.md)                 |

Docs: [architecture](docs/ARCHITECTURE.md) · [roadmap and UI principles](docs/ROADMAP.md) ·
[notes for coding agents](AGENTS.md) · [contributing](CONTRIBUTING.md) · [security](SECURITY.md).

Called Snowy until December 2026 ([the rename](docs/PLAN-rename.md)). The icon is a shore lark in flight
(`apps/app/icon.svg`); the logo with the name is `docs/logo/whitelark-logo.svg`.
