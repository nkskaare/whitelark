# Plan: offline packs from a box (map, terrain, weather and avalanche data together)

From the user (2026-12-20, `docs/PLAN-footprints.md`, decision H): an offline pack is a box the user draws on the map
and a time horizon for the weather. Only the tiles inside the box are downloaded. From the box we work out which map,
which terrain and which weather model to bundle, by their footprints. Boxes across a border are noted for later
rework.

This is step 4 of `docs/PLAN-footprints.md`; steps 1–3 (footprints, build areas, core files in parts) are its ground.

## Status

- 2026-12-20: drafted, from a read of today's packs, the conditions bundle and the tile sets, and from measurements
  (below). Decisions proposed then. Decision D departs from the user's horizon idea on the numbers:
  to be talked through.
- 2026-12-20: the user asked for a limit on the box's size, something sensible to start with and generous rather
  than tight, to be tuned later: decision I, **confirmed** with 250 MB a pack as the starting value. Open question 3
  is now that decision.
- 2026-12-20: the user on border boxes: download the box's tiles as the map shows them, whichever provider each comes
  from. Decision B says so and is **confirmed** for the map; open question 4 keeps only the weather's side.
- 2026-12-20: the user on the weather: one model per pack, chosen by the user, Auto by default; where the bounding
  box has no national map or the model has no data, that part is blank, with no special handling. Decision E
  **confirmed**; open questions 4 and 5 are settled by it.
- 2026-12-20: decision D **confirmed** by the user: packs keep the whole weather run, no horizon picker.
- 2026-12-20: decisions A, C, F, G and H **confirmed** as drafted: all decisions confirmed. Next: step 1 (the
  registry). Open: Kartverket's and basemap.at's terms for offline use (questions 1 and 2).
