# Plan: Austria

Roadmap item 12. Austria as a region like Switzerland (`docs/PLAN-regions.md`): an entry in the source registry
(`packages/core/src/sources.ts`), adapters in `packages/adapters/src/austria/`, and the builder builds it like the others.
Open sources first; anything that needs a key, an account or a request goes on the roadmap.

## What the sources turned out to be (checked live, 2026-12-18)

| Port                | Source                                                                                | Found                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Weather             | **ICON-CH** via Open-Meteo (`meteoswiss_icon_seamless`)                               | Already in the catalog. Has data over all the Austrian Alps: checked at Hohe Tauern (12.7° E), Rax (15.75° E) and along 47.5° N to 16.5° E. Our `ALPS` box stops at 15.5° E.                                                                                                                                                                                                                                                                                                                 |
|                     | GeoSphere AROME via Open-Meteo (`geosphere_arome_austria`)                            | The model id exists but its data stops at the run of 2026-11-04: all values empty now. Not usable.                                                                                                                                                                                                                                                                                                                                                                                           |
|                     | GeoSphere's own NWP (`dataset.api.hub.geosphere.at`, `nwp-v2-1h-1km`)                 | 1 km, open. Its own API, not Open-Meteo: a new path into the builder. Later.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Wind aloft          | ICON, then ECMWF                                                                      | As in Switzerland (ICON-CH has no pressure levels).                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Avalanche forecasts | **EAWS bulletins**, `static.avalanche.report/eaws_bulletins/<date>/<date>-AT-0N.json` | CAAML v6, the format SLF's adapter reads. All seven states with a service: Kärnten (AT-02), Niederösterreich (03), Oberösterreich (04), Salzburg (05), Steiermark (06), Tirol (07), Vorarlberg (08); 151 micro-regions today, English texts. Shapes from `regions.avalanches.org/micro-regions/AT-0N_micro-regions.geojson.json` (CC0, as for Switzerland). Tirol's bulletin is shared with South Tyrol and Trentino (Euregio: `avalanche.report/bulletins/latest/EUREGIO_en_CAAMLv6.json`). |
| Stations            | **GeoSphere TAWES** (`/v1/station/current/tawes-v1-10min`)                            | 285 active stations, up to 3 437 m, every 10 min; temperature, wind, gusts, precipitation, snow depth (`SCHNEE`); all stations in one call (160 KB).                                                                                                                                                                                                                                                                                                                                         |
|                     | **LWD Tirol** (`wiski.tirol.gv.at/lawine/produkte/ogd.geojson`)                       | 223 stations of Tirol's avalanche service and hydrology office, one GeoJSON: temperature, wind, gusts, snow depth. Open government data.                                                                                                                                                                                                                                                                                                                                                     |
| Snowpack            | **SNOWGRID-CL** (GeoSphere, `/v1/grid/historical/snowgrid_cl-v2-1d-1km`)              | A daily snow model like seNorge: 1 km, snow depth and water equivalent, 1961 to yesterday. Grid in EPSG:3416, as GeoJSON or NetCDF.                                                                                                                                                                                                                                                                                                                                                          |
| Observations        | LAWIS (lawis.at)                                                                      | Its API answers 403 to anything but its own site. No scraping (regions decision 10): ask LAWIS for access.                                                                                                                                                                                                                                                                                                                                                                                   |
| Map                 | **BEV KM50-R** (see below)                                                            | The national 1:50 000 map, CC BY 4.0, with contours and relief.                                                                                                                                                                                                                                                                                                                                                                                                                              |
|                     | **basemap.at** (`mapsneu.wien.gv.at/basemap/...`, CC BY 4.0)                          | Web Mercator tiles, 404 outside Austria (so it stacks over OpenTopoMap like Kartverket). Layers: standard, grey, hidpi, orthophoto 30 cm (to z19), relief, surface. **No contour lines** (looked at Großglockner, z15): rock and glacier shading, paths, names.                                                                                                                                                                                                                              |
| Terrain for packs   | DGM Austria 10 m (data.gv.at, CC BY 4.0)                                              | Not downloaded yet.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

**BEV's 1:50 000 map is open after all** (checked 2026-12-18). The printed ÖK 50 is sold (€ 9.90 a sheet, "not free
works"), but its digital twin, the **Kartographisches Modell 1:50 000 Raster (KM50-R)**, "identical in content", is
among BEV's free products under **CC BY 4.0**, downloadable without sign-up:

