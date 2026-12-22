"""Where drawn rock may lie (build_rock.py): steep ground alone also takes in grass, woods and ice (docs/PLAN-rock.md).

**To change it, edit MASKS and run build_rock.py again.** The strokes are drawn wherever it is steep and kept; the masks
are only used when they are cut into tiles, so nothing is drawn or fetched again (for a department, some minutes).

An ONLY mask says where rock may lie: with several, on any of them; with none, everywhere it is steep. A NEVER mask takes
away, also from those. A new one is a line in MASKS and a function that gives its areas.
"""

from __future__ import annotations

import json
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache
from pathlib import Path

import numpy as np
import py7zr
import pyogrio
import requests
import shapely
from pyproj import Transformer

import build_ign_map

ONLY, NEVER = "only", "never"
KEPT = Path(__file__).parent / "cache" / "rock" / "masks"


@dataclass(frozen=True)
class Mask:
    """`areas` gives a department's shapes, in metres of the heights' own grid; `margin` widens them by so many metres."""

    name: str
    rule: str
    areas: Callable[[str], shapely.Geometry]
    margin: float = 0


def ign(table: str, where: str, crs: int) -> shapely.Geometry:
    """What a table of IGN's live service holds, as one shape."""
    ask = {
        "SERVICE": "WFS",
        "VERSION": "2.0.0",
        "REQUEST": "GetFeature",
        "OUTPUTFORMAT": "application/json",
        "SRSNAME": f"EPSG:{crs}",
        "COUNT": "5000",
        "TYPENAMES": table,
        "CQL_FILTER": where,
    }
    r = requests.get("https://data.geopf.fr/wfs/ows", params=ask, timeout=60)
    r.raise_for_status()
    found = r.json()
    if found["numberMatched"] > len(found["features"]):
        raise RuntimeError(f"{table}: {found['numberMatched']} shapes, only {len(found['features'])} came")
    if not found["features"]:
        return shapely.Polygon()
    shapes = shapely.from_geojson([json.dumps(f["geometry"]) for f in found["features"]])
    return shapely.union_all(shapely.make_valid(shapely.force_2d(shapes)))


@cache
def outline(department: str) -> shapely.Geometry:
    """A French department, in degrees."""
    return ign("ADMINEXPRESS-COG-CARTO.LATEST:departement", f"code_insee='{department}'", 4326)


def bare_ground(department: str) -> shapely.Geometry:
    """OCS GE's bare ground (CS1.2.1): rock and scree in one. The archive is deleted once its areas are kept."""
    kept = KEPT / f"bare-{department}.wkb"
    if not kept.exists():
        code = department.zfill(3)
        build_ign_map.CACHE.mkdir(parents=True, exist_ok=True)
        had = build_ign_map.archive(code, "OCSGE")
        build_ign_map.fetch(code, ["OCSGE"])
        packed = build_ign_map.archive(code, "OCSGE")
        with tempfile.TemporaryDirectory(dir=build_ign_map.CACHE) as tmp:
            with py7zr.SevenZipFile(packed) as z:
                z.extract(tmp, [n for n in z.getnames() if n.endswith("OCCUPATION_SOL.gpkg")])
            _, _, found, _ = pyogrio.raw.read(next(Path(tmp).rglob("*.gpkg")), columns=[], where="code_cs = 'CS1.2.1'")
        kept.parent.mkdir(parents=True, exist_ok=True)
        kept.write_bytes(shapely.to_wkb(shapely.union_all(shapely.make_valid(shapely.from_wkb(found)))))
        if not had:
            packed.unlink()
    return shapely.from_wkb(kept.read_bytes())


def glaciers(department: str) -> shapely.Geometry:
    """BD TOPO's glaciers and lasting snow; rocks that stand out of the ice are holes in them."""
    west, south, east, north = outline(department).bounds
    box = f"BBOX(geometrie,{west},{south},{east},{north},'EPSG:4326')"
    return ign("BDTOPO_V3:surface_hydrographique", f"nature LIKE 'Glacier%' AND {box}", 2154)


# By the heights' grid (EPSG): 2154 is IGN's. A country without masks has rock wherever it is steep.
MASKS: dict[int, list[Mask]] = {
    2154: [
        # IGN's edges are a few metres off, and thin bands of rock stick out past them.
        Mask("bare ground", ONLY, bare_ground, margin=10),
        Mask("glaciers", NEVER, glaciers),
    ],
}


def where_rock_may_lie(crs: int, department: str) -> shapely.Geometry | None:
    """The masks as one shape in Web Mercator, or None for everywhere."""
    masks = MASKS.get(crs, [])
    if not masks:
        return None
    parts: dict[str, list[shapely.Geometry]] = {ONLY: [], NEVER: []}
    for m in masks:
        area = m.areas(department)
        print(f"mask: {m.rule} {m.name}, {area.area / 1e6:.0f} km²", flush=True)
        # Piece by piece, to the metre: an agency's outlines have millions of points, and as one shape this takes minutes.
        pieces = shapely.make_valid(shapely.simplify(shapely.get_parts(area), 1, preserve_topology=False))
        parts[m.rule].append(shapely.union_all(shapely.buffer(pieces, m.margin, quad_segs=2)))
    # Without an ONLY mask: everywhere, which is a box round the whole of the grid.
    may = (
        shapely.union_all(parts[ONLY])
        if parts[ONLY]
        else shapely.box(*Transformer.from_crs(4326, crs, always_xy=True).transform_bounds(-5.5, 41, 10, 51.5))
    )
    may = shapely.difference(may, shapely.union_all(parts[NEVER])) if parts[NEVER] else may
    to = Transformer.from_crs(crs, 3857, always_xy=True)
    return shapely.make_valid(shapely.transform(may, lambda c: np.column_stack(to.transform(*c.T))))
