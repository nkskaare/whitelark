"""Austria's national map from BEV, as one of our prebuilt tile sets (`bev-oek`, docs/PLAN-tilesets.md).

BEV (Bundesamt für Eich- und Vermessungswesen) publishes its maps as free data under CC BY 4.0 (credit: BEV):

  KM50-R    the 1:50 000 map (the ÖK 50 as data), 63 GeoTIFFs of 50 × 50 km at 2.5 m, UTM 33N, relief drawn in
  KM250-R   the 1:250 000 map, GeoTIFFs of 100 × 100 km at 12.5 m, in two zipped sets: UTM 33N and UTM 32N (the west)

Both are found through BEV's catalogue (data.bev.gv.at/geonetwork), the newest edition of each sheet. The files go to
cache/bev/ (about 40 GB for KM50; kept, so a second run downloads nothing) and the map to cache/bev-oek.pmtiles:

  zooms 8 … 12   KM250-R, the coarsest from the finest
  zooms 13 … 15  KM50-R: zoom 15 warped from the sheets (about 3.3 m a pixel at 47° N), the others from it

Tiles are WebP with transparency: where BEV's sheets end, the map under it (basemap.at) shows. Never in git. To see it,
put it in a bucket: `pnpm tilesets:upload bev-oek` (the local one), `pnpm tilesets:upload bev-oek --remote` (for everyone).

Usage:
  uv run build_bev_map.py                                   # all of Austria
  uv run build_bev_map.py --bbox 11.2 47.15 11.6 47.35      # a try: around Innsbruck
"""

from __future__ import annotations

import argparse
import io
import json
import re
import sqlite3
import time
import zipfile
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

import mercantile
import numpy as np
import rasterio
import requests
from PIL import Image
from pmtiles.tile import Compression, TileType, tileid_to_zxy, zxy_to_tileid
from pmtiles.writer import Writer
from rasterio.transform import from_origin
from rasterio.vrt import WarpedVRT
from rasterio.warp import Resampling, transform_bounds
from rasterio.windows import Window

CATALOG = "https://data.bev.gv.at/geonetwork/srv/api/search/records/_search"
UA = {"User-Agent": "whitelark/0.1 (+https://whitelark.app)"}
HERE = Path(__file__).parent
CACHE = HERE / "cache" / "bev"
OUT = HERE / "cache" / "bev-oek.pmtiles"
AUSTRIA = (9.5, 46.3, 17.2, 49.1)
MIN_ZOOM, MAX_ZOOM = 8, 15
SWITCH = 13  # the first zoom from KM50-R: shrunk further, its text is unreadable
QUALITY = 80
MERC = 20037508.342789244
ATTRIBUTION = "Map: © BEV (CC BY 4.0)"


def search(query: str) -> list[dict]:
    body = {"query": {"query_string": {"query": query}}, "size": 1000, "_source": ["resourceTitleObject", "link"]}
    r = requests.post(CATALOG, json=body, headers={**UA, "Accept": "application/json"}, timeout=120)
    r.raise_for_status()
    return [h["_source"] for h in r.json()["hits"]["hits"]]


def downloads(rec: dict) -> list[str]:
    return [
        (l.get("urlObject") or {}).get("default", "")
        for l in rec.get("link", [])
        if "download" in l.get("protocol", "").lower()
    ]


def stichtag(title: str) -> str:
    """'… Stichtag 01.07.2021' → '2021-07-01', for sorting editions."""
    d, m, y = re.search(r"Stichtag (\d\d)\.(\d\d)\.(\d{4})", title).groups()
    return f"{y}-{m}-{d}"


def km50_sheets() -> dict[str, str]:
    """The newest edition of each KM50-R sheet: sheet id → its GeoTIFF's URL."""
    best: dict[str, tuple[str, str]] = {}
    for rec in search('"KM50-R"'):
        title = rec["resourceTitleObject"]["default"]
        m = re.search(r"KM50-R \S+ (\d{4}-\d) Stichtag", title)
        tif = [u for u in downloads(rec) if u.lower().endswith(".tif")]
        if not m or not tif:
            continue
        day = stichtag(title)
        if m[1] not in best or day > best[m[1]][0]:
            best[m[1]] = (day, tif[0])
    return {k: v[1] for k, v in best.items()}


def km250_zips() -> list[str]:
    """The newest colour (Farbbild) set of KM250-R in each of UTM 32N and 33N."""
    best: dict[str, tuple[str, str]] = {}
    for rec in search('"KM250-R"'):
        title = rec["resourceTitleObject"]["default"]
        zone = re.search(r"UTM3[23]", title)
        zips = [u for u in downloads(rec) if re.search(r"Kacheln_100x100km.*Farbbild.*\.zip$", u)]
        if not zone or not zips:
            continue
        day = stichtag(title)
        if zone[0] not in best or day > best[zone[0]][0]:
            best[zone[0]] = (day, zips[0])
    return [v[1] for v in best.values()]


