"""Switzerland: swisstopo. Open government data, free for any use with credit ("© swisstopo"). Its map comes as vector tiles,
two sets for the whole country and Liechtenstein, to zoom 14: `base` (1.0 GB) and `relief` (1.5 GB: the drawn rock and the
scree). Read from the two files, or for a try tile by tile from its server. Heights come from swissALTI3D, its laser-scanned
terrain model (to about 2000 m; higher up mostly from aerial photos), through its download service."""

from __future__ import annotations

import gzip
import math
import sqlite3
import time
from functools import cache
from pathlib import Path

import mercantile
import numpy as np
import rasterio
import requests
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.windows import from_bounds

from inputs import UA, download
from sources.base import Box, Heights

CACHE = Path(__file__).parent.parent / "cache" / "swisstopo"
SETS = ("base", "relief")
SITE = "https://vectortiles.geo.admin.ch/tiles/ch.swisstopo.{0}.vt/v1.0.0"


def fetch() -> None:
    """The two sets, whole: 2.5 GB."""
    for name in SETS:
        download(f"{SITE.format(name)}/ch.swisstopo.{name}.vt.mbtiles", CACHE / f"{name}.mbtiles", UA)


def from_server(name: str, t: mercantile.Tile) -> bytes:
    """One tile, kept in the cache, so a second run asks for nothing."""
    file = CACHE / "tiles" / name / str(t.z) / str(t.x) / f"{t.y}.pbf"
    if not file.exists():
        for attempt in range(5):
            try:
                r = requests.get(f"{SITE.format(name)}/{t.z}/{t.x}/{t.y}.pbf", headers=UA, timeout=30)
                if r.status_code not in (204, 404):
                    r.raise_for_status()
                break
            except requests.RequestException:
                if attempt == 4:
                    raise
                time.sleep(2 * (attempt + 1))
        file.parent.mkdir(parents=True, exist_ok=True)
        part = file.with_suffix(".part")
        part.write_bytes(r.content if r.status_code == 200 else b"")
        part.rename(file)
    return file.read_bytes()


def from_file(name: str, t: mercantile.Tile) -> bytes:
    with sqlite3.connect(f"file:{CACHE / name}.mbtiles?mode=ro", uri=True) as db:
        row = db.execute(
            "select tile_data from tiles where zoom_level=? and tile_column=? and tile_row=?",
            (t.z, t.x, 2**t.z - 1 - t.y),
        ).fetchone()
    return row[0] if row else b""


def tile(name: str, t: mercantile.Tile) -> bytes:
    """A tile of a set, unpacked; empty where there is none."""
    data = from_file(name, t) if (CACHE / f"{name}.mbtiles").exists() else from_server(name, t)
    return gzip.decompress(data) if data[:2] == b"\x1f\x8b" else data


LV95 = 2056
SQUARE = 1000  # metres: a file of heights
STAC = "https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissalti3d/items"
REMOTE = {"GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR", "GDAL_HTTP_MAX_RETRY": 6, "GDAL_HTTP_RETRY_DELAY": 2}


@cache
def height_files(box: Box) -> dict[tuple[int, int], str]:
    """The newest file of 0.5 m heights for each square km in a box, by its south-west corner in km."""
    degrees = Transformer.from_crs(LV95, 4326, always_xy=True).transform_bounds(*box)
    url, params = STAC, {"bbox": ",".join(f"{d:.6f}" for d in degrees), "limit": 100}
    found: dict[tuple[int, int], tuple[str, str]] = {}
    while url:
        r = requests.get(url, params=params, headers=UA, timeout=60)
        r.raise_for_status()
        page = r.json()
        for item in page["features"]:
            _, year, at = item["id"].split("_")
            east, north = map(int, at.split("-"))
            href = next(a["href"] for a in item["assets"].values() if a["href"].endswith("_0.5_2056_5728.tif"))
            found[east, north] = max(found.get((east, north), ("", "")), (year, href))
        url = next((q["href"] for q in page.get("links", []) if q["rel"] == "next"), None)
        params = {}
    return {at: href for at, (_, href) in found.items()}


def terrain(box: Box, size: int) -> np.ndarray:
    """The heights in a box of the Swiss grid, north first, from the files it lies in: only the part and the detail needed."""
    w, s, e, n = box
    cell = (e - w) / size
    out = np.full((size, size), -9999, "f4")
    files = height_files(box)
    for x in range(int(w // SQUARE), math.ceil(e / SQUARE)):
        for y in range(int(s // SQUARE), math.ceil(n / SQUARE)):
            if (x, y) not in files:
                continue  # abroad
            part = (max(w, x * SQUARE), max(s, y * SQUARE), min(e, (x + 1) * SQUARE), min(n, (y + 1) * SQUARE))
            rows, cols = round((part[3] - part[1]) / cell), round((part[2] - part[0]) / cell)
            with rasterio.Env(**REMOTE), rasterio.open(files[x, y]) as file:
                window = from_bounds(*part, file.transform)
                z = file.read(1, window=window, out_shape=(rows, cols), resampling=Resampling.average)
            top, left = round((n - part[3]) / cell), round((part[0] - w) / cell)
            out[top : top + rows, left : left + cols] = z
    return out


HEIGHTS = Heights(LV95, None, "Rock drawn from swissALTI3D © swisstopo", "Free with credit", terrain)