- 63 GeoTIFFs of 50 × 50 km (`data.bev.gv.at/download/KM_R/KM50/<date>/KM50_UTM33N_200L_Farbtiff_mit_Relief/
  km50_mit_Relief_<tile>_<date>.tif`), found through BEV's catalogue (`data.bev.gv.at/geonetwork`, search "KM50-R").
- Each 20 000 × 20 000 px at 2.5 m, RGB, LZW, in strips, UTM 33N (EPSG:25833), with relief shading drawn in; about
  650 MB each, about 40 GB for Austria. Range requests work. Not cloud-optimised, no overviews: it has to be cut
  into web map tiles before the app can show it.
- Tiles were updated at different dates (2021 to 2025).
- BEV also publishes it as vector data (KM50-V), also free; the raster is the map as BEV draws it.
- There is no finer national map: BEV's 1:25 000 (ÖK25V) is the ÖK 50 printed twice as large ("V" for
  enlargement, made from KM50-R), so zooming into KM50-R gives the same thing. Only one special sheet (Schneeberg
  and Rax) is a true 1:25 000.

So we don't need to buy anything. The work is ours: a script that cuts the 63 files into web Mercator tiles (to
about zoom 15, where a pixel is close to 2.5 m) in a PMTiles file on our bucket, served by our tile service, and
re-run when BEV updates tiles. Self-hosters run the same script. Packs can read the GeoTIFFs by range, as swisstopo's.

Not checked: the other states' avalanche-service stations; EAWS's and the states' terms for reuse of the bulletins
(Euregio's are CC BY 4.0).

## Decisions (confirmed 2026-12-18)

- A. Weather from ICON-CH (1 km), as in Switzerland; ICON, ECMWF, GFS after it; wind aloft from ICON. GeoSphere's
  own 1 km NWP later.
- B. Avalanche forecasts from EAWS's files for the seven states, through one CAAML v6 reader shared with SLF
  (`common/caaml.ts`). Euregio's South Tyrol and Trentino come along (same bulletin as Tirol); in no region, so they
  go in every core file's "no region" share, as stray observations do.
- C. Stations: GeoSphere TAWES and LWD Tirol now. For later, see "Further stations" below.
- D. Maps (revised 2026-12-18, after KM50-R turned out open):
  - **Topo**: BEV's KM50-R, in the Topo stack over Austria (Auto) and pickable as "BEV". Relief is drawn in, so no
    hillshade over it (as swisstopo).
  - **Topo grey**: the same KM50-R tiles drawn grey (`saturation: -1` in the grey stack, as OpenTopoMap is already);
    no second set of tiles. A colour map turned grey is not a map drawn grey (forest, water and glacier may end up
    alike, the drawn-in relief darkens it): to check in the browser against the weather colours.
  - **Satellite**: basemap.at's orthophoto (30 cm), over Esri in a new Satellite stack (Auto), as Topo has.
  - basemap.at's standard and grey maps are not used.
- E. SNOWGRID as Austria's snowpack, after steps 1–4.
- F. LAWIS: noted for later (roadmap): ask lawis.at for API access.
- G. No offline pack for Austria yet.

Contour lines from our own terrain (for maps without them, mainly satellite): `docs/PLAN-contours.md`, after this plan.

## What gets built

1. **Region `at`**: Austria's outline from Natural Earth (the same script and simplification as the others; the
   script is not in the repo, so it gets added this time), its box, and the profile: weather `icon-ch, icon, ecmwf,
   gfs`; aloft `icon, ecmwf, gfs`; avalanche `eaws-at`; stations `tawes, lwd-tirol`; snowpack `snowgrid`; radar
   `rainviewer`. The `ALPS` box widened to 16.5° E after probing ICON-CH's corners.
2. **Avalanche**: SLF's parsing moves to `common/caaml.ts`; `switzerland/slf.ts` and a new `austria/eaws.ts` keep
   only where to fetch and which region shapes. Austria's adapter fetches today's file per state and, after 17:00,
   tomorrow's where it exists.
3. **Stations**: `austria/tawes.ts` and `austria/lwdtirol.ts`, tested on saved responses and run over the live data.
4. **Maps**: a script that cuts KM50-R's 63 GeoTIFFs into a PMTiles file (web Mercator to about zoom 15) for our
   bucket and tile service; KM50-R in the Topo and (grey) Topo grey stacks; basemap.at's orthophoto in a Satellite
   stack over Esri (its tiles are 404 outside Austria, so the map under shows through).
