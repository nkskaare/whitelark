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

## Austria's topo map, zoomed out (`bev-topo`)

```bash
uv run build_bev_topo.py                                  # all of Austria: 300 MB downloaded once, then a minute
uv run build_bev_topo.py --bbox 11.2 47.15 11.6 47.35     # a try around Innsbruck
```

Vector tiles from the data behind BEV's coarser maps (CC BY 4.0): the 1:500 000 (KM500-V) for zooms 4–8, the 1:250 000
(KM250-V) for 9–12, in `cache/bev-topo.pmtiles` (29 MB). Drawn over `bev-oek` to zoom 12.3, because a picture's text
shrinks with the map; from there BEV's 1:50 000 shows. The app draws it as Italy's; its map file is
`packages/core/src/maps/austria/bev-topo.ts`, the reasons are in `docs/PLAN-austria.md`. For a new edition from BEV,
change `EDITION` in the script. Upload it as any tile set.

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
`packages/core/src/maps/sweden/lantmateriet.ts`, the plan `docs/PLAN-sweden-map.md`. What the vector builders share is in
`vector_tiles.py`.
