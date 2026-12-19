# Plan: new regions (Sweden, Switzerland) and a source registry

Whitelark is a POC for Norway. The ports and adapters keep the upstream formats out of the core, but **which** source
fills each port is decided in the code, once, for Norway:

- `services/ingest/src/main.ts` and `services/conditions/src/shared/context.ts` and `core.ts` create the adapters by hand
  (Varsom, Regobs, Frost, NVE, Vegvesen, Open-Meteo).
- The default model is `'met-nordic'` in `apps/app/src/views.ts`; the builder's models are `BUILD_MODELS`.
- Where weather is fetched is Varsom's region outlines (`services/conditions/src/products/mask.ts`); the core file is "all of
  Norway" (`NORWAY` in `packages/core/src/tiles.ts`); the tile lattice starts at 57.6° N, 4.2° E.
- Base maps already have coverage boxes (`packages/core/src/basemaps.ts`, with swisstopo and Lantmäteriet listed as
  examples), and the 3D terrain online is global (Mapzen/AWS terrarium). These two scale already.

So there is no registry today, and nothing says "in Switzerland, prefer this model". This plan adds one, then the
two countries.

## The idea: a source catalog and region profiles

Two lists of data in `packages/core` (no fetching, no upstream formats):

1. **The catalog: what each source is.** One entry per source: its id, which port it fills (weather model, daily
   history, snowpack, avalanche forecast, observations, stations, base map, terrain), where it has data (an outline
   or boxes), its detail (km), forecast length, what it lacks (for example no wind aloft), its licence and
   attribution, and whether it needs a key. The adapters implement the sources; the catalog describes them.
2. **The profiles: what each region prefers.** A region (to start: a country) has an outline and, for each port, an
   **ordered list** of source ids: the first one that covers the place and is available wins, the next ones are the
   fallback. Global sources (ECMWF, ICON, GFS, Mapzen terrain, Esri imagery) end every list.

Example (illustrative):

| Port                    | Norway                    | Sweden                                     | Switzerland                                                      | Everywhere else        |
| ----------------------- | ------------------------- | ------------------------------------------ | ---------------------------------------------------------------- | ---------------------- |
| Weather (surface)       | MET Nordic 2.5 km         | MET Nordic 2.5 km                          | MeteoSwiss ICON-CH1 (1 km, 33 h), then ICON-CH2 (2 km, 5 days)   | ECMWF, ICON, GFS       |
| Wind aloft              | MET Nordic                | MET Nordic                                 | ICON or ECMWF (ICON-CH has no pressure levels on Open-Meteo yet) | ECMWF                  |
| Daily history, snowpack | seNorge, MET Nordic daily | MET Nordic daily (SMHI snow maps to check) | model daily only (SLF snow maps not open)                        | model daily            |
| Avalanche forecast      | Varsom                    | Lavinprognoser (no open feed found)        | SLF (CAAML)                                                      | none                   |
| Observations            | Regobs                    | to check                                   | none open                                                        | none                   |
| Stations                | Frost, NVE, Vegvesen      | SMHI MetObs (open, no key), Trafikverket   | SLF IMIS, MeteoSwiss SwissMetNet                                 | none                   |
| Base map, topo          | Kartverket                | Lantmäteriet topowebb (key)                | swisstopo (no key)                                               | OpenTopoMap or similar |
| Terrain for packs       | Kartverket DTM 10 m       | Lantmäteriet elevation model               | swissALTI3D                                                      | Mapzen                 |

Per port, not per region: Switzerland shows why. Its best surface model has no wind aloft, so that port falls back to
another model while temperature and snow still come from ICON-CH.