5. **Snowpack**: SNOWGRID through the daily-products path that serves seNorge: a new grid format (EPSG:3416, NetCDF
   or GeoJSON) to sample onto our tiles.

Later, on the roadmap: LAWIS observations (ask them), GeoSphere's 1 km NWP as a model of its own, the further
stations below, an offline pack (basemap.at tiles and BEV's free 10 m DGM).

## Further stations (for later)

- The other states' avalanche services run their own stations: Vorarlberg, Salzburg, Kärnten, Steiermark,
  Ober- and Niederösterreich. Look for open feeds per state (data.gv.at, each service's map), as Tirol's OGD file.
- `static.avalanche.report/weather_stations/stations.geojson`: 262 stations of Tirol, South Tyrol and Trentino with
  new snow over 6, 24, 48 and 72 h (`N6`…`N72`), which Tirol's OGD file lacks. Check its terms; it could replace the
  OGD file and cover Euregio's Italian side.
- TAWES has more than we read: global radiation, sunshine, soil temperature. History (`/station/historical/
  tawes-v1-10min`) for refilling days, as SMHI and Frost.

## Steps

1. Region, outline, weather (A). Check in the browser: Auto gives ICON-CH at Innsbruck and at Rax.
2. Avalanche forecasts (B).
3. Stations (C).
4. Maps (D): the KM50-R tile script, then the stacks.
5. SNOWGRID (E).

Each step: tests, the browser at a place in Austria, `apps/app/README.md`, release notes, this status.

## Status

- 2026-12-28: **rock, scree and marked trails for the vector map**, the whole country built, not yet uploaded ("Rock and scree" at the end).
- 2026-12-18: sources checked live (table above), plan written.
- 2026-12-18: decisions A–G confirmed; ÖK 50 checked (not open). Contour lines become a feature of their own (`docs/PLAN-contours.md`). Next: step 1.
- 2026-12-18: BEV's KM50-R (the ÖK 50 as data) found free under CC BY 4.0: 63 GeoTIFFs, about 40 GB. D revised:
  KM50-R for Topo and (greyed) Topo grey, basemap.at's orthophoto for Satellite. Contours now matter mainly over
  satellite images (`docs/PLAN-contours.md`).
- 2026-12-18: step 1 built. Region `at` in `sources.ts` (Austria's box and outline; weather ICON-CH, ICON, ECMWF, GFS;
  aloft ICON). The outline from Natural Earth by a script now in the repo (`packages/core/scripts/outlines.ts`: it
  rewrites only the countries asked for; Switzerland's came out identical, Norway's and Sweden's would differ by a
  point here and there, so they were kept). ICON-CH's east edge probed: 16.4° E at 46.3° N to 16.75° E at 49.1° N;
  the catalog's `ALPS` box now ends at 16.3° E (was 15.5), so Rax gets ICON-CH and Neusiedl ICON. Tests for both.
  Checked in a browser, the app and a conditions service from this branch (own disk store, `BUILD_REGIONS=at`, a box
  around Innsbruck, our Open-Meteo): Auto says ICON-CH at Innsbruck and Rax, ICON at Neusiedl, ICON-CH at Davos, MET
  Nordic in Jotunheimen; ICON-CH's 1 km wind drawn over Innsbruck (195 tiles in 11 s).
  **To do on each Open-Meteo host:** our Open-Meteo has no ICON-CH east of its old sync box (15.5° E: Rax and Vienna
  answer empty). The ICON-CH sync's box is now 16.8° E (`infra/open-meteo/docker-compose.yml`); per the infra
  README's sync notes, delete ICON-CH's data set folders and restart its sync. Until then, Austria east of 15.5° E
  has no ICON-CH tiles.
- 2026-12-18: step 2 built. SLF's CAAML reading moved to `adapters/src/common/caaml.ts`; `austria/eaws.ts` reads the
  nine services' files (Austria's seven, South Tyrol, Trentino) for today and tomorrow, each bulletin once (the
  Euregio's files list each other's). Run over today's live data: 190 regions, 190 forecasts, each with a shape,
  levels 1–3, every problem with aspects. Found on the way: (1) a day split in two (earlier, later) repeats its
  problems: now once each, also for SLF; (2) the shapes made Austria's core file 400 KB gzipped: simplified to about
  15 m and rounded to 4 decimals in the shared reader, 120 KB; (3) the app filed a forecast under the day it starts,
  so SLF's and Austria's (17:00 the day before) showed as the day before, and were hidden when Varsom had one for the
  day: now the middle of its validity (`forecastDay` in core). Checked in the browser: levels and names over Tirol,
  Salzburg and South Tyrol, shading on the slopes, "Avalanche forecast · Fri 18", the point card in the Tuxer Alps.
  Not done: the card doesn't name the service (Varsom and SLF don't either); the services' reuse terms beyond the
  Euregio's CC BY 4.0 still to read.
