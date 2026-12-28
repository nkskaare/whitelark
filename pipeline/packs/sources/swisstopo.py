"""Switzerland: swisstopo. Open government data, free for any use with credit ("© swisstopo"). Its map comes as vector tiles,
two sets for the whole country and Liechtenstein, to zoom 14: `base` (1.0 GB) and `relief` (1.5 GB: the drawn rock and the
scree). Read from the two files, or for a try tile by tile from its server. Heights come from swissALTI3D, its laser-scanned
terrain model (to about 2000 m; higher up mostly from aerial photos), through its download service."""

from __future__ import annotations

import gzip
import sqlite3
import time
from pathlib import Path

import mercantile
import requests

from inputs import UA, download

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
