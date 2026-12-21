# Plan: France

France as a region like Switzerland and Austria (`docs/PLAN-regions.md`, `docs/PLAN-austria.md`): an entry in the
source registry (`packages/core/src/sources.ts`), adapters in `packages/adapters/src/france/`, and the builder builds it
like the others. The French Alps first; the Pyrenees, Corsica and the Jura fit the same region later (see "Later").
Open sources first; anything that needs a key, an account or a request goes on the roadmap (regions decision 11).

Italy is the sibling plan (`docs/PLAN-italy.md`): together they cover most of the Alps. The two share the steps
that touch the builder and the Open-Meteo syncs, so "What the box pays" is written for both.

## Status

- 2026-12-20: sources checked live (table below), plan drafted. Decisions A–I proposed, **not confirmed**.
- 2026-12-20: **waits for `docs/PLAN-footprints.md`** (footprints, not countries). Once that is in, read this plan's
  "region box" as the `alps` build area grown over France's Alps, its weather list as the global one (ICON-CH first
  wherever it covers, AROME second and built only over France's part), and its avalanche adapter as EAWS ids
  (`FR`) added to the one EAWS adapter. The country (`fr`) keeps only the map, place names and credits. The
  sources, the costs and the open questions below stay as they are.
- 2026-12-20: the user: **the Alps first, ICON-CH only for weather for now** (more models later, with the Pyrenees and
  Corsica); **the topo maps first**, then the other layers (stations, then whatever is missing, such as the avalanche
  regions). Decision B changed and confirmed; AROME moved to "Later"; the steps put in that order. Decision I
  rewritten for packs of a box (`docs/PLAN-packs.md`, now built). The footprints plan is in, so France's map is cut
  at France's outline. The other decisions stay proposed.
- 2026-12-20: **step 1 (the maps) built**: Plan IGN in Topo and Topo grey, with IGN's contour lines over it from
  zoom 13, and IGN's orthophoto in Satellite, each kept to France's outline (Natural Earth, with Monaco; `fr` in
  `shapes.ts`, a shape but not yet a country) and under swisstopo. Not in packs yet (decision I, question 1).
- 2026-12-20: **France a country** (`countryAt`: its name, e.g. in the offline panel), not added to any build area's
  countries: weather goes by the `alps` shape instead (the footprints plan's decision E).
- 2026-12-20: **step 2 built** (weather): the `alps` build area's drawn shape (`packages/core/src/drawn.ts`) takes in
  France's Alps from Lake Geneva to Nice (decision A's box, as a shape: Lyon and Marseille left out). ICON-CH is built
  there, read back at Chamonix and Briançon from a real build. Next: stations (step 3).
- 2026-12-21: **SCAN 25's terms read** (question 1): an app for the general public, free or paid, needs a signed licence.
  Online only it is free under 10 million transactions a year (160 million tiles); keeping tiles on a device costs
  €6 a user a year. Each self-hoster would need their own. Not used; Plan IGN stays for now.
  The user wants to ask IGN what a free, open-source project can get; a letter is drafted, not sent.
- 2026-12-21: **our own drawing tried** from IGN's open databases ("Our own drawing of France" below): Haute-Savoie built and
  drawn.
- 2026-12-21: **the French Alps built** (7 departments) with their own outline, and **Plan IGN removed** (the user): its map, its
  contour lines and the code only they used. IGN's aerial photos stay in Satellite. The rest of France shows OpenTopoMap.
  What this plan says of Plan IGN further down is how it was. Waits for the set's upload.

- 2026-12-21: **OpenStreetMap out, and the whole of France** (the user): its cliffs weren't reliable enough. The map holds only
  what IGN has, for the mainland and Corsica.
- 2026-12-21: **all of France built** (96 departments) and in the local bucket only. Three faults found and left for
  later by the user: shapes past the border, some unmarked contour lines on Haute-Savoie's glaciers, large zoomed-out
  tiles ("To fix" below). The builder already has the border cut; the 22 border departments must be built again.

## What the sources turned out to be (checked live, 2026-12-20)