**One function picks:** `pick(port, place, available)` returns the source to use there. The app asks it for the
place it shows (the map's centre, or the picked point); the conditions service asks it for what to build where; the
ingest for what to fetch. Settings can still pin a model (`views.ts` keeps `modelId`), with a new default **Auto: the
best model here**.

## Decisions (confirmed 2026-12-10)

1. **The registry is data in `packages/core`**: the catalog and the region profiles, plus `pick()`. Adapters stay one
   file per upstream; services and the app create adapters from the catalog instead of by hand.
2. **A region is a country to start**, with an outline from Natural Earth's countries (Admin 0, 1:10 m, public
   domain), simplified and kept as data in `packages/core` (the map does not know countries today; see "How a region
   is defined" below). Sub-regions (a valley with its own model) can come later as profiles inside a country.
3. **Priority is per port and per region**, an ordered list with fallback, global sources last.
4. **The model is "Auto" by default**: the region's first model. A manual choice is always there: a user can pin
   any model, and a saved view with a model keeps it (`complete()` gives old views their model, new views Auto).
5. **At a border, no blending in the first version.** The map shows one model at a time: the one for the map's centre.
   When it changes on panning, a short line says so ("Now MeteoSwiss ICON-CH1"). Point cards use the point's region.
   Borders are to be revisited later (a blended composite, or per-tile models).
6. **Avalanche forecasts from several services show side by side**: each region polygon from its own service, on the
   same EAWS danger scale (1–5), each card naming its source. The avalanche switch and its season stay one.
7. **One conditions service for all regions**: the builder builds each region's models over that region; the land
   mask comes from the region outlines instead of Varsom's; the core file splits per country (`core-no`, `core-se`,
   `core-ch`) and the app loads those in view.
8. **Finer weather tiles where the model is finer, driven by the catalog.** Today's finest cell is 0.08° (about
   9 km). That is our choice, not MET's: it was the POC's grid step, and each cell is one point fetched from
   Open-Meteo, so cells cost calls against the public API's free tier (`docs/PLAN-norway.md`). MET Nordic's own grid
   is 1 km, ICON-CH1's too. With our own Open-Meteo there are no call limits, only build time and storage. So: finer
   levels below level 0 (about 4.5, 2 and 1 km), and each model's detail in the catalog says how fine its tiles go;
   the app picks the level from that and the zoom.
