# Our tile sets (`pipeline/packs`)

Builds the map tile sets we host ourselves, where a provider has no tiles to read (`docs/PLAN-tilesets.md`). Python, run
with [uv](https://docs.astral.sh/uv/).

Offline packs are no longer built here: the app builds a pack of any box on the device (`apps/app/src/data/packBuild.ts`,
`docs/PLAN-packs.md`). The folder keeps its name for now.

## Austria's national map (`bev-oek`)

```bash
uv run build_bev_map.py                                   # all of Austria: ≈ 40 GB downloaded once, kept in cache/bev/
uv run build_bev_map.py --bbox 11.2 47.15 11.6 47.35      # a try around Innsbruck: one sheet, ≈ 1 min
```

One PMTiles file, `cache/bev-oek.pmtiles`, the prebuilt tile set `bev-oek` (`docs/PLAN-tilesets.md`).
`pnpm tilesets:upload bev-oek` puts it in the local bucket, where the local Worker serves it; `--remote` in the remote
one, for everyone (`services/edge/README.md`). To see the hosted copy without building it, point the local stack at the
remote bucket (`infra/README.md`, "Reading production data"). From BEV's free maps (CC BY 4.0, found through BEV's
catalogue, newest edition of each sheet): the 1:250 000 (KM250-R) for zooms 8–12, the 1:50 000 (KM50-R, the ÖK 50) for 13–15. Zoom 15 is
warped from KM50-R's 63 sheets (2.5 m), the zooms above from the ones below. Shrunk to zoom 12 the 1:50 000's text is
unreadable, hence the 1:250 000 there. WebP with transparency, so the map under it shows past BEV's sheets. The
downloads and the file stay in `cache/` (git-ignored). Run it again when BEV publishes new sheets, then upload it.

## Austria's topo map (`bev-topo-14`)

```bash
uv run build_bev_topo.py                                  # all of Austria: about 1.5 GB downloaded once
uv run build_bev_topo.py --bbox 11.2 47.15 11.6 47.35     # a try around Innsbruck (downloads the same)
```

Vector tiles, zooms 4–14, in `cache/bev-topo-14.pmtiles`, from BEV's open data (CC BY 4.0): the 1:500 000 (KM500-V) for
zooms 4–8, the 1:250 000 (KM250-V) for 9–12, and for 13–14 the landscape model (DLM: roads, paths, water, glaciers,
lifts, huts, buildings, summit crosses, avalanche barriers, springs, names) with the 1:50 000's contour lines and
forest (KM50-V). The downloads are about 5.4 GB, and about 1 GB of Land Cover is read over the network. The app draws it as Italy's; its map file is `packages/core/src/maps/austria/bev-topo.ts`,
the reasons are in `docs/PLAN-austria.md`. `bev-oek` is only for offline packs, and for when this set can't be reached.
`--border cache/austria.geojson` writes only Austria's border, for the app's outline (`packages/core/scripts/outlines.ts`).
For a new edition from BEV, change its date in `sources/bev.py`. Upload it as any tile set.
Zooms 13 and 14 are built in blocks that are kept (`cache/bev-topo/blocks/`), so a run that stopped goes on where it was:
**run it with `--again` after a new edition or a change to the script**, or the old blocks stay.

## Italy's topo map (`igmi-topo`)

```bash
uv run build_igmi_map.py all     # Italy: 107 provinces, about 17 GB downloaded once, an hour or so
uv run build_igmi_map.py AO BZ   # or some of them
```

Vector tiles from IGMI's national database (DBSN, ODbL 1.0), zooms 8–14, and 4–7 made from those (`overview.py`), in
`cache/igmi-topo.pmtiles`. Each
province is built on its own (`cache/igmi-parts/`) and then joined; a stopped run goes on where it was. The app draws
them itself (`apps/app/src/map/vector/`); its map file is `packages/core/src/maps/italy/igmi-data.ts`, the plan
`docs/PLAN-italy-map.md`. Upload it as any tile set.

## Sweden's topo map (`lantmateriet-topo`)

```bash
uv run build_lantmateriet_map.py                            # Sweden: an hour or so
uv run build_lantmateriet_map.py --bbox 17.8 67.6 19.4 68.5 # Kebnekaise and Abisko: 2 minutes
```