- 2026-12-18: step 3 built. `austria/tawes.ts`: GeoSphere's "historical" TAWES set reaches to the last 10 minutes
  (and three months back), so one call gives all stations' last hours (3 s for 3 hours, 10 s for a day), made hourly
  as IMIS's; the "current" set has only each station's latest value. `austria/lwdtirol.ts`: Tirol's OGD file, a
  snapshot per station (wind in km/h; times with +01:00, taken to the nearest hour). Run over the live data: TAWES
  283 stations (snow depth at 116), values in range, gusts to 35 m/s on Patscherkofel in today's foehn; Tirol 221
  stations, gusts to 41.5 m/s on Elferspitze; merged 503 (Hochfilzen in both, 55 m apart, counted once). Found: the
  snapshot's times carry their zone, and rounding up put 13:10 UTC in the 14:00 hour, in the future: now the nearest
  hour. Checked in the browser: the point card's nearby stations at Patscherkofel and at Hafelekar/Seegrube (Tirol's
  LWD and hydrology stations at Seegrube, 11 m apart, both shown as Tirol publishes them).
- 2026-12-18: step 4, first part: Satellite is a stack like Topo (`satellite`, Auto): basemap.at's orthophoto (30 cm,
  CC BY 4.0, through our tile cache as `basemap-ortho`) over Austria, Esri elsewhere; the Wind loading view uses it.
  Checked in the browser: the Nordkette at zoom 15 in basemap.at's photo, the border at Reutte with Esri north of it.
  On the way: a tile service running older code answers 404 for a cache name it doesn't know, which the app takes as
  "no tile" (blank, and Esri under it skipped as filled): deploy the tile service with the app. KM50-R next.
- 2026-12-18: step 4, BEV's map. Decided: the 1:250 000 (KM250-R) below the 1:50 000, served by our tile service, the
  40 GB of downloads never in git. `pipeline/packs/build_bev_map.py` finds the newest edition of each sheet in BEV's
  catalogue (63 KM50-R sheets; KM250-R in a UTM 33 and a UTM 32 set, as zips), downloads them to `cache/bev/`, warps
  zoom 15 from KM50-R (Lanczos, in parallel bands), makes the coarser zooms from the finer, and writes one PMTiles,
  WebP with transparency. The handover is zoom 13, not 10 as first thought: looked at side by side around Innsbruck,
  KM50-R shrunk to zoom 12 is unreadable, KM250-R at 11–12 reads well. Innsbruck's sheet: 1 424 tiles, 28 KB each,
  1 min once downloaded. The tile service serves `own:` sources from PMTiles files (`OWN_TILES`, a folder or an https
  base); the file's modification time is its etag, so a rebuilt file is read anew (without it the reader kept the
  old directory and served wrong bytes). The app never asks a provider for an own set, and never counts it as filling
  the map under it: without the file, OpenTopoMap shows instead of a blank Austria. Checked in the browser with the
  Innsbruck file: KM250-R and KM50-R in Topo, OpenTopoMap east of the file's edge. Full build running.