9. **Keys stay on the server.** A source with a key (Lantmäteriet's topo map) goes through the conditions service as
   a tile proxy, so the key is never in the app.
10. **No scraping.** Where a service has no open feed (Sweden's avalanche forecasts as far as found), we ask the
    provider (Naturvårdsverket) for one and leave the port empty until then.
11. **Open sources first.** Sources with no key and no sign-up come first. Those that need a key, an account or a
    mailing list (Lantmäteriet's topo map, Trafikverket, SLF's IMIS live data, Sweden's avalanche feed) are noted
    on `docs/ROADMAP.md` and come after.
12. **Order: the registry first, with Norway only and no visible change; then Sweden; then Switzerland.** Sweden first
    because it reuses MET Nordic and the same latitudes; Switzerland brings a new model, a new avalanche service and
    steep terrain.

## How a region is defined

Today the map has no notion of a country. "Norway" appears three ways, none of them a border:

- a box (`NORWAY` in `packages/core/src/tiles.ts` and `basemaps.ts`), for the core file and the coverage of maps;
- Varsom's forecast region outlines (`services/conditions/src/products/mask.ts`), for where weather is fetched
  (since 2026-12-10 the country outlines, see below);
- the area of the POC (`packages/core/src/areas.ts`), a box.

The plan: a region's outline is a country polygon from **Natural Earth Admin 0** (1:10 m, public domain, the usual
open source for country borders), simplified to about 1 km and stored as GeoJSON in `packages/core`, a few tens of
KB for three countries. `regionAt(lat, lon)` is a point-in-polygon test (`pointInRing` exists). Avalanche services
keep their own region polygons; the country outline only decides which profile applies. Natural Earth follows
de facto borders; for mountains on a border (Sweden–Norway, the Swiss Alps) this is fine at 1 km.

## Steps

1. **Registry, Norway only.** Catalog and profiles in `packages/core` (`sources.ts`, `regions.ts`) with tests for
   `pick()`; services and ingest create adapters from it; the app's model picker gets Auto. Nothing changes on screen
   in Norway.
2. **Region-aware service.** Land mask from region outlines; per-region build lists; per-country core files; the tile
   proxy for keyed maps.
3. **Sweden, open sources.** MET Nordic over Swedish mountains; SMHI stations (open, no key); check whether Regobs
   carries Swedish observations; an open topo map (OpenTopoMap) until Lantmäteriet's key.
4. **Switzerland, open sources.** MeteoSwiss ICON-CH1/CH2 through Open-Meteo (`meteoswiss` models); SLF bulletin
   adapter (CAAML v6, `aws.slf.ch/api/bulletin/caaml`); swisstopo topo (no key); MeteoSwiss stations (open data);
   the finer tile levels; a pack with swissALTI3D.
5. **Later, keyed or by sign-up** (on the roadmap): the tile proxy for keyed maps, Lantmäteriet topo through it, Trafikverket road weather,
   Sweden's avalanche forecasts if Naturvårdsverket offers a feed. (SLF's IMIS stations turned out open: done in step 4.)
6. Each step: checked in the browser at a place in each region, README, release notes, this plan's status.

## Step 4 in detail: Switzerland (2026-12-10)

Sources, all checked live:

- **ICON-CH** through Open-Meteo (`meteoswiss_icon_seamless`: ICON-CH1, 1 km, to +33 h; then ICON-CH2, 2 km, to
  +5 days). All our ground variables; no pressure levels, so 3D wind aloft there comes from ICON and ECMWF. Our own
  Open-Meteo serves it already (it reads models it doesn't sync from Open-Meteo's bucket); a sync over the Alps is
  only for speed. Runs every 3 h (CH1) and 6 h (CH2), in the bucket's metadata as for the other models.
- **SLF avalanche bulletin**: `aws.slf.ch/api/bulletin/caaml/en/json`, CAAML v6, 133 micro-regions each with its
  own bulletin (danger level, problems with aspects and heights, texts). Updated at 17:00 and 08:00.
- **Region shapes**: EAWS micro-regions (`regions.avalanches.org`, CC0), 149 for Switzerland, every bulletin region
  has one.
- **SwissMetNet**: MeteoSwiss's 158 automatic stations (open data, CC BY, `data.geo.admin.ch`): a station list and
  per station an hourly file for the last day (temperature, wind, gusts, precipitation, humidity, snow depth).
  SLF's IMIS snow stations: later.
- **swisstopo** topo map: in the base map list already.

### Finer tiles (confirmed 2026-12-10: build as much and as fine as possible on the server)

1. **Three levels below today's finest**: −1, −2, −3, about 4.5, 2.2 and 1.1 km (in Switzerland 4.4 × 5.8,
   2.2 × 2.9, 1.1 × 1.4 km: the lattice's cells are 0.08° × 0.15° and halve each level). Same lattice, same 16 × 16
   tiles, same paths with a negative level.
2. **Each model's finest level from the catalog** (`resolutionKm`): the finest level whose cells are no smaller
   than the model's grid. ICON-CH and MET Nordic: −3; ICON (7 km): 0; ECMWF and GFS: 0.
3. **Built ahead at each model's finest level** over the regions that use it, every coarser level fitted from it.
   Measured over a 3° × 5° block of southern Norway (MET Nordic, 1 km): 340 tiles fetched in 84 s (all five groups
   in one call per tile), 51 MB per run; the fitting took 155 s, now about 11 times faster (with all 16 finer cells
   there the fit is a fixed weighted sum, worked out once; same values to 10⁻¹³). Cloud costs (storage, writes)
   to watch later. Outside the regions, tiles are still made when asked for.
4. **The app** picks the level from the zoom, down to the model's finest; the point card and routes (`/cells`) read
   the finest level there is.

### Step 4, the rest (proposal 2026-12-11, to confirm)

Left from step 4: the map in Switzerland, SLF's snow stations, an offline pack, and one bug. In order:

1. **The national topo map wherever it covers.** Today a view names one map (`kartverket-topo`), and outside Norway
   OpenTopoMap shows under it. Instead, a view's map is a kind (topo, grey, satellite). For each kind, every
   country's own map is drawn over its coverage: Kartverket in Norway, swisstopo in Switzerland
   (`pixelkarte-farbe`, and `pixelkarte-grau` for grey), and OpenTopoMap under them everywhere else. Views saved
   with a map's id still load (`complete()` turns the id into its kind). A user can still pin one map by name.
2. **The 3D wind aloft bug.** The check for wind aloft reads the bundle's model, not the model in use, so with
   ICON-CH picked it can offer wind aloft that ICON-CH doesn't have. Fix: ask the model in use (its catalog entry).
3. **SLF's IMIS stations.** About 180 automatic stations high in the Alps: snow depth, new snow, wind, gusts,
   temperature, every 30 minutes. Open, no key (`measurement-api.slf.ch`, CC BY 4.0), so this moves from step 5 into
   step 4. An adapter in `packages/adapters/src/switzerland/`, tested on saved responses and run over the live
   data, as with SwissMetNet; the stations show beside SwissMetNet's 155.
4. **An offline pack for Switzerland.** The pack builder picks its sources by country:
   - **Terrain:** swissALTI3D (2 m, open data, cloud-optimised GeoTIFF from swisstopo's STAC download API) for
     z12–14, the global set below. Much better slopes than the online terrain there.
   - **Map:** swisstopo's terms send offline use to their download service, not their map tile service. So the
     map comes from the national map raster (1:25 000 and 1:50 000) in the same STAC API, cut into our tiles.
   - **A test area:** Davos (about 20 × 20 km). The downloads are a few hundred MB, so I'll ask before they run.
5. **Attribution** on the map and in the settings: "© swisstopo", "SLF (CC BY 4.0)", "Source: MeteoSwiss".

Not in this step: the online terrain in Switzerland stays the global set, about 30 m. Our own terrain tiles from
swissALTI3D, served by the conditions service, would fit the hosting work. Also out: finer borders and how the map
reads across a border (open questions below).

Decisions (confirmed 2026-12-11): all four.

- A. The map is a kind, with each country's own map where it covers (1). Confirmed.
- B. IMIS now, in step 4 (3). Confirmed.
- C. The pack's map from swisstopo's download service, cut into tiles by our pack builder; the app downloads one
  pack from us, as in Norway (4). Confirmed. The weather is not part of this: the conditions bundle is downloaded and
  stored on its own (Cache API), whatever the map pack's source.
- D. Davos as the test pack, with downloads approved when they run (4). Confirmed.

## Open questions

- **Small outer islands.** Natural Earth's countries (1:10 m) leave out Røst, Værøy, Træna and Utsira (16–44 km from
  its coast, past the 10 km margin), so they get no weather tiles; Varsom's regions had them. Accepted for now
  (2026-12-10). Fix later with Natural Earth's minor islands (public domain, 315 KB) or the finer borders below.
- **Mixing border sources.** All borders come from one place: each region's `outline` in `sources.ts` and
  `regionAt`, which the app, the mask and the core files all ask. A finer source for one country (or one stretch,
  Switzerland–France) means a different outline for that region, or `regionAt` checking a finer outline near a
  border first. It is data behind one function, not yet a port; it becomes one if outlines ever come from a service.

- Sweden's avalanche forecasts: is there a feed (CAAML or JSON) behind lavinprognoser.se? To ask Naturvårdsverket.
- Licences for a published app: SLF's terms of use, MeteoSwiss ("Source: MeteoSwiss"), Lantmäteriet (CC0, but a key
  per user account), SMHI (CC BY 4.0).