def download(url: str, to: Path) -> Path:
    """Fetched once: a file already there with the server's length is kept."""
    to.parent.mkdir(parents=True, exist_ok=True)
    size = int(requests.head(url, headers=UA, timeout=60).headers.get("Content-Length", -1))
    if to.exists() and to.stat().st_size == size:
        return to
    part = to.with_suffix(to.suffix + ".part")
    with requests.get(url, headers=UA, stream=True, timeout=120) as r, open(part, "wb") as f:
        r.raise_for_status()
        for chunk in r.iter_content(1 << 22):
            f.write(chunk)
    part.rename(to)
    return to


def sources_in(paths: list[str], bbox) -> list[tuple[str, tuple]]:
    """The rasters (GDAL paths) that meet the box (lon/lat), with their bounds in web Mercator."""
    out = []
    for p in paths:
        with rasterio.open(p) as s:
            b = transform_bounds(s.crs, "EPSG:3857", *s.bounds)
        w, so, e, n = transform_bounds("EPSG:4326", "EPSG:3857", *bbox)
        if b[0] < e and b[2] > w and b[1] < n and b[3] > so:
            out.append((p, b))
    return out


def tile_bounds(z: int, x: int, y: int) -> tuple[float, float, float, float]:
    size = 2 * MERC / 2**z
    return (-MERC + x * size, MERC - (y + 1) * size, -MERC + (x + 1) * size, MERC - y * size)


def webp(rgba: np.ndarray) -> bytes:
    buf = io.BytesIO()
    img = Image.fromarray(rgba, "RGBA")
    if rgba[..., 3].min() == 255:
        img = img.convert("RGB")
    img.save(buf, "WEBP", quality=QUALITY, method=4)
    return buf.getvalue()


# One worker's open rasters, warped to a zoom's pixel grid: (path, z) → WarpedVRT.
_open: dict[tuple[str, int], WarpedVRT] = {}


def warped(path: str, z: int) -> WarpedVRT:
    v = _open.get((path, z))
    if v is None:
        n = 256 * 2**z
        v = WarpedVRT(
            rasterio.open(path),
            crs="EPSG:3857",
            transform=from_origin(-MERC, MERC, 2 * MERC / n, 2 * MERC / n),
            width=n,
            height=n,
            resampling=Resampling.lanczos,
            add_alpha=True,
        )
        _open[(path, z)] = v
    return v