- 2026-12-20: **step 1 done.** The user asked for it to be agnostic of the map provider, reusing the interfaces we
  have. So:
  - Which layers draw a map tile, whole or clipped, moved from MapView into core (`mapStack.ts`). The map online and
    packs now ask the same rule.
  - A provider's PMTiles archive is a third kind of `TileSource` (`pmtiles`), read by range in `tileFetch.ts`.
  - A map may name where packs read it (`packTiles`: swisstopo's archives, colour and grey). `packable` now follows
    the terms: BEV yes; OpenTopoMap and Esri no.
  - `packs.ts`: `planPack(box, {basemap, detail, model})` gives the maps (with credits), the blank share and where,
    the terrain, the one weather model (Auto at the centre) and its blank share, and the bytes against the limit.
    `fittingDetail` gives the finest detail that fits.
  - Tested over Hemsedal, Davos, Innsbruck, the Rätikon (Swiss–Austrian border: no gap) and the Ötztal (Italy blank).
    In the browser, the online map draws as before at the Rätikon, and a swisstopo tile comes out of its archive.
  - **Found:** tiles as the servers send them are 2–5× bigger than today's prebuilt WebP packs (Kartverket's PNG about
    60 KB at z14, AWS's terrain about 100 KB). A Hemsedal pack is about 83 MB at Detailed, against 22 MB prebuilt. So
    the terrain stops at z12 (its data is about 30 m; finer zooms only blow it up), and step 2 should re-encode map
    tiles on the device. Until then the limit allows smaller boxes than decision I's table: see the table there.
  - Along Austria's borders, the last 1.5 km of Austria is blank in a pack: online, OpenTopoMap shows there.
  - Next: step 2, building on the device.
- 2026-12-20: **step 2 done** (`apps/app/src/data/packBuild.ts`, no button yet).
  - `buildBoxPack(request)` fetches each map tile's layers through the same fetcher as the map. It draws them into
    one image, clipped at footprints and greyed as in the stack, and re-encodes it: WebP where the browser writes it,
    else JPEG, or PNG for a tile with a see-through part (Safari). Terrain tiles are kept as sent.
  - Tiles go to OPFS in batches of 128, each its own file, with a journal. A stopped build resumes where the journal
    ends (`unfinishedBuilds`). At the end the batches are joined behind a PMTiles head (core's `encodeArchiveHead`)
    into the `topo` and `dem` archives and a manifest, so packStore lists and opens it like any pack.
  - Checked in the browser:
    - **Hemsedal at Standard:** stopped after the first batch, resumed, and finished: 573 map tiles (zoom 8–14, as
      the prebuilt pack) and 57 terrain tiles. Map 7.8 MB (prebuilt 6.25 MB), terrain 6.6 MB; about 20 s with a
      warm cache, 90 s cold. It opens in pack mode, with the map and relief from the pack.
    - **A Rätikon box across the Swiss–Austrian border:** swisstopo from its archive, BEV and basemap.at; the border
      looks as it does online.
  - Size estimates (`packs.ts`) now use stored sizes (JPEG, a little above WebP), measured by re-encoding sample
    tiles. In Norway a pack is about 2.5 / 3.8 / 6 MB per 100 km² (Overview, Standard, Detailed), so 250 MB holds
    about 110 × 110 km as an overview or 65 × 65 km at Detailed. Decision I's table holds roughly; the terrain
    (about 100 KB a tile, kept as PNG) is now the biggest part of an overview.
  - Next: step 3, weather in the pack.
- 2026-12-20: **step 3 done** (`apps/app/src/data/packWeather.ts`, `packConditions` in core).
  - A pack keeps the conditions as the files the app reads online, at the same paths under the conditions API. It
    also keeps a manifest cut down to the pack: its one model (the user's, or Auto at the box's centre among the
    models built), the aloft model, the daily products built over the box, and the core parts whose box meets it,
    each "built" over the box only. So step 4 can answer the app's reads from the pack with the hooks unchanged.
  - Files are kept packed (gzip) in `<id>.conditions/`.
  - `buildBoxPack` fetches them after the map. `updatePackWeather` fetches the latest run: files already held are
    kept, the manifest is written last, files it no longer lists go after. Removing a pack removes the folder.
  - Checked in the browser against the local stack:
    - **Hemsedal:** MET Nordic's latest run (104 hours, to 23 December), ECMWF's wind aloft, seNorge, MET Nordic
      daily, UV, and the core files. 80 files, 3.5 MB. A tile reads back with all its hours.
    - **Update weather** with no new run fetched nothing, in 67 ms.
  - The local stack's builder is older (one core file per country, no box), so a pack takes all four: the fallback
    `coresNear` already has for such builders.
  - Not checked: an update that brings a new run and removes the old one's files (the same code path as a first
    fetch, then the removal).
  - Next: step 4, pack mode reads the pack.
- 2026-12-20: the user: **no stations in packs.** They tell what is measured now, and a pack's data is stale when it
  is used: a pack holds the map and the forecasts. Taken out of step 3 (it had fetched the stations in the box with
  their last 72 hours); decision F updated. Step 4: pack mode shows no stations.
- 2026-12-20: **step 4 done** (`setPackConditions` in `apps/app/src/data/conditions.ts`, `packConditionsReader` in
  `data/packWeather.ts`).
  - With a pack open that has conditions, every read of the conditions API answers from the pack's files, at the
    same paths: the manifest, weather and daily tiles, wind aloft and the core parts. The hooks are unchanged; their
    switches are on in pack mode when the pack has weather.
  - The point card's cells are cut out of the pack's tiles on the device, by core's `cellsFor` (what the Worker runs
    for `/cells`).
  - The model picker offers only the pack's model. Stations are hidden.
  - Checked in the browser (Hemsedal box at Standard, built again with weather, 17 s): in pack mode the temperature
    layer and wind arrows draw from the pack, a tapped point's card has the pack's weather, and no request goes to
    `/api`.
  - The area's bundle still loads in pack mode underneath (the time range and avalanche text fall back to it where
    the pack has nothing); dropping it is for later, as decision G says. Prebuilt packs (no `weather`) behave as
    before.
  - Next: step 5, the box picker.
- 2026-12-20: **step 5 done** (`apps/app/src/OfflinePanel.tsx`, `map/packBox.ts`).
  - "New offline area" in the offline panel draws a box over the part of the map in sight (beside the side panel,
    above the time slider), with a handle at each corner and one in the middle to move it; the world outside is
    dimmed. On a phone the panel folds away while the box is drawn; reopen it to download.
  - The panel shows, before anything is downloaded: the size at each detail level (planPack, counting stopped past
    the limit) with "too big" past 250 MB, the forecast model (Auto, or one built), the maps' and terrain's credits,
    and the share of the box with no offline map or no forecast. Sizes in MiB, as the limit.
  - Download builds the pack with a progress bar and Stop; a stopped build is listed with Continue. Installed packs
    show the forecast's model and reach, with Update weather.
  - Decision A: the prebuilt packs are no longer offered (`available` and `install` are gone from `packStore.ts`); a
    pack already installed still opens and can be deleted. `pipeline/packs/build_pack.py` went in a cleanup
    of its own (the folder also cuts BEV's tile set); any hosted `data/packs/` copy can be deleted.
  - Checked in the browser:
    - **Hemsedal:** the sizes follow a dragged corner (Standard 19 → 9.9 MB).
    - **A box over the Bernina** (swisstopo, BEV, basemap.at; 17 % blank, in Italy) built in 11 s, 5.3 MB against an
      estimate of 5.8, with ICON-CH's forecast. Opened offline: the map, the Bernina avalanche forecast and the
      weather from the pack, no network request.
    - **Stop at 108 of 941 map tiles, then Continue:** picked up where it ended, done in 21 s.
    - **A box too big:** every level "too big", no download.
    - **Phone:** the panel folds, the box is drawn in sight with its layers on top. A box made while the map was still
      loading crashed the app; fixed (the layers wait for the style).
  - Not checked: a phone build (iOS); Kartverket's tiles reach into Sweden, so a box there is not counted blank (the
    pack keeps what the map shows, decision B).
  - Status: steps 1–5 done.