- Open-Meteo's exact model ids for ICON-CH1/CH2, and whether they reach the Swiss border regions of France and Italy.
- **Consistency across borders (the next topic to discuss).** Where two regions prefer different models (MET
  Nordic in Norway, ICON-CH in Switzerland, something else next door), the map should still read as one view, not
  change abruptly at a line. Ideas to weigh: blending the models over a band along the border, one model per view
  with the others as comparison, tiles that carry their model so a view can mix them with a seam the user can see,
  and the same colour scales everywhere (already so). Data from one side showing a little over the border is fine;
  avalanche forecasts are the exception and stay inside their regions.
- **The app asks the server where a place is.** The app needs borders only to draw them; which region (and model,
  and forecast) a position belongs to can come from the service (as `/cells` already does for points), so the fine
  borders stay on the server.
- **Finer borders where they matter.** Today's outlines are simplified to about 1.5 km and ship in the app (33 KB
  gzipped for three countries). In the Alps (Switzerland–France, –Italy) a border runs along ridges between valleys
  that may belong to different services and models, so it needs to be much finer, perhaps 50–100 m. To decide: a
  finer source than Natural Earth there (swisstopo's boundaries, OSM), fine outlines only on the server with a
  coarse copy in the app (or fetched by the app for the area in view), and how a slope right on the border is
  treated.
- Should "a region" later include the rest of the Alps (Austria, France, Italy publish CAAML through EAWS)? The same
  registry would hold them.

## Status

- 2026-12-10: plan written, from a read of how sources are wired today and a first look at what Sweden and
  Switzerland publish (not yet tried against the live APIs). Waiting for the decisions to be confirmed.
- 2026-12-10: decisions confirmed: Auto with manual override always; borders kept simple, to revisit; finer tiles
  driven by each model's detail; open sources first, keyed ones on the roadmap. Next: step 1.
- 2026-12-10: step 1 built. `packages/core/src/sources.ts` (catalog, Norway's profile and the world's, `pick`,
  `ranked`, `sourcesFor`, tests in `test/sources.test.ts`); `packages/adapters/src/registry.ts` makes the adapters;
  the conditions service (models, daily products, stations, core file) and the ingest create their sources from it,
  with the same result as before. The app's model picker has Auto (default for new views), checked in the browser:
  MET Nordic in Norway, ECMWF over the Alps, back again; a hand-picked model stays. Regions are boxes for now; the
  Natural Earth outlines come with step 2. Base maps stay in their own list.
- 2026-12-10: step 2 built, except the country outlines and the tile proxy. The conditions service builds per
  region (`buildPlan` in `services/conditions/src/shared/config.ts`, `BUILD_REGIONS`): each region's models over its box,
  daily products over the regions that use them, stations over the regions with networks. The land mask comes from
  each region's outlines (`outlineFrom`: Varsom's for Norway; the box for a region without). A core file per region
  (`core/<region>/<time>/`, `manifest.cores`; `manifest.core` stays Norway's for older apps). The manifest gives
  every region's box (`builtAll`); the app loads every core file and uses the box of the region in view. Checked on
  the local stack: Norway's core file at the new path (23 regions, 69 forecasts, 283 observations), the map shows
  them and the wind as before. Still to do in step 2: the country outlines (Natural Earth, a download to agree on)
  and the tile proxy for keyed maps (wanted only with Lantmäteriet, so it moves to step 5).
- 2026-12-10: country outlines. Natural Earth's Admin 0 countries (1:10 m, public domain) read by a script, kept for
  Norway (with Svalbard and Jan Mayen), Sweden and Switzerland, simplified to about 1.5 km with every island:
  `packages/core/src/outlines.ts`, 95 KB (33 KB gzipped). `regionAt` uses them: inside an outline, or within
  `NEAR_KM` (10 km) of one, because the coast at 1:10 m misses Tromsø, Ålesund and Bodø; about 0.04 ms a call. Until
  Sweden is a region, Swedish places within 10 km of the border count as Norway. The world's list starts with MET
  Nordic where it covers (so Kebnekaise keeps MET Nordic on Auto), then ECMWF. The land mask uses a region's outline
  when its sources have none. Checked in the browser: Auto gives MET Nordic in Jotunheimen, Tromsø and at
  Kebnekaise, ECMWF in the Alps. Step 2 is done but for the tile proxy (moved to step 5).
- 2026-12-10: step 3, Sweden with open sources. Region `se` (outline, MET Nordic, MET Nordic daily, Regobs, SMHI
  stations; no avalanche forecasts). SMHI adapter (`packages/adapters/src/sweden/smhi.ts`, tested on saved responses and
  run over the live data: 614 stations, 180 hourly, 397 with daily snow depth; values in range; a round in about
  3 s): the latest hour of all stations each round, snow depth once a day per station, no past days. Regobs has
  few Swedish observations (2 in 30 days, about 24 in a year); each region's core file keeps its own (and those in no
  region); the app drops duplicates. OpenTopoMap under Kartverket where Kartverket's tiles are empty (outside
  Norway), at half colour, and as a map of its own (not packed). The danger overlay now finds the forecast region per
  8 × 8 pixels where a tile crosses a region's edge (it took the tile's centre before, so a Norwegian forecast was
  painted on Swedish slopes near the border). Checked on the local stack: the builder plans Sweden, Sweden's core
  file, 2 030 stations (Frost 1 416, SMHI 614); in the browser the base map and the danger shading at the border.
  Weather tiles over Sweden come with each model's next run (checked at 18 UTC: MET Nordic over both regions).
