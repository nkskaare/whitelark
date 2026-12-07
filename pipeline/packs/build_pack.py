"""Build an offline area pack: two PMTiles files the app can read from local storage.

  <id>.topo.pmtiles     Kartverket topo raster, z8–15, lossy WebP
  <id>.dem.pmtiles      Terrarium-encoded elevation, lossless WebP (lossy would corrupt heights). z8–11 from the global AWS Terrarium set,
                        z12–14 from Kartverket's 10 m DTM (much better slopes)
  <id>.pack.json        Manifest the app reads first

Usage:
  uv run build_pack.py hemsedal "Hemsedal" 8.30 60.80 8.75 60.98
"""

from __future__ import annotations

import argparse
import io
import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path

import mercantile
import numpy as np
import rasterio
import requests
from PIL import Image
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from pmtiles.tile import deserialize_header
from pyproj import Transformer
from rasterio.merge import merge
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject

UA = {"User-Agent": "snowy-poc/0.1 (local prototype)"}
TOPO_URL = "https://cache.kartverket.no/v1/wmts/1.0.0/topo/default/webmercator/{z}/{y}/{x}.png"
TERRARIUM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
WCS_URL = (
    "https://wcs.geonorge.no/skwms1/wcs.hoyde-dtm-nhm-25833?service=WCS&request=GetCoverage"
    "&version=1.0.0&coverage=nhm_dtm_topo_25833&crs=EPSG:25833&format=GeoTIFF"
    "&bbox={x0},{y0},{x1},{y1}&width={w}&height={h}"
)

HERE = Path(__file__).parent
CACHE = HERE / "cache"
OUT = HERE.parent.parent / "apps/app/public/packs"

TOPO_ZOOMS = range(8, 16)
DEM_GLOBAL_ZOOMS = range(8, 12)
# z13 is ~9 m/px at 61°N, matching the 10 m DTM; z14 would only store the same detail 4x over.
DEM_DTM_ZOOMS = range(12, 14)
CHUNK_M = 5000  # WCS request size, metres
RES_M = 10


def get(url: str, retries: int = 3) -> bytes:
    for attempt in range(retries):
        try:
            r = requests.get(url, headers=UA, timeout=60)
            r.raise_for_status()
            return r.content
        except requests.RequestException:
            if attempt == retries - 1:
                raise
            time.sleep(1 + attempt * 2)
    raise AssertionError


def fetch_tiles(url: str, tiles: list[mercantile.Tile], label: str) -> dict[mercantile.Tile, bytes]:
    """Download XYZ tiles politely (4 at a time), with an on-disk cache."""
    cache = CACHE / label
    out: dict[mercantile.Tile, bytes] = {}

    def one(t: mercantile.Tile):
        p = cache / f"{t.z}/{t.x}/{t.y}.png"
        if p.exists():
            return t, p.read_bytes()
        data = get(url.format(z=t.z, x=t.x, y=t.y))
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
        return t, data

    with ThreadPoolExecutor(4) as pool:
        for i, (t, data) in enumerate(pool.map(one, tiles), 1):
            out[t] = data
            if i % 200 == 0 or i == len(tiles):
                print(f"  {label}: {i}/{len(tiles)}")
    return out