- 2026-12-20: **the prebuilt packs' builder is gone** (the user): `pipeline/packs/build_pack.py` removed. The folder
  keeps `build_bev_map.py` (the `bev-oek` tile set) and its name for now. Packs installed from it still open.

- 2026-12-28: **a map is no longer flattened into one picture** (`docs/PLAN-offline-vector.md`): each map in the box has an
  archive of its own (`<id>.map-<map>.pmtiles`), our vector maps too. Decision B's "layers flattened into one tile" and
  "What a pack holds" below describe packs made before that.

- 2027-01-01: **the fixed area's bundle of decision G is gone** (`docs/PLAN-drop-bundle.md`). A pack without weather shows
  the map only.

## What exists

| What                  | Where                                                                 | How it works                                                                                                                                                                                                                                                                                                      |
| --------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Map and terrain packs | `pipeline/packs/build_pack.py`, `apps/app/public/packs/`              | Built ahead by the maintainer, per named area (Hemsedal, Davos), with `--country no` or `ch`: Kartverket's tiles and DTM 10 m, or swisstopo's map (range reads from its 78 GB PMTiles file) and swissALTI3D. Two PMTiles files (topo, dem) and a manifest; detail levels are prefixes of the files (`zoomBytes`). |
| Installing a pack     | `apps/app/src/data/packStore.ts` (`opfsPackStore`), `ui/OfflinePanel` | The app downloads a prefix of each file by range request into OPFS. Pack mode: the map and terrain come from OPFS, nothing goes to the network.                                                                                                                                                                   |
| Weather offline       | `services/ingest`, `data/bundleStore.ts` (`cacheApiBundleStore`)      | One fixed area's bundle (Jotunheimen – Hemsedal: points, daily grids, the core file), in the Cache API, in parts the user can leave out. It answers offline **and in pack mode, wherever the pack is**: a Davos pack shows Norway's weather.                                                                      |
| Weather online        | `data/conditions.ts`                                                  | Tiles from the Worker, one file per model run, layer group (temperature, wind, …) and tile, all of the run's hours in it. `cachedFetch` keeps them in the Cache API, but nothing says which tiles a trip needs.                                                                                                   |
| Avalanche data        | `docs/PLAN-footprints.md`, step 3                                     | Core files per part with a box: a pack can take the parts that meet its box.                                                                                                                                                                                                                                      |
| Map footprints        | `packages/core/src/basemaps.ts`, `shapes.ts`                          | Auto stacks: each national map inside its footprint, OpenTopoMap under them. `packable` says whether a map may go in a pack.                                                                                                                                                                                      |

## Measured (2026-12-20)

- **Weather is small.** One tile file of one layer group, as sent (gzip): about 25 KB for MET Nordic at level 0
  (1 km cells, 16 × 16), with all 104 times of a run (hourly for 3 days, then 3-hourly to 7 days). A box like
  Hemsedal's (25 × 20 km) is 6 tiles at level 0: all five groups at the finest level about 1.2 MB, plus one tile per
  coarser level (the map zoomed out) about 0.2 MB each. ICON-CH over a Davos box: about 1 MB. ECMWF (level 3 only):
  about 0.4 MB. **The map is 13–22 MB for the same box** (`pipeline/packs/README.md`). So the weather's length
  changes a pack's size by a few hundred KB at most.