- 2026-12-10: one border source. The land mask asks `regionAt` (Natural Earth and 10 km around it) instead of
  Varsom's outlines, which are gone from the service and the adapter; daily products get the mask of the regions
  that use them (seNorge: Norway). Norway at level 0: 10 782 cells (Varsom's about 10 400, much of it sea around
  Svalbard); worked out once per process in about 13 s. Gap accepted: Røst, Værøy, Træna, Utsira.
- 2026-12-10: step 4 started, Switzerland with open sources. Region `ch` (outline, ICON-CH first, then ICON, ECMWF,
  GFS; aloft from ICON; SLF; SwissMetNet). ICON-CH in the Open-Meteo adapter (`meteoswiss_icon_seamless`, runs from
  ICON-CH1's metadata); the world profile picks it around the Alps (Chamonix). SLF adapter
  (`packages/adapters/src/switzerland/slf.ts`; run over today's 133 bulletins: levels 1–4, four problem types, six
  height bands, every problem with aspects). SwissMetNet adapter (`switzerland/meteoswiss.ts`; live: 155 stations,
  a round in about 2 s, values in range). Each station network now gets the box of the regions that use it. On the
  local stack: Switzerland's core file (133 regions and forecasts, 31 KB), 2 184 stations; in the browser the SLF
  regions with their levels, the danger shading on the slopes, and SLF's forecast on the point card.
  The model picker now lists the service's models (names from the catalog) and the tiles follow the model picked
  even when the area's bundle doesn't have it: Auto gives ICON-CH over Switzerland and Chamonix, MET Nordic in
  Jotunheimen and at Kebnekaise. ICON-CH's first run over Switzerland: 40 tiles fetched, 30 fitted, 130 s.
  Known: the 3D wind aloft check still reads the bundle's model, so with ICON-CH picked it may offer wind aloft
  that ICON-CH doesn't have (to fix with the finer tiles' app work).
  Not done in step 4: the finer tile levels (proposal above, to confirm), swisstopo as the map in Switzerland (the
  base map list still follows the POC area), an Open-Meteo sync over the Alps, SLF's IMIS stations, a pack.
