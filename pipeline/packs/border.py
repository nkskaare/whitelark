"""A country's border as GeoJSON from the ground (`land`) of our own vector tiles of it, for
packages/core/scripts/outlines.ts: the app shows no other map inside that outline, so it must be the set's own.

Read from a set the local Worker serves (Italy, Sweden, Norway), at zoom 10, to about 40 m; France's comes from its parts
(build_ign_map.py --border).

Usage:
  uv run border.py igmi-topo IT-IGMI cache/italy.geojson
  uv run border.py lantmateriet-topo SE-LM cache/sweden.geojson
  uv run border.py kartverket-n50 NO-KV cache/norway.geojson
"""

from __future__ import annotations

import argparse
import gzip
import json
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import mapbox_vector_tile
import mercantile
import numpy as np
import requests
import shapely
from pyproj import Transformer

from vector_tiles import EXTENT

ZOOM = 10
WORKER = "http://localhost:8787/api/tilesets"


def ground(t: mercantile.Tile, data: bytes) -> list[shapely.Geometry]:
    """The land in a tile, in Web Mercator."""
    raw = gzip.decompress(data) if data[:2] == b"\x1f\x8b" else data
    layer = mapbox_vector_tile.decode(raw).get("land")
    if not layer:
        return []
    b = mercantile.xy_bounds(t)
    unit = (b.right - b.left) / EXTENT
    shapes = [shapely.geometry.shape(f["geometry"]) for f in layer["features"]]
    return list(shapely.make_valid(shapely.transform(shapes, lambda c: c * unit + [b.left, b.bottom])))


def served(name: str, base: str = WORKER) -> Iterable[tuple[mercantile.Tile, bytes]]:
    """A set's tiles at ZOOM, found from its coarsest ones down: a tile that isn't there has none below it."""
    session = requests.Session()

    def get(t: mercantile.Tile) -> tuple[mercantile.Tile, bytes] | None:
        r = session.get(f"{base}/{name}/{t.z}/{t.x}/{t.y}", timeout=60)
        if r.status_code == 404:
            return None
        r.raise_for_status()
        return t, r.content

    tiles = list(mercantile.tiles(-30, 30, 45, 75, zooms=[4]))
    with ThreadPoolExecutor(8) as pool:
        while True:
            found = [f for f in pool.map(get, tiles) if f]
            if not found:
                raise SystemExit(f"{base} has no {name}: upload it first (pnpm tilesets:upload {name})")
            if found[0][0].z == ZOOM:
                return found
            tiles = [c for t, _ in found for c in mercantile.children(t)]


def write_border(land: list[shapely.Geometry], code: str, out: Path) -> None:
    """The border around the land. `code` is the id outlines.ts finds it by."""
    # Grown and shrunk by 60 m: closes the slivers between regions. Specks and small holes are left out.
    whole = shapely.union_all(shapely.buffer(land, 60)).buffer(-60)
    pieces = [p for p in shapely.get_parts(whole) if p.area > 4e6]
    holes = [shapely.Polygon(r) for p in pieces for r in p.interiors if shapely.Polygon(r).area > 4e6]
    whole = shapely.union_all([shapely.Polygon(p.exterior) for p in pieces])
    # The app's outlines have no holes (a country's are its lakes). Ground that isn't the set's (the Enclave des Papes,
    # of 084 in 026, when only 026 is built) is opened to the outside by a cut 2 km wide where it is nearest.
    for hole in holes:
        cut = shapely.shortest_line(hole, whole.boundary)
        whole = whole.difference(hole.union(cut.buffer(1000)))
    whole = shapely.multipolygons([p for p in shapely.get_parts(whole) if p.area > 4e6])
    to_degrees = Transformer.from_crs(3857, 4326, always_xy=True)
    whole = shapely.transform(whole, lambda c: np.column_stack(to_degrees.transform(c[:, 0], c[:, 1])))
    feature = {"type": "Feature", "properties": {"ADM0_A3": code}, "geometry": shapely.geometry.mapping(whole)}
    out.write_text(json.dumps({"type": "FeatureCollection", "features": [feature]}))
    print(f"{len(shapely.get_parts(whole))} pieces, {len(holes)} holes opened")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("tileset")
    ap.add_argument("code", help="the id in the country's outline.ts (`naturalEarth`)")
    ap.add_argument("out", type=Path)
    ap.add_argument("--from", dest="base", default=WORKER, help="where the tile sets are served")
    args = ap.parse_args()
    tiles = served(args.tileset, args.base)
    write_border([g for t, data in tiles for g in ground(t, data)], args.code, args.out)


if __name__ == "__main__":
    main()