- 2026-12-18: step 5, SNOWGRID (`austria/snowgrid.ts`): GeoSphere's point time series, a tile's points in one request
  (256; a point outside the grid's box fails the whole request, so those are left out), snow depth in metres to cm,
  to yesterday, no forecast. Run over a 9 km grid of Austria: 833 of 997 points in Austria with a value (the rest in
  the 10 km around the border), none outside; 2 m on Sonnblick, about 40 cm at Obergurgl, none in Innsbruck and Vienna.
  The app loads daily products by variable (`DAILY_PRODUCTS` in core): SNOWGRID added there, or the app never asked
  for it. Checked in the browser: the point card's snow depth line at Kühtai from SNOWGRID.
- 2026-12-18: full BEV build: 63 KM50-R sheets and KM250-R (33 GB downloaded to `pipeline/packs/cache/bev/`), one
  file `cache/bev-oek.pmtiles`, 4.65 GB, 268 099 tiles. Zoom 15 took 85 min, KM250-R at zoom 12 82 min (read through
  the zips: unzip them first next time), about 3 h in all on 12 cores.
- 2026-12-19: the border with Switzerland. In Auto, each national map is drawn only in its country (`area` in
  `basemaps.ts`, clipped per tile in `apps/app/src/map/tileMask.ts`): BEV inside Austria's outline, swisstopo inside
  Switzerland's grown by 4 km, below BEV, so the slivers between the two outlines get swisstopo, never nothing. A test
  walks the border every 300 m (`packages/core/test/basemaps.test.ts`; it fails with no margin, passes from 1 km).
  Liechtenstein joins region `ch` (the outline script takes several countries per region). Switzerland's and
  Austria's outlines are now simplified to 0.005° (about 500 m): at 0.015° Austria's cut 3 km off at Feldkirch.
  Checked in the browser with stand-in tiles in BEV's place (no BEV file here): Liechtenstein in swisstopo, the
  stand-in from the border east, no blank between. Not checked with BEV's own tiles.
- 2026-12-19: D revised: basemap.at's web map (`bmaphidpi`, grey `bmapgrau`; cache names `basemap-hidpi`,
  `basemap-grau`) lies under BEV in Topo and Topo grey, at every zoom: BEV starts at zoom 8 and is missing wherever the
  tile service has no file. Both Austrian maps stop 1.5 km inside Austria's outline (basemap.at is white past the
  border). Checked in the browser: basemap.at over all of Austria at zoom 7 and in Innsbruck at 13. Found: Natural
  Earth's Liechtenstein lacks its north (Ruggell, Schellenberg, Mauren), so there basemap.at's white shows 2–3 km into
  Liechtenstein.
- 2026-12-19: decided: favour swisstopo at the border, rather than finer border data. swisstopo's maps draw their
  neighbours in full, so in Topo and Topo grey swisstopo now lies above the Austrian maps, grown 5 km past
  Switzerland's outline: it takes the first 5 km of Austria and all of Liechtenstein, Natural Earth's missing north
  included. Checked in the browser: Ruggell and Schellenberg in swisstopo, basemap.at from east of Feldkirch.

## Handover: what is left

- **Deploy** (each needs doing on the hosts, not in this repo):
  - Open-Meteo: the ICON-CH sync box is now 16.8° E; delete ICON-CH's data set folders and restart its sync
    (`infra/README.md`, "Sync notes"), or Austria east of 15.5° E has no ICON-CH.
  - Tile service: deploy it with the app (it must know `bev-oek` and `basemap-ortho`, or the app gets 404s), and give
    it `bev-oek.pmtiles` through `OWN_TILES` (a folder, or an https base such as a bucket). Build the file with
    `uv run build_bev_map.py` (or copy the one built here), never into git.
  - Conditions builder: region `at` is in `REGIONS`, so it builds Austria by default (ICON-CH tiles over Austria's
    box, the core file, TAWES and LWD Tirol stations, SNOWGRID daily tiles). Expect a longer ICON-CH build.