- 2026-12-11: finer tiles, built ahead (decided 2026-12-10: build as much and as fine as possible on the server).
  Three levels below 0 (−1, −2, −3: about 4.4, 2.2 and 1.1 km); each model's finest from its grid
  (`finestLevel`): MET Nordic and ICON-CH at −3, the others at 0. The builder fetches a model's finest level over
  the regions that use it (all five groups of a tile in one call, tiles without land left out) and fits every
  coarser level from it; the app zooms down to the model's finest, `/cells` reads it. Making it fast enough:
  every model builds on its own; 16 requests to Open-Meteo at once, shared; a tile's requests in parallel; answers
  read on 4 threads; gzip off the main thread; the fitting as a fixed weighted sum (11× faster, same values).
  MET Nordic's pressure levels (freezing level, cloud) come from ECMWF's 0.25° grid: fetched once per grid point and
  spread to the 1 km points, not asked at each (the rules now in `core/atmosphere.ts`, with a fix: a frozen
  ground takes the level under it from the column, not 0 m). The Open-Meteo sync is split by data set into four
  containers, each with one box over every region (two syncs on one data set skipped each other's box: ECMWF and
  GFS were empty in Switzerland). Full build from an empty bucket, all models at once: ECMWF, GFS 1 min 47 s;
  ICON 2 min 40 s; ICON-CH 2 min 42 s; MET Nordic over Norway and Sweden at 1 km 14 min 44 s (8 min fetching,
  7 min fitting; was 22–24 min); 634 MB in the bucket. Now limited by our Open-Meteo (about 6 cores busy) and the
  fitting on the main thread.
- 2026-12-11: fitting on worker threads (`shared/fitPool.ts`, `FIT_WORKERS` 4): the finer tiles go to a thread packed
  and come back packed; the same result as fitting in the process. The tile memory keeps packed files (1 GB, about
  20 000) instead of 2 000 unpacked grids, so the fitting no longer re-reads children from the store. 32 requests to
  Open-Meteo at once (load test: 48–52 a second against 36 at 16). A second Open-Meteo on the same machine gave
  nothing (one already uses about 10 of 12 cores) and crashed when both shared a cache file. Full build: ECMWF 53 s,
  GFS 51 s (both were 1 min 47 s), ICON 2 min 11 s (was 2 min 40 s), ICON-CH 1 min 24 s (was 2 min 42 s). MET
  Nordic not measured cleanly: the Mac went to sleep during its fitting, on battery at 1 %; to time again on power.
