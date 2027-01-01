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
  id: string;
  name: string;
  icon: string;
  coverage: BBox[]; // where it has data; the picker hides providers that don't cover the view
  tiles: { url: string; tileSize: number; maxzoom: number; scheme?: 'xyz' | 'wmts' };
  attribution: string;
  packable: boolean; // allowed/possible to put in an offline pack
};
```

- **Now:** Kartverket topo (current), satellite. Satellite options checked today:
  - Esri World Imagery: works, high resolution, free for development, not for a published app.
  - Sentinel-2 cloudless (EOX): works, 10 m, open (CC BY-NC-SA). Good for the overview, blurry close up.
  - Norge i bilder (Kartverket orthophoto): the best for Norway; the open endpoints did not answer. Needs a
    Geonorge agreement or token later.
- **As examples of scaling out, not wired to UI yet:** swisstopo (Switzerland), Lantmäteriet's map (Sweden, the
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

### Terrain filter (done 2026-12-11, `docs/PLAN-terrain-filter.md`)

An editable version of the danger overlay: highlight the slopes that match a steepness range, aspects (a compass
rose to tap) and a height band. It opens with the forecast's problems filled in (their aspects and heights, slopes
from 30°), and the user changes it from there. Uses: turning the forecast into terrain, planning by one's own rules
("nothing over 30° facing north"), finding snow (shaded north slopes of 25–35° for powder; east and south-east in
spring mornings for corn). Saved in views (new view fields, with a default in `complete()`), so a "Powder hunting"
view carries its own filter. The overlay already computes slope, aspect and height per pixel
(`analysisProtocol.ts`), so this is mostly the control and the view fields: a day or two.

Behind the "i" helper: the terrain model is coarser than real slopes (a short steep roll or a narrow gully reads
gentler than it is), so the shading means "terrain to look at", never "safe outside it"; and it is not an
assessment of a slope (as `INSIGHT_NOTE`).

### Route library (later)

Planned in [PLAN-routes.md](PLAN-routes.md), which has the newer facts on each source.

Ready-made ski touring routes to pick from, shown on the map and opened as a route (with its profile, timing and
weather). Sources, each behind an adapter, licence and credit kept with each route:

One way for every source (asked 2026-12-11): each adapter turns its format (GeoPackage, GPX, OSM, an API) into one
route type in core (line, name, activity: ski tour or snowshoe, difficulty in the source's own scale next to its
words, source, licence, credit). The library stores, draws, filters and packs offline only that type, the same for
all sources, with one style per activity. Route lines that come as map pictures (swisstopo's overlays) are replaced
by the library's own lines once their source has an adapter.

- **Switzerland:** swisstopo's ski routes and snowshoe routes (`ch.swisstopo-karto.skitouren`,
  `ch.swisstopo-karto.schneeschuhrouten`, made with the Swiss Alpine Club SAC), as GeoPackages from the download
  service. Its catalogue lists the licence as "proprietary": read the terms first. Today they are only drawn as
  pictures over the swisstopo winter map (`over` in `basemaps.ts`).
- **Alps and some Norway:** Camptocamp.org (CC BY-SA; check its API terms first).
- **OpenStreetMap:** ski touring routes (`piste:type=skitour`), patchy in Norway (ODbL).
- **Norway:** DNT's routes on UT.no (licence differs per route: ask DNT); Kartverket's trail database (marked
  trails and ski tracks, CC BY). **Sweden:** Lantmäteriet's marked mountain trails.
- **Strava:** after the user connects Strava to their account (accounts and Strava's limits: `docs/PLAN-accounts.md`): their own activities and routes, the
  routes they saved from others, and a shared route link opened as a route (`/routes/{id}/export_gpx`). Shown only
  to that user: Strava's API agreement doesn't allow showing one user's data to others, so no public library from
  Strava (check the current agreement first; tightened in 2024). Without sign-in, a shared route's GPX comes in
  through the GPX import.

### Accounts and device sync (built, not deployed yet; `docs/PLAN-accounts.md`)

A small account in Whitelark: the user's routes, saved views, hearts and settings follow them between devices
(phone and web). Later the same account holds linked services, such as the Strava connection above (its tokens stay on our
server, never in the app). Offline first as now: everything works without signing in, and changes sync when online.

### Descriptions and photos on routes (on your own routes; sharing photos is planned; `docs/PLAN-route-photos.md`)

A longer description, and photos placed along the way by where they were taken. No server keeps photos before there is a scanner
(`docs/PLAN-review.md`).

### Sharing routes (built, off; to be reviewed before others see them; `docs/PLAN-sharing.md`, `docs/PLAN-review.md`)

Share a route of your own for others to find on the map. The hearts it gets add up by your tag and bring badges.

### Usage counts (planned, `docs/PLAN-usage.md`)

Anonymous totals of what is used (weather models, maps, countries, search), counted in the Worker from the requests it
already answers. On to begin with, can be turned off, never linked to an account. Counting in the app itself may come later.

### Place search (later, online only)

A search box: type a mountain or place name, the map flies there and drops a point. Needs the network (no offline
index). One adapter per country: Kartverket's place names (`ws.geonorge.no/stedsnavn`, free, no key) in Norway,
geo.admin.ch's search (swissNAMES3D) in Switzerland, Lantmäteriet's place names or OpenStreetMap (Photon, within its
limits) elsewhere. About a day or two.

### Saved views

A view = provider + layers (with opacity) + colour scales + theme + camera. Stored locally, exportable as JSON.
Ships with a few: "Touring" (topo, slope, danger), "Wind loading" (satellite, wind history, arrows), "Snow" (snow
depth, new snow).

## Architecture changes

- **One time model.** Global `time` (an instant) and `window` (for history: 24 h / 3 d / 7 d / 14 d before `time`).
  The slider spans the 14 days of history through +7 days of forecast (hourly to 72 h, then 3-hourly), with now in the
  middle and older days narrower and in coarser steps (what we show, not what we keep). This replaces the "hourly / recent days"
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

## Wind aloft built ahead (later)

Wind aloft (the 3D wind view) is made when first asked for: about 30 s for the first area, then cached. On demand
dates from when the service ran against Open-Meteo's public API, whose call budget counts per 10 variables (wind aloft
is 15: east, north and height at 5 levels, about three times a normal tile). Against our own Open-Meteo there is no
budget, so build it ahead (asked 2026-12-11):

- Level 3 (9 km) only, level 4 fitted from it (the app shows wind aloft at those two levels only), in the same requests as
  the other groups. Guess: 30–60 s more per model; to measure.
- For the models the regions use for wind aloft: ECMWF, ICON, GFS. MET Nordic's upper levels are ECMWF's (Open-Meteo
  fills them from the 0.25° grid), so MET Nordic's wind aloft points at ECMWF's tiles instead of fetching the same data
  again.

## Hosting (later)

The conditions stack runs on one machine today (`infra/`). When it moves to the cloud:

- **Open-Meteo scales out behind a load balancer** (asked 2026-12-11), so the builds and the app's requests share
  it without caring whether a build is running. Scale on CPU: one instance uses up to about 10 cores (100 MET Nordic
  points a request, measured 2026-12-11), and a request is light enough that CPU tracks demand.
- **More instances only help on more machines.** A second instance on the same machine shares its cores and gave
  nothing (tested 2026-12-11).
- **Each instance has its own cache file.** Two instances sharing `cache.bin` crashed (tested 2026-12-11).
- **Each instance reads the data sets from local disk:** its own sync, or a shared read-only copy that one sync
  fills. A new instance starts cold: it reads the 90 m terrain model from AWS until its cache is warm, so it should
  pass a warm-up request before taking traffic.
- **The builder** can then send more requests at once (`SOURCE_REQUESTS`), up to what the instances answer.
- **Our own terrain tiles** (asked 2026-12-13; since 2026-12-21 Italy, Switzerland, France and Sweden have Mapterhorn's, over
  HTTP/2 from Cloudflare: `docs/PLAN-terrain.md`): the largest share of a cold start's downloads. Online, the elevation
  tiles come from AWS (`s3.amazonaws.com/elevation-tiles-prod`), which is HTTP/1.1 only (all four of S3's host names,
  tested 2026-12-13) and in Virginia: 0.5–1 s to the first byte from Norway, about 136 kB a tile, and a browser opens
  only 6 connections per server. The 3D terrain, relief shading, slope, danger and filter all wait on them; Kartverket
  and OpenTopoMap already answer over HTTP/2. Measured 2026-12-13 (a tilted view at zoom 14, a place not loaded
  before, a home connection): everything fine after about 6 s, with about 180 terrain tiles (each downloaded
  once). An earlier 21 s was mostly the machine itself, then badly overloaded. Worth it still for phones on a slow
  connection, and for a second region far from Virginia. A tile cache in our Docker Compose was tried and
  removed (`docs/PLAN-tile-cache.md`, `docs/PLAN-local-stack.md`). The plan:
  - **Serve Terrarium tiles from our bucket, behind a CDN near Norway, over HTTP/2 or 3**, with long cache headers
    (the tiles never change). In Norway Kartverket's DTM 10 m, the same tiles the offline packs build
    (`pipeline/packs`), which is also better data than AWS's ~30 m there; elsewhere a mirror of AWS's tiles for the
    regions we build. Expected: one connection ~30 ms away, so a cold start is limited by bytes, about 2–4 s.
  - **Lossless WebP** instead of PNG: about half the bytes (the decoders already sniff the format).
  - **Only the zooms the data has?** Tried and reverted 2026-12-13: AWS's zoom 15 looked like its zoom 14 enlarged in
    three places (0.1–0.3 m apart), but that can't be known everywhere, so all zooms are kept.
  - **Until then, quick wins without a server:** spread the requests over S3's four host names (24 connections
    instead of 6), and `<link rel="preconnect">` to the tile servers at start (about 0.5 s each).
  - **Warm starts:** keep tiles between visits in the Cache API (as the weather tiles are), so a second start
    needs few downloads.
- **Weather tiles on the CDN too** (asked 2026-12-13): the conditions API's tiles go through the same CDN as the maps
  and terrain, so most requests never reach our API or bucket. They already suit it: a tile named by its run
  (`/tiles/<model>/<run>/…`) never changes and is sent as immutable, so the CDN can keep it until the run is pruned;
  the latest run (`/tile/…`) and the manifest are kept a minute. To work out: whether the app should always ask by
  run (from the manifest) so nearly every request is a hit, purging a pruned run's tiles, and whether `/cells` (cut
  per request) is worth caching. Locally, the nginx cache in `infra/tiles` could stand in for it, as for the maps.

## Documentation

- **Visual explainers in the README** (asked 2026-12-10): diagrams for how the pieces fit, starting with the
  conditions service: the tile lattice and its levels, the land mask along a coast and a border, and how `/cells`
  cuts a point's cells out of the finest tiles. Simple SVGs in `docs/img/`, drawn from real data where possible.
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
   themes: light, dark, night, paper, ink; which layer buttons sit on the rail). Code: `apps/app/src/map/wind.ts`,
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
    - Lantmäteriet topowebb (Sweden's topo map): **closes 2026-12-31** (checked 2026-12-21). Instead: **Topografi 10
      Nedladdning, vektor** (CC BY 4.0, free, 1:10,000, GeoPackage per county or for the whole country), drawn by us as
      vector tiles, as Italy's: done (`docs/PLAN-sweden-map.md`). Checked in its documentation 2026-12-21: contour lines every
      5 m over the whole country, spot heights, glaciers, bogs, marked mountain trails, place names. It is ordered with
      a (free) Geotorget account. The same map as pictures, Karta 1:10 000 Nedladdning, raster, is on an open FTP server
      without an account: 21,896 squares at 1 m a pixel, 92.5 GB, too much for us to host at full detail.
    - Trafikverket road weather stations (Sweden): free API key.
    - SLF IMIS snow and weather stations (Switzerland): turned out open (`measurement-api.slf.ch`), done.
    - Sweden's avalanche forecasts (Naturvårdsverket, lavinprognoser.se): **found 2026-12-21** in EAWS's daily files
      (`static.avalanche.report/eaws_bulletins/<day>/<day>-SE.json`), the source `docs/PLAN-france.md` plans for
      France. To check: the licence, as for the other countries there.
    - **To do next for Sweden** (asked 2026-12-21), in this order: the topo map from Lantmäteriet's downloads (above, done),
      the avalanche forecasts, then Trafikverket's stations.

12. **Austria** (asked 2026-12-11; plan and live checks in `docs/PLAN-austria.md`), as a region like Switzerland: an
    entry in the source registry, adapters per source, a box for the builder. The first candidates:
    - **Map:** basemap.at, Austria's open web map (topo, grey, imagery, relief; CC BY 4.0, web Mercator tiles), in
      the Topo, Grey and Satellite stacks like Kartverket and swisstopo. The Alpine Club maps (AV-Karten) are not open.
    - **Terrain for packs:** Austria's 10 m terrain model (data.gv.at, CC BY 4.0); several states publish 1 m.
    - **Avalanche forecasts:** the Euregio bulletin (avalanche.report: Tyrol, South Tyrol, Trentino) in CAAMLv6,
      the format SLF uses, and the other states' warning services, several through the same platform
      (lawinen-warnung.eu).
    - **Weather:** GeoSphere Austria (ex ZAMG) publishes AROME (2.5 km) and INCA as open data; through our
      Open-Meteo if it serves them, else ICON-D2 (2 km) and ICON-EU as now.
    - **Stations:** GeoSphere Austria's TAWES stations (open data API) and the states' avalanche warning stations.
    - **Observations and snow profiles:** LAWIS (lawis.at), Austria's observation platform. Its API refuses other
      sites (403, 2026-12-18): ask LAWIS for access.
    - BEV's 1:50 000 map: the printed ÖK 50 is sold, but the same map as data (KM50-R) is free, CC BY 4.0.

Phone layout comes after this: the small-screen basics are in (rail, minimised footer, compact legend), still to do
are touch gestures beyond the footer handle, bottom-sheet cards and safe areas.

## Later: our own conditions archive, and avalanche prediction models

Today nothing is stored: every daily build re-fetches the last 14 days from the providers (Open-Meteo stitches past model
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
- **Uses:** faster builds (fetch only what's new), longer history in the app (whole season), and training data.

**Prediction models** on top of it, in increasing ambition:

1. Reproduce the published regional danger level from weather and snowpack features (a sanity check, and a way to
   estimate danger between forecast days or outside forecast regions).
2. Predict avalanche activity per region and day from observations (labels are sparse and biased to popular areas:
   handle with care).
3. Slope-scale hazard: combine the regional prediction with terrain (slope, aspect, elevation, wind exposure) for a
   per-slope indication, clearly marked as experimental.
