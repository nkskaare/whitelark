"""The zooms above a vector tile set's own (OVERVIEW: 4 to 7), made from its zoom 8 tiles: for a country whose mapmaker
has no coarser data (docs/PLAN-italy-map.md). Land, forest drawn together into larger areas, ice, the largest lakes and
rivers, the main roads and, from 7, the towns."""

from __future__ import annotations

import gzip
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import mapbox_vector_tile
import mercantile
import numpy as np
import shapely
from pmtiles.reader import MmapSource, Reader

from vector_tiles import EXTENT, Features, Layer, cut

OVERVIEW = range(4, 8)
FROM = 8  # the tiles it is made of
CLOSE = 400  # woods nearer than twice this (Web Mercator metres) become one
# The areas: the smallest shown, in tile units².
AREAS = {"land": 0, "wood": 500, "ice": 12, "water": 12}  # wood: about 3 by 3 pixels, or farmland fills the tiles
# The lines: the first zoom of each kind (None: a river).
LINES = {"stream": {None: 6}, "road": {"motorway": 5, "main": 7}}


def shapes(tile: tuple[mercantile.Tile, bytes]) -> dict[tuple, list[bytes]]:
    """One tile's shapes in Web Mercator, by (layer, what is said of them), cut at the tile's edge."""
    t, data = tile
    b = mercantile.xy_bounds(t)
    unit = (b.right - b.left) / EXTENT
    out: dict[tuple, list] = {}
    for name, layer in mapbox_vector_tile.decode(gzip.decompress(data)).items():
        if name not in (*AREAS, *LINES, "place"):
            continue
        groups: dict[tuple, list] = {}
        for f in layer["features"]:
            p = f["properties"]
            said = {k: p[k] for k in (("kind", "name") if name == "place" else ("kind",)) if k in p}
            groups.setdefault(tuple(said.items()), []).append(shapely.geometry.shape(f["geometry"]))
        for said, geoms in groups.items():
            g = shapely.clip_by_rect(np.array(geoms), 0, 0, EXTENT, EXTENT)
            g = shapely.transform(g, lambda c: c * unit + [b.left, b.bottom])
            if name in AREAS:
                g = shapely.make_valid(g)
                if name == "wood":  # grown, joined and shrunk back
                    g = [shapely.union_all(shapely.buffer(g, CLOSE, quad_segs=1)).buffer(-CLOSE, quad_segs=1)]
                g = [shapely.union_all(g)]
            out[(name, said)] = [shapely.to_wkb(x) for x in g if x is not None and not x.is_empty]
    return out


def overview(files: list[Path], first: Callable[[str], int | None]) -> list[tuple[int, bytes]]:
    """The tiles of zooms 4 to 7 from a set's parts, as (id, gzipped tile). `first`: the zoom a town's name starts at."""
    tiles, boxes = [], []
    for file in files:
        with file.open("rb") as fh:
            reader = Reader(MmapSource(fh))
            h = reader.header()
            box = [h[k] / 1e7 for k in ("min_lon_e7", "min_lat_e7", "max_lon_e7", "max_lat_e7")]
            tiles += [(t, d) for t in mercantile.tiles(*box, zooms=[FROM]) if (d := reader.get(t.z, t.x, t.y))]
            boxes.append(box)
    lows, highs = np.min(boxes, axis=0)[:2], np.max(boxes, axis=0)[2:]
    bounds = [*lows.tolist(), *highs.tolist()]
    groups: dict[tuple, list] = {}
    with ProcessPoolExecutor(4) as pool:
        for found in pool.map(shapes, tiles):
            for key, wkb in found.items():
                groups.setdefault(key, []).extend(wkb)
    features = []
    for name in (*AREAS, *LINES, "place"):
        geoms, props, zooms = [], [], []
        for (layer, said), wkb in groups.items():
            if layer != name:
                continue
            p, g = dict(said), shapely.from_wkb(wkb)
            zoom = OVERVIEW[0]
            if name in AREAS:
                # Joined across the tiles' edges.
                parts = shapely.get_parts(shapely.union_all(shapely.make_valid(g), grid_size=1))
                parts = parts[shapely.get_type_id(parts) == 3]
            elif name in LINES:
                zoom = LINES[name].get(p.get("kind"))
                parts = shapely.get_parts(shapely.line_merge(shapely.union_all(g)))
            else:
                zoom, parts = first(p["name"]) if p.get("kind") == "town" else None, g[:1]
            if zoom is None:
                continue
            geoms.append(parts)
            props += [p] * len(parts)
            zooms += [zoom] * len(parts)
        if props:
            layer = Layer(name, "", [], lambda: None, min_area=AREAS.get(name, 0))
            features.append(Features(layer, np.concatenate(geoms), props, np.array(zooms)))
    out = []
    for z in OVERVIEW:
        out += [(tid, data) for tid, data, _ in cut(features, mercantile.tiles(*bounds, zooms=[z]))]
    return sorted(out, key=lambda t: t[0])