- **Not checked:** the reuse terms of the Austrian services' bulletins beyond the Euregio's CC BY 4.0;
  basemap.at's and BEV's attribution wording in Settings → Data sources (listed from the catalogs, not looked at);
  the BEV file in the browser across all of Austria (only Innsbruck's test file was looked at); Topo grey with BEV
  drawn grey against the weather colours.
- **Later (decided, not built):** contour lines from our terrain (`docs/PLAN-contours.md`); LAWIS observations (ask
  lawis.at for API access); the other states' avalanche-service stations and Euregio's station file with new snow
  ("Further stations" above); GeoSphere's 1 km NWP as a model; an offline pack for Austria (BEV map, DGM 10 m);
  SNOWGRID's snow water (`swe_tot`), which has no daily variable yet; the point card does not name the avalanche service.
- **Build speed:** KM250-R is read through its zip; unzipping first would cut its 82 min to a few.

## Readable zoomed out (2026-12-21)

**The problem.** The map is a picture, so its text shrinks as you zoom out. Seen in the app over Tirol, on a sharp screen:

| Zoom | Shown until now   | Names                                 |
| ---- | ----------------- | ------------------------------------- |
| 7–9  | 1:250 000, shrunk | A few pixels high or less: unreadable |
| 10   | 1:250 000         | Readable, but small and crowded       |
| 11   | 1:50 000, shrunk  | About 4 px: unreadable                |
| 12   | 1:50 000          | About 8 px: just readable             |
| 13   | 1:50 000          | Good                                  |

**What was compared:**

- **BEV's coarser picture maps** (sample tiles around Innsbruck from KM2000-R and KM500-R): the 1:500 000 is readable at
  its own zoom but as crowded as the 1:250 000, and the 1:2 000 000 has a wide purple border band and few names. Every
  step has one zoom where the text fits and one where it is half the size, and a sharp screen halves it again.
- **Moving the switches** between the two maps we have: helps zoom 11 only. Below 10 there is nothing coarser.
- **basemap.at zoomed out:** readable, but a street map, and its tiles stay pictures too. Not tried in the app.
- **Our own drawing from vector data**, as Italy and Sweden: names keep their size at every zoom and on every screen,
  and the neighbours look alike. **Chosen.**

**Built:** `bev-topo` (`pipeline/packs/build_bev_topo.py`), zooms 4–12 from BEV's KM500-V and KM250-V, CC BY 4.0, 29 MB.
It is drawn over BEV's picture map to zoom 12.3 (`drawnTo`), where the 1:50 000 is readable. A new set beside
`bev-oek`, which is unchanged: installed apps keep working, and where `bev-topo` can't be reached the picture map shows.

**Changed the same day** (below): the set is now `bev-topo-14`, which also has zooms 13 and 14, for "BEV redrawn" picked by name.

## Vectors at every zoom (2026-12-21)

_Since 2026-12-28 the vector map shows at every zoom, and BEV's paper map from 12.3 only where a view prefers paper maps
(`PLAN-map-controls.md`, E)._

**Decided** (asked by the maintainer): Austria is drawn from vectors all the way in, as Italy and Sweden.

**Changed after seeing it** (the maintainer): in Auto, BEV's own 1:50 000 is back up close, for its rock, scree and marked
trails, which no open vector data has for the whole country. The vectors draw to zoom 12.3 (`drawnTo` in `bev-topo.ts`).
Picked by name, "BEV redrawn" is drawn at every zoom. The finer terrain (Mapterhorn) stays.

**BEV's map lies over our hillshade there** (`ownReliefFrom` in `mapStack.ts`). It has relief drawn in, and ours on top
darkened it twice. Lying above everything, it also covers the neighbours' maps, so it must be cut exactly at the border.
Natural Earth's outline was off by 740 m typically and 3.3 km at worst, so Austria's is now BEV's own border from the
1:250 000 (`VERWALTUNGSGRENZEN_F`), kept to 50 m: 5,829 points, about 27 kB more to load.

**Where the data comes from.** BEV's 1:50 000 as vector data (KM50-V) has only 10 of 63 sheets, but two other open BEV
sets cover all of Austria: the landscape model (DLM, near 1:10 000: roads, paths, water, glaciers, lifts, huts, names) and
the contour lines (every 20 m) and the forest of the 1:50 000. Zooms 13 and 14 are made from those. Towns are their buildings there
(4.6 million, 2.6 GB of downloads): the 1:250 000's ground under towns cut straight through them, so it ends at zoom 12.

The forest was first ESA WorldCover's (from satellites), as the DLM has none and the 1:250 000's was off by hundreds of
metres around Innsbruck. BEV's own (`KM50-V_WALD`) replaced it: its edges are the paper map's. BEV doesn't say what its codes
are, so they were held against the paper map at 415 places over the country: 1 and 3 are green there (97–98 %), 2 and 4
are clearings.

**Compared with the paper map** (Kalkkögel, Nordkette, Stubai). The first try lost much that the DLM does have. Added from
it: summit crosses, avalanche and rockfall barriers, springs, waterfalls, caves, inns, hunting huts, chapels, churches,
wayside crosses, castles, ruins, towers, monuments, lift and railway stations, car parks, radio masts, goods cableways, and
the huts' heights. Summits and passes have a dot with the name beside it, so more names find room. The signs are explained
behind the "i" at the base map (`ui/MapSigns.tsx`).

**What the paper map has and ours hasn't,** as no open vector data covers it for all of Austria: the rock drawing, scree
dots, the green marking of hiking trails and their numbers, spot heights, and fences. The 1:250 000's rock areas are used
to zoom 12 only: up close they lie visibly wrong. BEV publishes KM50-V sheet by sheet, with rock, scree and marked trails:
10 of 63 sheets so far, a source for later. **Not done, on purpose:** reading rock off the pictures. It was tried against
such a sheet: about half of what it found was right. The map shows only what the data says.

**A new set name, `bev-topo-14`.** The first set, `bev-topo`, ends at zoom 12. Had the name stayed, an app meeting the old
file would find a set that answers, and "BEV redrawn" would have nothing finer from zoom 13. Now it finds no set, and BEV's
pictures show until the new file is uploaded (done 2026-12-21; the live Worker serves it once this is released).

**No more double downloads.** Pictures under one of our own vector maps used to load as well, unseen. Now the app asks
once whether we have the vector set, and skips the pictures if so (`tileUnder` in `mapStack.ts`, `isMissing` in
`tileFetch.ts`; since 2026-12-22 also in tiles across the border and while our API fails for a moment). It holds for Italy and Sweden too.

**What the pictures are for:** `bev-oek` shows up close in Auto, offline packs hold it (pictures only), and it shows where
our set can't be reached. basemap.at alone would leave packs without contour lines.

## Rock and scree (2026-12-28)

The user: see whether open vector data can tell where rock and scree are, and bring the vector map up to the paper map's detail. Two sources
were found, both BEV's and CC BY 4.0. `build_bev_topo.py` now takes both, at zooms 13 and 14.

**1. The new 1:50 000, sheet by sheet (KM50-V): the paper map's own drawing.** Rock strokes and scree dots as shapes, and the marked trails.
Ten sheets are out, in the south and the east; the high mountains of Tirol, Salzburg and Vorarlberg are not among them. Beside the
paper map at the Reißkofel the rock is the same stroke for stroke. New sheets go in `SHEETS` in `sources/bev.py`.

**2. Land Cover: bare ground for the whole country.** A 20 cm raster from aerial photos and laser scans, 2021 to 2024. One class is ground
without plants: rock and scree, but also ploughed fields and asphalt. It is 58 GB, so it is read over the network, only where it is
needed and at 1.6 m. Measured on sheet 1320-1, against its drawn rock:

| Question                                        | Answer                                                                                                                                      |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| How much of the drawn rock lies on bare ground? | 58 %; 23 % on low plants and 17 % on trees and bushes                                                                                       |
| How to leave out fields and asphalt?            | Keep to within 1 km of the 1:250 000's rock areas: that has 96 % of the drawn rock on bare ground, and 10 of the 56 km² of flat bare ground |
| Can steepness then tell rock from scree?        | Only roughly. Of bare ground over 45°, 70 % is drawn as rock, but that finds a third of all of it. At 30 to 35° it is 19 %                  |

So the map says "bare ground" with light dots, as the paper map dots scree, and doesn't claim to know which is which. Glaciers are taken out, by the
landscape model.

**A rock drawing of our own is possible with it** (`PLAN-rock.md`): bare ground as the mask, and BEV's 1 m laser-scanned heights (ALS DTM), also open and read
by the box. Tried at the Kalkkögel and at the Reißkofel, where BEV's own drawing is there to compare with. It stays a trial behind its switch. At the
Kalkkögel the faces, gullies and ledges stand where the paper map has them (by eye), under 1 MB for 10 × 8 km.

**Still missing** beside the paper map, outside the ten sheets: marked trails and their numbers, spot heights and fences.

Land Cover near the rock of all Austria is about 1 GB more (measured 2026-12-28 from the file's index: 98,000 of its
squares, 10 kB each).

**To build the whole country** the builder downloads 5.4 GB (landscape model, buildings, forest, contour lines, the sheets) and reads Land Cover
over the mountains. The set's name stays: older apps don't draw the new layers.

**Built 2026-12-28**, on this computer only, not on the live bucket: 0.73 GB, 42,820 tiles, the largest 172 kB (zoom 13). Looked at in the app at
the Großglockner, in Vienna and over the whole country.