- 2026-12-11: the rest of step 4, decisions A–D confirmed. (1) Topo and Topo grey are stacks of national maps
  (`under` in `basemaps.ts`): OpenTopoMap, swisstopo over Switzerland's box, Kartverket on top; old saved ids load as
  the stacks. Checked in the browser: Kartverket in Jotunheimen, swisstopo at Davos, OpenTopoMap past 10.6° E.
  (2) Wind aloft takes the region's aloft source when the model in use has none (ICON over Switzerland with ICON-CH),
  with a line saying so; checked at Davos. (3) IMIS adapter (`switzerland/imis.ts`, tests on saved responses, run over
  the live data: 207 stations, 206 reporting, values in range; one storm hour of 21.9 mm at Rienzenstock is real). The
  service had sent IMIS ids to Frost (its network list goes by id prefix): fixed; 205 stations with current values.
  (4) The pack builder reads swisstopo's national map from their download service's PMTiles by range requests and
  swissALTI3D at 4 m (z12–14); the app reads the pack's credits and relief setting from its manifest. The Davos pack
  waits for the downloads to be approved. (5) Settings → Data sources, from the catalogs, with Open-Meteo's credit.
  Found on the way: swisstopo publishes a winter edition of the 1:25 000 map (`landeskarte-farbe_winter_25`, ski
  touring and snowshoe routes); a candidate for the route library or a winter map.
- 2026-12-11: tile levels renumbered from 0 (1.1 km) to 5 (36 km), was −3 to 2; `BASE_LEVEL` (3, 9 km) names the
  level every model has. The lattice's numbers are the same to the last bit (level 0's cell is written as 9 km over 8),
  so the 70 480 stored files were moved from level L to L + 3 (coarsest first) and the manifest's `finest` raised by 3,
  instead of rebuilt (33 s). Checked: Hemsedal and Davos at zoom 11 fetch level 0, weather draws. Earlier entries here
  and in the other plans keep the old numbers: add 3.
- 2026-12-11: Davos pack built (`build_pack.py davos … --country ch`): swisstopo map z8–15, 833 tiles, 17 MB, by
  range requests; swissALTI3D, 772 tiles of 1 km at 4 m, to terrain z14, 10 MB; 27 MB in all, about 13 min, most of
  it reading the terrain. Installed at Detailed in the browser: no network requests in pack mode, no relief drawn over
  swisstopo's map, the credit line from the manifest, the detail line says "terrain ~6 m". Heights against the
  online terrain at seven points: within 12 m, 37 m on a summit (the finer model keeps the peak).
  Open: weather offline at Davos. The saved conditions bundle (`pnpm ingest`) is made for Jotunheimen – Hemsedal
  only, from Norway's sources, and the app has no way yet to keep a place (the service's `/places` is unused).
- 2026-12-11: swisstopo winter map online (`pixelkarte-farbe-winter`, as the summer map), with swisstopo's ski
  routes and snowshoe routes drawn over it (`over` in `basemaps.ts`: transparent PNG layers to z17). Checked at Davos:
  ski routes blue dashes, snowshoe routes green. The picker filtered maps by the bundle's area (Jotunheimen), so the
  Swiss maps never showed in the list: it now goes by the map view. Offline: the winter map is published as 1:25 000
  sheets in the Swiss grid (COG, 1.25 m) and the routes as a GeoPackage (`ch.swisstopo-karto.skitouren`, made with
  SAC; the download service lists its licence as "proprietary": read the terms before packing or using the routes as
  data). Both are candidates: winter packs, and the routes in the route library.
- 2026-12-11: the map picker in two rows, the kind (Topo, Grey, Winter, Satellite) and then its maps by source (Auto,
  national, everywhere), both for the map view. A new kind `winter` for the winter map. Checked at Davos (Topo: Auto,
  swisstopo, OpenTopoMap; Winter shown) and in Jotunheimen (Kartverket; no Winter). The roadmap's route library now
  says how routes from every source come in: one route type in core, swisstopo's routes through an adapter instead of
  map pictures.