- **Every source we'd cut from answers a browser** (`Access-Control-Allow-Origin: *`): Kartverket's tiles (cache
  4 days), AWS's terrain tiles, and swisstopo's PMTiles file **with range requests** (206, `Range` allowed). So a
  device can read swisstopo's map the way swisstopo's terms ask for offline use (the download service, not the WMTS),
  without a server of ours in between.
- Core already writes PMTiles (`packages/core/src/pmtiles.ts`, `encodeArchiveHead`; the builder's archives), so a
  device can write a pack in the format packs use today.

## Decisions (confirmed 2026-12-20)

- A. **The device builds the pack.** (confirmed 2026-12-20) The app reads the box's tiles from each source and writes the pack's PMTiles in
  OPFS; no pack is built or stored on our servers. It costs our servers nothing (self-hosters too), any box works, and
  the sources' own terms decide what can go in. The maintainer's prebuilt packs (Hemsedal, Davos) stay until box
  packs do as well (decision F), then go.
- B. **The map: the tiles the map shows in the box, whoever draws them** (confirmed 2026-12-20). A pack is the box's
  tiles as Auto draws them online, so **a border box needs no rule of its own**: each tile is made as the map makes
  it, from the maps whose footprints meet it, each clipped to its footprint (the same mask, `map/tileMask.ts`,
  swisstopo over the first 5 km of Austria as online), and the layers flattened into one tile. Which provider a tile
  came from doesn't matter to the pack; the pack's credits list every provider in it. One map file, so pack mode
  draws one layer. How each is read, a new field per map in `basemaps.ts`, `offline`:
  - `tiles`: tile by tile from the provider (Kartverket; basemap.at if its terms allow, question 2);
  - `pmtiles: <url>`: by range from the provider's own archive (swisstopo, as its terms ask);
  - `tileset`: from our own tile sets (BEV, `/api/tilesets/bev-oek`);
  - none: not in packs (OpenTopoMap: its terms forbid bulk downloads; Esri's imagery).
    **Where no packable map covers part of the box, that part is blank**, as pack mode is past a pack's edge today;
    the box picker says so before download ("no offline map for France: blank there").
- C. **The terrain: the finest open terrain whose footprint covers the box; for now the global one** (confirmed 2026-12-20) (AWS Terrarium,
  about 30 m, the same as online). Kartverket's 10 m and swissALTI3D come in when they are tile sets of ours
  (`docs/ROADMAP.md`, "Our own terrain tiles"): cut on a device, both need a server (a WCS, GeoTIFFs). Until then a box
  pack's slopes are as online, coarser than the prebuilt packs'.
- D. **The weather: the whole run, not a chosen horizon** (confirmed 2026-12-20). Measured above, the horizon would save a few hundred KB of
  a 15–25 MB pack, and a pack holds the run as the builder made it (the tiles measured hold 7 days). So no
  horizon picker: the pack panel says how far its weather reaches ("weather to Fri 26") and offers **Update weather**
  when online (the weather alone, about 1–2 MB, a new run).
- E. **Which weather: one model per pack, Auto by default** (confirmed 2026-12-20). The user may pick any one model
  for the pack, as in the model picker online; Auto is the model Auto picks at the bounding box's centre
  (`pick('weather', centre)`). The pack holds that model's tiles for the bounding box: every layer group at its
  finest level and one tile per coarser level; the same for the aloft model (wind aloft), and the daily products
  whose footprints meet the box (seNorge, SNOWGRID, the day's UV). **No special handling anywhere**: where the
  model has no data in the box (past ICON-CH's or MET Nordic's edge, at sea), that part has no weather, as a part
  with no national map has no map (decision B). One rule for everything: download the bounding box's tiles; what
  isn't there is blank.
- F. **Avalanche by box, no stations** (confirmed 2026-12-20; stations dropped the same day). The core parts whose
  box meets the pack's box (`coresNear` with no margin). No weather stations: what they measured is stale by the time
  a pack is used; a pack holds the map and the forecasts. Updated with the weather.
- G. **Pack mode reads everything from the pack.** (confirmed 2026-12-20) Weather tiles, daily tiles and core parts come from the
  pack's files in OPFS, behind the same hooks (`useWeatherInView`, `useCore`, …): a source per hook, online or pack.
  The fixed area's bundle (`services/ingest`, `cacheApiBundleStore`) is no longer what answers in pack mode; it stays
  as the offline fallback outside packs until a later plan drops it.
- H. **Drawing the box.** (confirmed 2026-12-20) "New offline area" in the offline panel: the map's view is the box to start with, with
  handles to change it; the panel shows the maps and terrain the box gets, the weather model (Auto, or one picked), its size at each detail level (from
  the tile counts, before download), and the countries without an offline map. Detail levels as today (Overview,
  Standard, Detailed). A box is limited in size (decision I). It also shows which part of the box will be
  blank: no offline map, or no data from the chosen model.

- I. **A box has a limit, by the pack's size** (confirmed 2026-12-20; the number is a start, to tune). The limit is on the pack's estimated size, not the box's area, since
  the size depends on the detail level: **at most 250 MB a pack**. From today's packs (Hemsedal, about 490 km²:
  Overview 5 MB, Standard 13 MB, Detailed 22 MB), that is about:

  | Detail   | MB per 100 km² | Largest box | For example                     |
  | -------- | -------------- | ----------- | ------------------------------- |
  | Overview | ~1             | ~20 000 km² | Jotunheimen to Hemsedal, whole  |
  | Standard | ~2.7           | ~9 000 km²  | 95 × 95 km                      |
  | Detailed | ~4.5           | ~5 000 km²  | 70 × 70 km: a long ski traverse |

  Measured in step 1, with tiles as the servers send them (`planPack`, not yet re-encoded), the limit allows less. At
  61° N (Kartverket's PNG): Overview ~5 MB per 100 km² (~5 000 km², 70 × 70 km), Standard ~10 (~2 500 km², 50 × 50
  km), Detailed ~17 (~1 500 km², 38 × 38 km). In the Alps (47° N: swisstopo, BEV; a tile covers more ground): ~2, ~3
  and ~8 MB per 100 km². Re-encoding on the device (step 2) should bring these near the table's.

  While drawing, the panel shows the estimate (tiles counted at each zoom, times the bytes per tile measured for each
  map: national maps differ) and stops the box growing past the limit at the chosen detail, offering a lower one.
  Also checked against the device's free space (`navigator.storage.estimate`) before download. The limit is one
  setting in core, so it can change once we know real packs' sizes; it also keeps each pack's load on the map
  providers moderate (question 1).

## What a pack holds

In the OPFS folder `packs`, per pack (as built in steps 2 and 3): `<id>.topo.pmtiles` (the map, each tile as the map
shows it, WebP or JPEG/PNG), `<id>.dem.pmtiles` (terrain, PNG), the folder `<id>.conditions/` (the conditions files at
their paths under the conditions API, packed, and a manifest cut down to the pack), and `<id>.pack.json`: the box,
detail level, credits, zooms, and the weather's model, run, reach and when it was fetched.

## Steps

1. **The registry**: `offline` per map; which maps, terrain and model a box gets, and its size per detail level (pure,
   in core, tested over boxes in Norway, Switzerland, Austria and across their borders).
2. **Building on the device**: read the box's tiles (tiles, PMTiles by range, our tile sets), clip at footprints,
   write `map.pmtiles` and `dem.pmtiles`; resumable, with progress. Checked against a prebuilt pack of the same box
   (Hemsedal: the same map tiles).
3. **Weather in the pack**: the model's tiles, daily tiles and core parts into the pack (no stations); Update weather.
4. **Pack mode reads the pack** (decision G), the area's bundle no longer answering there.
5. **The box picker** in the offline panel (decision H). Then the prebuilt packs go (decision A).

Each step: tests, the browser (a box at Hemsedal, Davos, Innsbruck, and one across the Swiss–Austrian border), the
app's README, a release note from step 5 on, this status.

## Open questions

1. **Kartverket's terms for offline use by many devices.** Its tiles are CC BY 4.0 and cacheable, but each pack is now
   downloaded by each device rather than built once. Is a fair-use limit or a note to them needed?
2. **basemap.at for offline**: are its terms fine with tiles kept on a device? If not, Austria's pack map is BEV only
   (our tile set, to zoom 15).
3. **The size limit's number** (decision I): 250 MB to start; tune it from real packs' sizes and phones' space.
4. ~~Border boxes~~: settled (decisions B and E): the bounding box's tiles, blank where a map or the model has none.
5. ~~A global model as a fallback~~: settled (decision E): one model, no fallback.

## Later

- A forecast-length picker (2, 5 or 7 days) that trims the hours kept, if packs' sizes call for it (decision D:
  the whole run for now).
- Our own terrain tile sets (Kartverket 10 m, swissALTI3D, BEV's 10 m), so packs get fine terrain again.
- Satellite in packs (`basemap-ortho`, swisstopo's imagery) as a second map file.
- A pack that updates its weather by itself when the phone is online (background fetch on iOS).