def render_rows(
    z: int, rows: list[int], xs: tuple[int, int], sources: list[tuple[str, tuple]]
) -> list[tuple[int, bytes]]:
    """Tiles of some rows at a zoom, warped from the rasters under each; empty ones left out."""
    out = []
    with rasterio.Env(GDAL_CACHEMAX=1024, GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"):
        for y in rows:
            for x in range(xs[0], xs[1] + 1):
                tb = tile_bounds(z, x, y)
                rgba = np.zeros((256, 256, 4), np.uint8)
                for path, b in sources:
                    if not (b[0] < tb[2] and b[2] > tb[0] and b[1] < tb[3] and b[3] > tb[1]):
                        continue
                    a = warped(path, z).read(window=Window(x * 256, y * 256, 256, 256)).transpose(1, 2, 0)
                    fill = (rgba[..., 3] == 0) & (a[..., 3] > 0)
                    rgba[fill] = a[fill]
                    if rgba[..., 3].min() == 255:
                        break
                if rgba[..., 3].any():
                    out.append((zxy_to_tileid(z, x, y), webp(rgba)))
    return out


def tile_range(z: int, bbox) -> tuple[tuple[int, int], tuple[int, int]]:
    w, s, e, n = bbox
    a, b = mercantile.tile(w, n, z), mercantile.tile(e, s, z)
    return (a.x, b.x), (a.y, b.y)


def render(db: sqlite3.Connection, z: int, sources, bbox, workers: int, label: str):
    (x0, x1), (y0, y1) = tile_range(z, bbox)
    rows = list(range(y0, y1 + 1))
    bands = [rows[i : i + 2] for i in range(0, len(rows), 2)]
    t0, n = time.time(), 0
    with ProcessPoolExecutor(workers) as pool:
        futs = [pool.submit(render_rows, z, b, (x0, x1), sources) for b in bands]
        for i, f in enumerate(as_completed(futs)):
            got = f.result()
            db.executemany("INSERT OR REPLACE INTO tiles VALUES (?, ?)", got)
            n += len(got)
            if i % 20 == 0:
                print(f"  {label} z{z}: {i + 1}/{len(bands)} bands, {n} tiles, {time.time() - t0:.0f} s", flush=True)
    db.commit()
    print(f"  {label} z{z}: {n} tiles in {time.time() - t0:.0f} s")


def decode(data: bytes | None) -> np.ndarray:
    if data is None:
        return np.zeros((256, 256, 4), np.uint8)
    return np.asarray(Image.open(io.BytesIO(data)).convert("RGBA"))


def parents(db: sqlite3.Connection, z: int, bbox):
    """Zoom z from z + 1: each tile the four below it, halved."""
    (x0, x1), (y0, y1) = tile_range(z, bbox)
    t0, n = time.time(), 0
    for y in range(y0, y1 + 1):
        batch = []
        for x in range(x0, x1 + 1):
            kids = [
                db.execute(
                    "SELECT data FROM tiles WHERE id = ?", (zxy_to_tileid(z + 1, 2 * x + dx, 2 * y + dy),)
                ).fetchone()
                for dy in (0, 1)
                for dx in (0, 1)
            ]
            if not any(kids):
                continue
            q = [decode(k[0] if k else None) for k in kids]
            big = np.vstack([np.hstack(q[:2]), np.hstack(q[2:])])
            img = Image.fromarray(big, "RGBA").resize((256, 256), Image.LANCZOS)
            rgba = np.asarray(img)
            if rgba[..., 3].any():
                batch.append((zxy_to_tileid(z, x, y), webp(rgba)))
        db.executemany("INSERT OR REPLACE INTO tiles VALUES (?, ?)", batch)
        n += len(batch)
    db.commit()
    print(f"  z{z} from z{z + 1}: {n} tiles in {time.time() - t0:.0f} s")


def write(db: sqlite3.Connection, path: Path, bbox):
    """The archive, in tile-id order (zoom by zoom)."""
    ids = [i for (i,) in db.execute("SELECT id FROM tiles ORDER BY id")]
    zs = [tileid_to_zxy(i)[0] for i in (ids[0], ids[-1])]
    tmp = path.with_suffix(".part")
    with open(tmp, "wb") as f:
        w = Writer(f)
        for i in ids:
            w.write_tile(i, db.execute("SELECT data FROM tiles WHERE id = ?", (i,)).fetchone()[0])
        west, south, east, north = bbox
        w.finalize(
            {
                "tile_type": TileType.WEBP,
                "tile_compression": Compression.NONE,
                "min_zoom": zs[0],
                "max_zoom": zs[1],
                "min_lon_e7": int(west * 1e7),
                "min_lat_e7": int(south * 1e7),
                "max_lon_e7": int(east * 1e7),
                "max_lat_e7": int(north * 1e7),
                "center_zoom": 10,
                "center_lon_e7": int((west + east) / 2 * 1e7),
                "center_lat_e7": int((south + north) / 2 * 1e7),
            },
            {"name": "BEV: Austria's national map (KM250-R, KM50-R)", "attribution": ATTRIBUTION},
        )
    tmp.rename(path)
    print(f"Wrote {path} ({path.stat().st_size / 1e9:.2f} GB, {len(ids)} tiles)")
    print(f"To see it: pnpm tilesets:upload bev-oek {path} (the local bucket; --remote for everyone)")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("WEST", "SOUTH", "EAST", "NORTH"), default=AUSTRIA)
    ap.add_argument("--switch", type=int, default=SWITCH, help="the first zoom from KM50-R")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--out", type=Path, default=OUT)
    a = ap.parse_args()
    bbox = tuple(a.bbox)

    print("Finding BEV's newest editions")
    sheets = km50_sheets()
    zips = km250_zips()
    print(f"  KM50-R: {len(sheets)} sheets; KM250-R: {', '.join(Path(z).name for z in zips)}")

    print("KM250-R")
    km250 = []
    for url in zips:
        local = download(url, CACHE / "km250" / Path(url).name)
        km250 += [f"/vsizip/{local}/{n}" for n in zipfile.ZipFile(local).namelist() if n.lower().endswith(".tif")]
    km250 = sources_in(km250, bbox)

    print("KM50-R: the sheets that meet the box")
    # Their bounds come from the remote headers, so only the sheets needed are downloaded.
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR"):
        needed = sources_in([f"/vsicurl/{u}" for u in sheets.values()], bbox)
    km50 = []
    for i, (remote, b) in enumerate(needed):
        url = remote.removeprefix("/vsicurl/")
        t0 = time.time()
        local = download(url, CACHE / "km50" / Path(url).name)
        print(f"  {i + 1}/{len(needed)} {local.name} ({time.time() - t0:.0f} s)", flush=True)
        km50.append((str(local), b))

    a.out.parent.mkdir(parents=True, exist_ok=True)
    work = a.out.with_suffix(".sqlite")
    work.unlink(missing_ok=True)
    db = sqlite3.connect(work)
    db.execute("CREATE TABLE tiles (id INTEGER PRIMARY KEY, data BLOB)")

    print("Tiles")
    render(db, MAX_ZOOM, km50, bbox, a.workers, "KM50-R")
    for z in range(MAX_ZOOM - 1, a.switch - 1, -1):
        parents(db, z, bbox)
    render(db, a.switch - 1, km250, bbox, a.workers, "KM250-R")
    for z in range(a.switch - 2, MIN_ZOOM - 1, -1):
        parents(db, z, bbox)

    write(db, a.out, bbox)
    db.close()
    work.unlink()
    print(json.dumps({"km50_sheets": len(km50), "km250_tiles": len(km250)}))


if __name__ == "__main__":
    main()