Vector tiles from Lantmäteriet's Topografi 10 (CC BY 4.0), zooms 11–14, and its coarser Topografi 250 (8–10) and 1M
(4–7), both CC0 (`lantmateriet_overview.py`), in `cache/lantmateriet-topo.pmtiles`. The data
is ordered by hand with a free account (the script's header says how) and put in `cache/lantmateriet/`, which needs about
45 GB. Built in blocks that are kept (`--again` makes them anew). The app draws it as Italy's; its map file is
`packages/core/src/maps/sweden/lantmateriet.ts`, the plan `docs/PLAN-sweden-map.md`.

## Norway's topo map (`kartverket-n50`)

```bash
uv run kartverket_overview.py                              # zooms 4 to 10 of all of Norway: 0.4 GB downloaded, some minutes
uv run build_kartverket_map.py                             # all of it: 4 GB downloaded, 79 GB of terrain read, some hours (over an hour from kept lines)
uv run build_kartverket_map.py --bbox 8.2 61.5 8.6 61.7    # a try: only the blocks that touch a box
```

Vector tiles from Kartverket's open data (CC BY 4.0), in `cache/kartverket-n50.pmtiles`: zooms 4–10 from N1000, N500 and
N250, and zooms 11–14 from N50, contour lines every 5 m made from the 1 m terrain model (DTM1, read at 4 m, which its
files hold too), and marked winter routes. The app draws it as Italy's; its map file is
`packages/core/src/maps/norway/kartverket-data.ts`. It is the map of Norway in Auto.

The terrain is never on disk: each square is
read into memory and made into contour lines, kept in `cache/kartverket/lines/` (3.2 GB). The map is made in blocks, kept in
`cache/kartverket/blocks/`: a run that stopped goes on where it was. For new N50 data, delete the blocks and
`cache/kartverket/national/`, and keep the lines. How and why: `docs/PLAN-norway-map.md`.

## The border of a set (`border.py`)

```bash
uv run border.py igmi-topo IT-IGMI cache/italy.geojson            # half a minute each, from the local Worker's tiles
uv run border.py lantmateriet-topo SE-LM cache/sweden.geojson
uv run border.py kartverket-n50 NO-KV cache/norway.geojson
```

The app shows no other map inside a set's outline, so the outline is cut from the set's own ground. Run it again when a
new build moves the border, then `packages/core/scripts/outlines.ts` (its header has the commands).

## Switzerland (`swisstopo-topo`)

```bash
uv run build_swisstopo_map.py --bbox 7.64 45.95 7.78 46.02   # a try: Zermatt, tile by tile from swisstopo's server
uv run build_swisstopo_map.py --fetch                        # all of it: 2.5 GB downloaded once
```

Goes through swisstopo's own vector tiles one by one (`docs/PLAN-switzerland-map.md`), zooms 4 to 14.

## Drawn rock, a trial (`rock-<area>`)

```bash
uv run build_rock.py aravis                # a try, 10 x 8 km: 0.5 GB of heights, 4 minutes to fetch and 4 to draw
uv run build_rock.py haute-savoie --tidy   # a department: 15 GB of heights, some hours
uv run build_rock.py kalkkoegel            # Austria, 10 x 8 km; so is reisskofel
uv run build_rock.py hurrungane            # Jotunheimen, 10 x 8 km; so is galdhopiggen
uv run compare_rock.py --picture           # our drawing beside swisstopo's own rock: 0.3 GB of heights
```

Rock in the Swiss manner from LiDAR heights, after an ETH thesis and swisstopo's drawing rules, zooms 13 and 14, in `cache/rock-<area>.pmtiles`.
`--tidy` deletes the heights as they are drawn. The strokes are kept in `cache/rock/ink/<area>/`, so a run that stopped goes on
where it was; `--again` draws them anew. **Where rock may lie** (bare ground, no glaciers, no forest) is a list in `rock_masks.py`, used when the tiles are
cut: change it and run the builder again, which takes minutes. The areas and the heights come from `sources/` (below). How and why:
`docs/PLAN-rock.md`. The local Worker keeps old tiles, also after a restart when run with `wrangler dev`: move
`services/edge/.wrangler/state/v3/cache` away to see a new build.

## The agencies' data (`sources/`)

What a builder needs from a mapping agency, asked for without naming one: `areas(Feature.GLACIER, "FR-74", crs)` gives
a region's glaciers, `heights("FR-74")` its height service. Regions go by their ISO 3166-2 code. `base.py` says what can be
asked, and each agency answers in a file of its own (`ign.py` France, `igmi.py` Italy, `kartverket.py` Norway,
`bev.py` Austria, `swisstopo.py` Switzerland's heights). A feature an
agency hasn't mapped gives `None`. Only `build_rock.py` asks this way so far.

The same files hold what the map builders need of an agency: its addresses, downloads, files, grid and the codes both use.
Sweden (`lantmateriet.py`) and Austria (`bev.py`) have only that part yet.

## What the map builders share

| File              | What                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------ |
| `inputs.py`       | A file downloaded once; a table read as one of our layers                            |
| `regions.py`      | A country built region by region, where its data comes so (Italy, France)            |
| `blocks.py`       | A country built block by block, where its data comes whole (Sweden, Austria, Norway) |
| `vector_tiles.py` | Shapes simplified, cut into tiles, written and joined                                |
| `overview.py`     | Zooms 4 to 7 made from zoom 8, where the agency has no coarser data (Italy, France)  |
| `compare.py`      | Are two tile sets the same map?                                                      |

**After a change that should change no map,** build a small area before and after and compare. The builders give the same
bytes each time from the same data.

```bash
uv run compare.py before.pmtiles after.pmtiles
```

## Adding a country

1. `sources/<agency>.py`: its addresses, downloads, files, grid and codes. If it has mapped bare ground or glaciers, let it
   answer `areas` and add its line in `sources/__init__.py`: then rock can be drawn there.
2. `build_<agency>_map.py`: the `Layer` tables, which say what our map shows and from which zoom, and what is special to the
   country. It goes through the country by region (as `build_igmi_map.py`) or by block (as `build_lantmateriet_map.py`).
3. Try one region, and see "Learned building them" below. Which maps to choose: AGENTS.md, "Choosing a country's base map".

## France's topo map (`ign-topo`)

```bash
uv run build_ign_map.py 074           # a try: Haute-Savoie, 0.7 GB downloaded, 4 minutes
uv run build_ign_map.py all --tidy    # France: 96 departments, 53.8 GB downloaded, about 4 hours
uv run build_ign_map.py all --border cache/france.geojson   # only its outline
```

Vector tiles from IGN's open databases (BD TOPO, contour lines, OCS GE; Licence Ouverte 2.0), zooms 8–14, and 4–7 made from
those, in `cache/ign-topo.pmtiles`. Each department is built on its own (`cache/ign-parts/`) and then joined; `--tidy`
deletes its downloads when it is built, and a run that stopped goes on with the departments that are left. The app
draws it as Italy's; its map file is `packages/core/src/maps/france/ign-data.ts`, the plan `docs/PLAN-france.md`.
**Upload it only with all of France in it:** the app shows no other map inside its outline (`FRANCE_DRAWN`,
`packages/core/scripts/outlines.ts`), so the departments left out would be white.

## Learned building them (2026-12-21)

- **Try one region first** (Haute-Savoie, Aosta Valley), look at it in the browser beside the paper map, then build the
  country. A country takes hours, so a fault found late costs a rebuild.
- **Check the built tiles with a script, not by eye:** contour lines marked as ice or rock where there is none (or the
  other way round), shapes past the border, the largest tile at each zoom. GEOS now and then put part of a cut line on
  the wrong side: `mark()` in `regions.py` cuts on a 1 cm grid and stops the build if a line loses length.
- **A region's data has its own faults:** a table it lacks (cable cars in flat country), shapes that can't be read,
  contour lines of one point. The builder names them in its log and goes on; a region that fails keeps no part, and the
  next run builds only those.
- **Cut every shape at the country's border,** not only the contour lines: IGN's glaciers and lakes reach into Italy
  and Switzerland (`docs/PLAN-france.md`, "To fix").
- **Zoomed out, leave out the specks:** France's farmland woods made zoom 6 tiles of 325 kB. `overview.py` keeps woods
  from about 3 by 3 pixels.
- **Signs before spot heights** where the data is full of heights (Italy's `signsFirst`), or springs and waterfalls are
  crowded out.
- **Don't keep the downloads** (`--tidy`): they can be fetched again, and a country is tens of GB. Ask before a download
  over 1 GB, and before any upload to the live bucket.