def fetch_dtm(west: float, south: float, east: float, north: float) -> tuple[np.ndarray, object]:
    """Download Kartverket DTM 10 m (EPSG:25833) covering a lon/lat box, in 5 km chunks, and mosaic it."""
    t = Transformer.from_crs(4326, 25833, always_xy=True)
    xs, ys = zip(*(t.transform(lon, lat) for lon in (west, east) for lat in (south, north)))
    x0, x1 = int(min(xs) // CHUNK_M * CHUNK_M), int(max(xs) // CHUNK_M * CHUNK_M + CHUNK_M)
    y0, y1 = int(min(ys) // CHUNK_M * CHUNK_M), int(max(ys) // CHUNK_M * CHUNK_M + CHUNK_M)
    chunks = [(x, y) for x in range(x0, x1, CHUNK_M) for y in range(y0, y1, CHUNK_M)]
    print(f"  DTM: {len(chunks)} chunks of {CHUNK_M // 1000} km")
    cache = CACHE / "dtm"
    cache.mkdir(parents=True, exist_ok=True)

    def one(c):
        x, y = c
        p = cache / f"{x}_{y}.tif"
        if not p.exists():
            n = CHUNK_M // RES_M
            p.write_bytes(get(WCS_URL.format(x0=x, y0=y, x1=x + CHUNK_M, y1=y + CHUNK_M, w=n, h=n)))
        return p

    with ThreadPoolExecutor(4) as pool:
        paths = list(pool.map(one, chunks))
    sources = [rasterio.open(p) for p in paths]
    mosaic, transform = merge(sources, nodata=-9999)
    for s in sources:
        s.close()
    return mosaic[0], transform


TOPO_QUALITY = 80


def to_webp(img_bytes: bytes, lossless: bool) -> bytes:
    buf = io.BytesIO()
    img = Image.open(io.BytesIO(img_bytes)).convert("RGB")
    if lossless:
        img.save(buf, "WEBP", lossless=True, method=6)
    else:
        img.save(buf, "WEBP", quality=TOPO_QUALITY, method=6)
    return buf.getvalue()


# Height precision. Terrarium can store 1/256 m, but sub-decimetre noise in a 10 m DTM doesn't change
# slope angles (error < 0.5°) and makes tiles ~2x larger.
DEM_PRECISION_M = 0.25


def terrarium_png(elev: np.ndarray) -> bytes:
    elev = np.round(elev / DEM_PRECISION_M) * DEM_PRECISION_M
    v = np.clip(elev, -32768, 32767) + 32768
    r = np.floor(v / 256)
    g = np.floor(v - r * 256)
    b = np.floor((v - np.floor(v)) * 256)
    rgb = np.stack([r, g, b], axis=-1).astype(np.uint8)
    buf = io.BytesIO()
    Image.fromarray(rgb, "RGB").save(buf, "PNG", optimize=True)
    return buf.getvalue()


def dtm_tiles(dem: np.ndarray, transform, tiles: list[mercantile.Tile],
              fallback: dict[mercantile.Tile, bytes]) -> dict[mercantile.Tile, bytes]:
    out = {}
    for i, t in enumerate(tiles, 1):
        b = mercantile.xy_bounds(t)
        dst = np.full((256, 256), np.nan, dtype=np.float32)
        reproject(
            dem, dst,
            src_transform=transform, src_crs="EPSG:25833", src_nodata=-9999,
            dst_transform=from_bounds(b.left, b.bottom, b.right, b.top, 256, 256),
            dst_crs="EPSG:3857", dst_nodata=np.nan, resampling=Resampling.bilinear,
        )
        holes = np.isnan(dst)
        if holes.any():  # outside DTM coverage (sea, border): fill from global elevation
            parent = fallback_pixels(t, fallback)
            dst[holes] = parent[holes] if parent is not None else 0
        out[t] = terrarium_png(dst)
        if i % 200 == 0 or i == len(tiles):
            print(f"  DTM tiles: {i}/{len(tiles)}")
    return out


def fallback_pixels(t: mercantile.Tile, global_tiles: dict[mercantile.Tile, bytes]) -> np.ndarray | None:
    """Upsample the covering z11 global tile to fill gaps."""
    z = max(DEM_GLOBAL_ZOOMS)
    p = mercantile.parent(t, zoom=z)
    data = global_tiles.get(p)
    if data is None:
        return None
    a = np.asarray(Image.open(io.BytesIO(data)).convert("RGB"), dtype=np.float32)
    elev = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    k = 2 ** (t.z - z)
    ox, oy = (t.x - p.x * k) * 256 // k, (t.y - p.y * k) * 256 // k
    sub = elev[oy:oy + 256 // k, ox:ox + 256 // k]
    return np.kron(sub, np.ones((k, k), dtype=np.float32))


def write_pmtiles(path: Path, tiles: dict[mercantile.Tile, bytes], bbox, name: str, attribution: str,
                  lossless: bool) -> dict[int, int]:
    """Encode every tile as WebP and write the archive.

    Returns, per zoom z, the file length that holds every tile up to z. Tiles are written in tile-id order
    (zoom by zoom), so a client can download just that prefix of the file to get a lower-detail pack."""
    with ThreadPoolExecutor() as pool:
        encoded = list(pool.map(lambda kv: (kv[0], to_webp(kv[1], lossless)), tiles.items()))
    tiles = dict(encoded)
    zooms = [t.z for t in tiles]
    with open(path, "wb") as f:
        w = Writer(f)
        data_end: dict[int, int] = {}
        for t, data in sorted(tiles.items(), key=lambda kv: zxy_to_tileid(kv[0].z, kv[0].x, kv[0].y)):
            w.write_tile(zxy_to_tileid(t.z, t.x, t.y), data)
            data_end[t.z] = w.offset
        west, south, east, north = bbox
        w.finalize(
            {
                "tile_type": TileType.WEBP,
                "tile_compression": Compression.NONE,
                "min_zoom": min(zooms), "max_zoom": max(zooms),
                "min_lon_e7": int(west * 1e7), "min_lat_e7": int(south * 1e7),
                "max_lon_e7": int(east * 1e7), "max_lat_e7": int(north * 1e7),
                "center_zoom": 12,
                "center_lon_e7": int((west + east) / 2 * 1e7), "center_lat_e7": int((south + north) / 2 * 1e7),
            },
            {"name": name, "attribution": attribution},
        )
    with open(path, "rb") as f:
        tile_data_offset = deserialize_header(f.read(127))["tile_data_offset"]
    zoom_bytes = {z: tile_data_offset + end for z, end in sorted(data_end.items())}
    assert zoom_bytes[max(zoom_bytes)] == path.stat().st_size
    print(f"  wrote {path.name}: {len(tiles)} tiles, {path.stat().st_size / 1e6:.1f} MB")
    return zoom_bytes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("id")
    ap.add_argument("name")
    ap.add_argument("bbox", nargs=4, type=float, metavar=("WEST", "SOUTH", "EAST", "NORTH"))
    a = ap.parse_args()
    bbox = tuple(a.bbox)
    west, south, east, north = bbox
    OUT.mkdir(parents=True, exist_ok=True)

    print(f"Building pack {a.id} ({a.name}) {bbox}")
    tiles = lambda zs: list(mercantile.tiles(west, south, east, north, zooms=list(zs)))

    print("Topo tiles")
    topo = fetch_tiles(TOPO_URL, tiles(TOPO_ZOOMS), "topo")
    topo_bytes = write_pmtiles(OUT / f"{a.id}.topo.pmtiles", topo, bbox, f"{a.name} topo", "© Kartverket", lossless=False)

    print("Elevation")
    glob = fetch_tiles(TERRARIUM_URL, tiles(DEM_GLOBAL_ZOOMS), "terrarium")
    dtm_list = tiles(DEM_DTM_ZOOMS)
    # Download the DTM over the full extent of the z12 tiles, so edge tiles are complete.
    ext = [mercantile.bounds(t) for t in tiles([min(DEM_DTM_ZOOMS)])]
    dem, transform = fetch_dtm(min(b.west for b in ext), min(b.south for b in ext),
                               max(b.east for b in ext), max(b.north for b in ext))
    dem_tiles = {**glob, **dtm_tiles(dem, transform, dtm_list, glob)}
    dem_bytes = write_pmtiles(OUT / f"{a.id}.dem.pmtiles", dem_tiles, bbox, f"{a.name} elevation",
                  "© Kartverket (DTM 10 m), Mapzen/AWS Terrarium", lossless=True)

    manifest = {
        "id": a.id,
        "name": a.name,
        "bbox": {"west": west, "south": south, "east": east, "north": north},
        "builtAt": datetime.now(timezone.utc).isoformat(),
        "files": {
            kind: {
                "path": f"{a.id}.{kind}.pmtiles",
                "bytes": (OUT / f"{a.id}.{kind}.pmtiles").stat().st_size,
                # Bytes to download for every tile up to each zoom (a prefix of the file).
                "zoomBytes": {str(z): n for z, n in zb.items()},
            }
            for kind, zb in (("topo", topo_bytes), ("dem", dem_bytes))
        },
        "zooms": {"topo": [min(TOPO_ZOOMS), max(TOPO_ZOOMS)], "dem": [min(DEM_GLOBAL_ZOOMS), max(DEM_DTM_ZOOMS)]},
    }
    (OUT / f"{a.id}.pack.json").write_text(json.dumps(manifest, indent=2))
    index = [json.loads(m.read_text()) for m in sorted(OUT.glob("*.pack.json"))]
    (OUT / "index.json").write_text(json.dumps(index, indent=2))
    total = sum(f["bytes"] for f in manifest["files"].values())
    print(f"Done: {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
