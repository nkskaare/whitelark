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

## Detail levels

For Hemsedal (25 × 20 km):

| Detail | Map down to | Terrain | Size |
|---|---|---|---|
| Overview | ~1:70 000 (z13) | ~20 m (z12) | 5 MB |
| Standard | ~1:35 000 (z14) | 10 m (z13) | 13 MB |
| Detailed | ~1:17 000 (z15) | 10 m (z13) | 22 MB |

Tiles are stored zoom by zoom, so a lower detail level is just the first part of the file: the app downloads it with
an HTTP range request (the manifest's `zoomBytes`). Zipping gains nothing, since WebP is already compressed. In pack
mode the map, 3D terrain, slope and danger come from the browser's OPFS and make no network requests.