| Port                | Source                                                                                                          | Found                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Weather             | **ICON-CH** via Open-Meteo (`meteoswiss_icon_seamless`)                                                         | Already in the catalog and already synced: its sync box (43.2–49.5° N, 1.5–16.8° E) holds the French Alps. Data at Chamonix and at 43.5° N 6.9° E (Maritime Alps); none at 42.5° N 5.0° E (the Mediterranean) or 44.3° N 0.5° E. So the whole French Alps, not the Pyrenees or Corsica.                                                                                                                                                                                                                            |
|                     | **AROME France** via Open-Meteo (`meteofrance_arome_france0025`, 2.5 km; `meteofrance_arome_france_hd`, 1.3 km) | Open (Météo-France, Etalab 2.0). Runs every 3 h, to +51 h (the 03 UTC run ready at 05:57). The 2.5 km set has 151 variables, pressure levels included (wind aloft); the 1.3 km set only 19 (no snowfall, no cloud, no levels: checked at Chamonix). `meteofrance_seamless` blends AROME, then ARPEGE (to about +4 days). Covers the Pyrenees (checked at 42.8° N 0.1° E) and all of France.                                                                                                                        |
|                     | ARPEGE Europe via Open-Meteo (`meteofrance_arpege_europe`, about 11 km)                                         | Every 6 h, to +4 days, pressure levels. What `meteofrance_seamless` falls back to after AROME. Coarser than ICON-EU in the ICON blend: not worth a model of its own.                                                                                                                                                                                                                                                                                                                                               |
| Wind aloft          | ICON (ICON-D2, 2 km), then ECMWF                                                                                | As in Switzerland and Austria (ICON-CH has no pressure levels). AROME 2.5 km has levels too, if we ever want a French aloft source.                                                                                                                                                                                                                                                                                                                                                                                |
| Avalanche forecasts | **Météo-France's BRA, through EAWS**: `static.avalanche.report/eaws_bulletins/<day>/<day>-FR.json`              | CAAML v6, the format `common/caaml.ts` already reads. 35 massifs today: the Alps FR-01…FR-23, the Pyrenees FR-64…FR-74, Corsica FR-40, FR-41. Danger by height (32 of 35 with two bands, e.g. moderate below 1800 m, considerable above), aspects, the texts in **French only** and no `lang`, and **no `avalancheProblems`** (the reader takes that). Published at 16:00 local, valid to 18:00 the next day. Shapes from `regions.avalanches.org/micro-regions/FR_micro-regions.geojson.json` (550 KB). CORS `*`. |
|                     | Météo-France's own BRA (XML, PDF)                                                                               | Live through Météo-France's API portal with a key (portal pages are JavaScript only: name, limits and format not read). An open archive on data.gouv.fr (`files.data.gouv.fr/meteofrance/data/BULLETIN/BRA/<year>/<month>/<day>/`, Licence Ouverte 2.0, XML and PDF per massif, November to June) is **two days behind** (on 20 December the newest folder was the 18th): history only. The massif outlines as GeoJSON in the same dataset (`liste-massifs-2026.geojson`).                                         |
| Stations            | **Météo-France's hourly station files** (data.gouv.fr, "Données climatologiques de base - horaires")            | Licence Ouverte 2.0, no key, one `csv.gz` per département (`meteofrance.s3.sbg.io.cloud.ovh.net/data/synchro_ftp/BASE/HOR/H_<dep>_latest-2025-2026.csv.gz`), updated **once a day** (06:50 UTC, values to 05 UTC). Haute-Savoie: 69 stations. Temperature, wind, gusts, humidity, precipitation, snow depth (`NEIGETOT`), new snow (`HNEIGEF`), each with a quality flag. Yesterday's weather, not now's.                                                                                                          |
|                     | **Météo-France's nivo-meteorological network** ("Archive réseau nivo-météorologique", data.gouv.fr)             | "Stations de montagne" of the ski resorts and partners that watch the snowpack, with Météo-France: 110 stations in 2026 (Le Tour Balme 2196 m, Vaujany …), snow depth, new snow, snow surface, test profiles, wind, cloud, avalanche notes. One `csv.gz` a year (`…/data/OBS/NIVOSE/nivo_2026.csv.gz`), updated daily, newest values **about two days old**. Licence Ouverte 2.0. This is the manual network; the automatic Nivôse stations were not found as a file of their own.                                 |
|                     | Météo-France's observation API ("DPObs", "Paquet observations")                                                 | The live way (6-minute and hourly, all stations). Behind the API portal with a key (an account, free). Name and limits read from Météo-France's documentation space only in outline; to read before building.                                                                                                                                                                                                                                                                                                      |
| Snowpack            | Météo-France's snow model by massif ("Données de Modèle de Simulation Nivologique", data.gouv.fr)               | Daily, per massif and height band (SAFRAN-Crocus), Licence Ouverte 2.0, one `csv.gz` a year updated daily. Not a grid: it fits the point card ("snow at 2100 m in this massif"), not the map's daily tiles. Later.                                                                                                                                                                                                                                                                                                 |
| Observations        | data-avalanche.org                                                                                              | An association's avalanche observations (6 700, 3 100 observers, supported by ANENA). No API or licence found. Ask them (regions decision 10). ANENA's accident tables (xlsx) carry no licence.                                                                                                                                                                                                                                                                                                                    |
| Map                 | **Plan IGN** (`data.geopf.fr/wmts`, layer `GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2`)                                  | Web Mercator (`PM`), zoom 0–19, PNG, **no key**, `Access-Control-Allow-Origin: *`; WMTS is the one Géoplateforme service with **no rate limit** (cartes.gouv.fr, "Limites d'usage"). The Géoplateforme's terms (cartes.gouv.fr/cgu): free, licence per dataset, Licence Ouverte (Etalab 2.0) where none is given. At zoom 15 over Chamonix it draws faint contours, paths, lifts and names. It is IGN's general map, **not** the hiking map.                                                                       |
|                     | SCAN 25 (IGN's 1:25 000 hiking map)                                                                             | **Not on the open endpoint.** The open capabilities list SCAN 50 of 1950, SCAN Régional (1:250 000), SCAN 1000, not SCAN 25; the private endpoint (`data.geopf.fr/private/wmts`) answers 401 without a key. Its licence page could not be read (JavaScript only). To find out: whether a free key is allowed for a public app, and on what terms. Until then, not used.                                                                                                                                            |
|                     | Contours, slopes, relief (same WMTS, no key)                                                                    | `ELEVATION.CONTOUR.LINE` (contour lines with heights, transparent PNG, zoom 6–18: drawn clearly at zoom 15), `GEOGRAPHICALGRIDSYSTEMS.SLOPES.MOUNTAIN` ("Carte des pentes", zoom 0–16), `ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW` and `IGNF_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW` (relief shading). Plan IGN plus the contour layer reads as a topo map.                                                                                                                                                          |
|                     | Orthophotos (same WMTS, `ORTHOIMAGERY.ORTHOPHOTOS`)                                                             | IGN's aerial photos, no key: for the Satellite stack, as basemap.at's in Austria.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Terrain             | RGE ALTI (1 m and 5 m), LiDAR HD                                                                                | On the Géoplateforme: elevation tiles in the WMTS (`ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES`, from RGE ALTI, `image/x-bil`, not Web Mercator), downloads through `data.geopf.fr/telechargement` (5 requests per 5 s, a 5-minute ban past it). Licence pages not readable; Etalab 2.0 by the default rule. For packs later; online slopes keep the global terrain, as in Austria.                                                                                                                                   |
| Place names         | **Géoplateforme geocoding** (`data.geopf.fr/geocodage/search`, `/completion`)                                   | No key for single calls. Search 50 requests a second per IP, autocompletion 10 a second per IP (cartes.gouv.fr). Data: BAN addresses and BD TOPO's places (peaks, huts, lakes …). Fits the search plan's `/api/search` in the Worker (`docs/PLAN-search.md`, on PR #19's branch), with the same caution as geo.admin.ch: the limit is per IP, and the Worker's IPs are Cloudflare's, shared.                                                                                                                       |

Not found or not readable: Météo-France's API portal and IGN's dataset pages are JavaScript apps that could not be
read without a browser; their terms are to read in one. EAWS's own terms for reusing the bulletins are not stated
(avalanches.org's imprint reserves the website's content to the Land Tirol and points to "Open Government Data" terms
for data, without naming them); the same question is open for Austria (`docs/PLAN-austria.md`, "Not checked").

## Decisions (proposed, to confirm)

- A. **Region `fr`: all of France as the outline, the Alps as the box.** The outline (Natural Earth, the script in
  `packages/core/scripts/outlines.ts`) decides which places are French; the **box** decides what the builder builds,
  so it is the French Alps only: about 43.6–46.5° N, 5.0–7.8° E (Haute-Savoie, Savoie, Isère, Hautes-Alpes,
  Alpes-de-Haute-Provence, Alpes-Maritimes, the Drôme's and Vaucluse's mountains). Outside the box France gets the
  world's models on request, as any place outside a region does today. The Pyrenees, Corsica and the Jura come later
  as more boxes (the `Region` type has one box: a list of boxes is a small change, to make then).
- B. **Weather: ICON-CH only, as in Switzerland and Austria** (confirmed 2026-12-20). ICON-CH is 1 km, already synced
  over the French Alps, and keeps one model across the Alps (regions decision 5: no blending at borders, so one model
  on both sides of Mont Blanc is worth more than a slightly better one on one side). Nothing new in the catalog or the
  syncs: the `alps` build area grows over France's Alps. AROME (2.5 km) comes later, with the Pyrenees and Corsica
  where ICON-CH doesn't reach ("Later"). AROME HD (1.3 km) is not used: no snowfall, no cloud, no levels.
- C. **Wind aloft from ICON, then ECMWF**, as in Switzerland and Austria.
- D. **Avalanche forecasts from EAWS's `FR` file**, through `common/caaml.ts`, as Austria's: a new `france/bra.ts`
  that only knows where to fetch and which shapes. All 35 massifs are read (it is one file), and those outside the
  box (Pyrenees, Corsica) still show: the core file holds forecasts, not weather, and is small. French texts stay in
  French (AGENTS.md: observers' and services' texts are never translated). The point card says where there are no
  avalanche problems in the bulletin. Météo-France's own API is not needed while the EAWS file is there.
- E. **Stations: Météo-France's hourly files and the nivo network, open, as daily snapshots.** One adapter,
  `france/meteofrance.ts`, reads the mountain départements' hourly files (04, 05, 06, 26, 38, 73, 74, later 09, 31,
  64, 65, 66 and 2A/2B) once a day, and the nivo file once a day. The point card already says how old a station's
  value is; these will say "yesterday". The live API with a key goes on the roadmap: our builder would hold the key
  (AGENTS.md), never the app.
- F. **Maps:**
  - **Topo**: Plan IGN, with IGN's contour layer over it from zoom 13, in the Topo stack over France (`area`
    France's outline, as BEV in Austria), and pickable as "IGN". Straight from IGN (no key, CORS open, no limit),
    so no tile set of ours and nothing in R2. swisstopo stays above it at the Swiss border (its 5 km margin, as with
    Austria): swisstopo draws France near the border well.
  - **Topo grey**: Plan IGN greyed (`saturation: -1`), as BEV; to check against the weather colours.
  - **Satellite**: IGN's orthophotos over Esri in the Satellite stack.
  - **Slopes**: IGN's "Carte des pentes" is not used: we draw our own slope classes from the terrain everywhere
    (`docs/PLAN-terrain-filter.md`), and two slope legends would confuse.
  - **SCAN 25**: not used until its terms are known (question 1 below).
- G. **Place names from the Géoplateforme's geocoding**, as a French adapter behind the search plan's interface,
  after that plan is merged (PR #19). Its decision 5 left Austria out for having no API; France has one, open.
- H. **Observations: none for now.** Ask data-avalanche.org whether they offer a feed (roadmap).
- I. **Offline packs: Plan IGN goes in a pack once its terms allow it** (`packable` in `basemaps.ts` follows the
  terms, `docs/PLAN-packs.md`). Packs are built on the device from any box; until then a box in France keeps its
  terrain and forecast, and its map is blank offline. The terms for tiles kept on a device are to read first (open
  question 1).

## What the box pays (France and Italy together)

The box: Oracle's free ARM machine, 2 cores, 12 GB, 200 GB disk (17 GB used), building hourly; a MET Nordic run once
took 46 min of the hour. R2: 6.9 GB of the free 10 GB. Estimates from Open-Meteo's own bucket (chunk sizes) and the
build times in `infra/README.md` and the hosting repo's `docs/PLAN-box.md`; **to measure** on the box.

| What                                                          | Disk (Open-Meteo)                         | Build time on the box                                                                                                                                                | R2                                   |
| ------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| ICON-CH over the French Alps box (about 55 000 km² of France) | **none**: its sync box already holds them | ICON-CH builds Switzerland and Austria today (about 125 000 km², 2–4 min a run, every 3 h). France adds about 45 %. Italy's Alps (`PLAN-italy.md`) about 100 % more. | +5–15 MB a run, three runs kept      |
| Stations (hourly files, nivo file), once a day                | —                                         | Seconds (about 10 files of 0.3–6 MB)                                                                                                                                 | a few hundred KB                     |
| Avalanche file, shapes                                        | —                                         | Seconds                                                                                                                                                              | France's core file: about 100–200 KB |
| Maps                                                          | —                                         | —                                                                                                                                                                    | none: straight from IGN              |

So: **disk is not the limit, CPU is.** ICON-CH's runs (every 3 h) grow from about 3 min to about 7–9 min with both
countries; they share the hour with MET Nordic's run. If the box falls behind, the knobs are the boxes (build the
mountains, not the Rhône valley or the Po plain: a mountain mask is a later idea), or the box itself (the hosting plan's fallbacks).

## Steps

In the user's order (2026-12-20): the maps first, then the other layers.

1. **Maps (F).** France's outline from Natural Earth (the outline script), Plan IGN with its contours in Topo and Topo
   grey, cut at the outline; orthophotos in Satellite. The borders with Switzerland (swisstopo above) and Italy
   (`PLAN-italy.md` decides that side). Check in the browser at Chamonix, the Mont Blanc border and the Queyras.
2. **The Alps' build area and the weather (A, B, C).** The `alps` build area grown over France's Alps; ICON-CH's
   builds over it. Check: Auto gives ICON-CH at Chamonix and in the Queyras; ICON at Lyon (outside, on request).
   Measure ICON-CH's build time on the box.
3. **Stations (E).** `france/meteofrance.ts`, tested on saved files, run over the live ones (units: Kelvin in the
   nivo file, snow depth in metres there; to check in the hourly files' documentation).
4. **Avalanche forecasts (D), and what else is missing.** The `FR` ids in the EAWS adapter over `common/caaml.ts`;
   run over the live file (35 massifs, a level for each, two height bands where given); check a bulletin without
   problems on the point card.
5. **Search (G)**, once PR #19 is in.

Each step: tests, the browser at a place in France, `apps/app/README.md`, a release note, this status.

## Open questions

1. **Plan IGN offline, and SCAN 25.** May Plan IGN's tiles be kept on a device in a pack (decision I)? Is a free
   Géoplateforme key allowed for a free public app, and may SCAN 25's tiles be kept offline?
   It is the map French ski tourers know. If yes, it goes through our Worker with the key (keyed sources only
   through our servers).
2. **Live stations.** Is "yesterday" good enough for France to start, or should the keyed observation API come
   first? It would be the first keyed source the builder needs for a region's basics.
3. **EAWS reuse terms**, for France and for Austria: write to EAWS (or Météo-France and the Land Tirol) to ask how
   to credit and whether a free app may show the bulletins as we do.
4. **The Pyrenees and Corsica**: a second and third box in region `fr` (AROME there, ICON-CH doesn't reach), or not
   now?
5. **The Jura and the Vosges**: no avalanche forecasts there; weather from ICON-CH (the Jura is inside its domain).
   In or out of the box?

## Later

- Météo-France's snow model by massif on the point card (snowpack port, per height band).
- The live observation API with a key, through the builder.
- data-avalanche.org observations, if they offer a feed.
- AROME (2.5 km) as a catalog model, with a sync over France: the Pyrenees and Corsica as more boxes.
- SCAN 25 or RGE ALTI 5 m in packs, if their terms allow.
- The Pyrenees with Spain's and Andorra's services (both on EAWS: `ES-CT`, `ES-AR`, `AD`).

## Our own drawing of France (`ign-topo`)

As for Italy and Sweden: vector tiles from open data, drawn by the app (`pipeline/packs/build_ign_map.py`,
`packages/core/src/maps/france/ign-data.ts`). Asked for by the user 2026-12-21. **All of France is built and drawn**: the
mainland and Corsica.

### What it is made from

IGN's data, under Etalab's Licence Ouverte 2.0 (credit IGN), no key, one set of archives per department.

| Data                                      | What we take                                                                                                                                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BD TOPO                                   | roads, paths, signed walking routes, lifts, water (dry part of the year or not), glaciers, woods by type, buildings, huts and shelters, springs, waterfalls, crosses, avalanche fences, names |
| COURBE                                    | contour lines every 10 m (IGN has every 5 m)                                                                                                                                                  |
| OCS GE, the ground's cover                | bare ground                                                                                                                                                                                   |
| Plan IGN's vector tiles (zooms 13 and 14) | spot heights and crevasses: they are in none of the databases                                                                                                                                 |

Only what the data holds is drawn; nothing is traced from a picture or worked out. What IGN has no open data for:

- **Rock and cliffs.** IGN sells its rock drawing (SCAN 25) under terms that rule it out here. Its open data says "bare ground"
  for rock and scree alike: plain grey. OpenStreetMap's rock and cliffs were tried, and taken out again (decision L).
- **Heights with the names of summits.** The names stand beside the summit, 30 m off and more, so the nearest spot height would
  be a guess. The spot heights are drawn on their own.

**Names over the hillshade.** On steep rock the app's hillshade made names grey and hard to read. France's names, heights and
signs lie over it (`namesOver` in `papers.ts`), kept off the maps drawn above ours (swisstopo, to 2 km past the border). Seen
in the browser at the Aiguilles, the Swiss border, Pointe Percée and La Tournette. The other countries' maps are as before.

**What SCAN 25 still has and ours hasn't:** the drawn rock, and ski routes.

### Why not straight from IGN's own vector tiles

`PLAN.IGN` (`https://data.geopf.fr/tms/1.0.0/PLAN.IGN/{z}/{x}/{y}.pbf`) could be drawn with nothing to build or host, and IGN's
[limits page](https://cartes.gouv.fr/aide/fr/guides-utilisateur/utiliser-les-services-de-la-geoplateforme/limites-d-usage/)
gives no request limit for it. But it has contour lines every 40 m and no bare ground, its layers follow IGN's own drawing and
can change under us, and every map view would lean on IGN's servers.

### The set and its outline go together

The app shows another map under ours only outside our outline or where the set doesn't answer, and asks that once, by the
set's coarsest tile. So the set must hold all of its outline (`FRANCE_DRAWN`, `maps/france/outline.ts`), or the rest is white.
The outline is cut from the tiles themselves:

```bash
uv run build_ign_map.py all --border cache/france.geojson
npx tsx scripts/outlines.ts ../../pipeline/packs/cache/france.geojson fr-ign   # in packages/core
```

### What it takes

- **All of France:** 96 departments, 53.8 GB downloaded one file at a time as IGN's limit asks, about 4 hours
  (2026-12-21). 270,921 tiles, 4.61 GB. The largest is 630 kB (zoom 8); zooms 4 to 7 up to 325 kB, see "To fix".
- After the build: `pnpm tilesets:upload ign-topo` (local), `--remote` for everyone, run or approved by the maintainer. The
  set is new, so the app works before and after it: before, France shows OpenTopoMap.

### To fix (found 2026-12-21, after the first build of all of France; left for later by the user)

- **Shapes past France's border.** The builder kept a shape that crosses the border whole, so IGN's glaciers (132 km² in
  Italy and Switzerland from Haute-Savoie and Savoie), all of Lake Geneva, woods and streams lie over the neighbours' maps.
  `own()` in `build_ign_map.py` now cuts them at the border. The 22 border departments must be built again with it: their
  downloads are gone, 12.1 GB from IGN (059 002 008 055 054 057 067 068 090 025 039 001 074 073 005 004 006 066 009 031
  065 064), about an hour. Then join again and check with a zoom 11 count of what lies outside the land layer.
- **Contour lines on ice not marked, in Haute-Savoie:** about 32 km of 47,600 km, round the Bionnassay glacier and the
  Dôme du Goûter, drawn brown instead of blue. The marking gets them right when run on the finished tiles, so the cause
  is in the shapes before tiling. Rebuild 074 (it is among the border ones) and look at the shapes there.
- **Zoomed-out tiles** were up to 325 kB (zoom 6), four times Italy's: the small woods of farmland. `overview.py` now keeps
  woods from about 3 by 3 pixels (it was one). Look at Italy's and France's zooms 4 to 7 after the next join.

### Decisions

- J. **Draw France from IGN's databases** (the user, 2026-12-21: try it). The trial is done.
- L. **Only IGN's data** (the user, 2026-12-21). OpenStreetMap's rock, cliffs and summit heights were in it for a day; cliffs lay
  round flat ground by lakes. An agency's own data can be trusted, and is used wherever there is some.
- K. **How much to build:** all of France (the user, 2026-12-21; the Alps came first).
- M. **Plan IGN goes** (the user, 2026-12-21). A saved view with it opens our drawing (`RENAMED_BASEMAPS`).
