# Offline packs (`pipeline/packs`)

Builds an area's map and terrain as files the app downloads and uses with no network. Python, run with
[uv](https://docs.astral.sh/uv/).

```bash
uv run build_pack.py hemsedal "Hemsedal" 8.30 60.80 8.75 60.98                # ≈ 3 min first time, 22 MB
uv run build_pack.py davos "Davos" 9.70 46.70 9.95 46.88 --country ch        # ≈ 13 min first time, 27 MB
```

Arguments: id, name, then the box as west south east north. It writes `apps/app/public/packs/`: one PMTiles file per
layer (topo and elevation, as WebP) and a manifest. In the app, open **Offline areas**, pick a detail level, then
**Download → Use offline map**.

## Sources

- **Norway:** Kartverket's topo tiles, and its DTM 10 m for the terrain (to z13; the global set at z8–11).
- **Switzerland:** swisstopo's national map, from the one PMTiles file in their download service (78 GB): the builder
  reads only the area's tiles by range requests, as swisstopo's terms ask for offline use. Terrain from swissALTI3D
  (swisstopo's STAC API, read at 4 m) to z14, about 6 m. swisstopo's map has its own relief, so these packs say
  `hillshade: false`. The manifest carries each file's credit (`attribution`).

## Austria's national map, a prebuilt tile set

```bash
uv run build_bev_map.py                                   # all of Austria: ≈ 40 GB downloaded once, kept in cache/bev/
uv run build_bev_map.py --bbox 11.2 47.15 11.6 47.35      # a try around Innsbruck: one sheet, ≈ 1 min
```

Not a pack: one PMTiles file, `cache/bev-oek.pmtiles`, the prebuilt tile set `bev-oek` (`docs/PLAN-tilesets.md`).
`pnpm tilesets:upload bev-oek` puts it in the local bucket, where the local Worker serves it; `--remote` in the remote
one, for everyone (`services/edge/README.md`). To see the hosted copy without building it, point the local stack at the
remote bucket (`infra/README.md`, "Reading production data"). From BEV's free maps (CC BY 4.0, found through BEV's
catalogue, newest edition of each sheet): the 1:250 000 (KM250-R) for zooms 8–12, the 1:50 000 (KM50-R, the ÖK 50) for 13–15. Zoom 15 is
warped from KM50-R's 63 sheets (2.5 m), the zooms above from the ones below. Shrunk to zoom 12 the 1:50 000's text is
unreadable, hence the 1:250 000 there. WebP with transparency, so the map under it shows past BEV's sheets. The
downloads and the file stay in `cache/` (git-ignored). Run it again when BEV publishes new sheets, then upload it.

## Detail levels

For Hemsedal (25 × 20 km):

| Detail   | Map down to     | Terrain     | Size  |
| -------- | --------------- | ----------- | ----- |
| Overview | ~1:70 000 (z13) | ~20 m (z12) | 5 MB  |
| Standard | ~1:35 000 (z14) | 10 m (z13)  | 13 MB |
| Detailed | ~1:17 000 (z15) | 10 m (z13)  | 22 MB |

Tiles are stored zoom by zoom, so a lower detail level is just the first part of the file: the app downloads it with
an HTTP range request (the manifest's `zoomBytes`). Zipping gains nothing, since WebP is already compressed. In pack
mode the map, 3D terrain, slope and danger come from the browser's OPFS and make no network requests.
