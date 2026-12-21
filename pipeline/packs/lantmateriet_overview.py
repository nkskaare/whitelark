"""The coarser zooms of Sweden's topo map (build_lantmateriet_map.py), from the two data sets Lantmäteriet makes for
those scales, both CC0 and ordered as Topografi 10 is (docs/PLAN-sweden-map.md): Topografi 1M for zooms 4 to 7 (its zip
in cache/lantmateriet/topo-1m/), Topografi 250 for 8 to 10 (cache/lantmateriet/topo-250/)."""

from __future__ import annotations

import io
import math
import multiprocessing
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import mercantile
import numpy as np
import pyogrio
import shapely
from pyproj import Transformer

from vector_tiles import Features, Layer, cut

CACHE = Path(__file__).parent / "cache" / "lantmateriet"
SWEREF, MERCATOR = 3006, 3857
TY = ["objekttyp"]
WATER = {"Sjö", "Vattendragsyta", "Vattenyta", "Hav"}
# The ground under it all: the counties, which reach as far as the map does, out to sea too.
LAND = Layer("land", "administrativindelning/lansyta", TY, lambda _: (4, {}))
# Where a name stands from its point, as in Topografi 10 (tjust there, textlage here).
ANCHORS = [f"{v}-{h}".strip("-") for v in ("bottom", "", "top") for h in ("left", "", "right")]
ANCHORS[4] = "center"


def areas(zoom: int) -> list[Layer]:
    def only(kinds: set[str], says: dict):
        return lambda t: (zoom, says) if t in kinds else None

    return [
        Layer("wood", "mark/mark", TY, only({"Skog"}, {"kind": "conifer"}), min_area=20),
        Layer("ground", "mark/mark", TY, only({"Bebyggelse"}, {"kind": "built"}), min_area=12),
        Layer("ice", "mark/mark", TY, only({"Glaciär"}, {"kind": "glacier"}), min_area=12),
        Layer("water", "mark/mark", TY, only(WATER, {}), min_area=12),
    ]


def streams(zooms: dict[str, int]) -> Layer:
    return Layer("stream", "hydrografi/hydrolinje", ["storleksklass"], lambda s: (zooms[s], {}) if s in zooms else None)


def roads(zooms: dict[str, int]) -> Layer:
    kinds = {"Motorväg": "motorway", "Motortrafikled": "motorway", "Mötesfri väg": "main", "Landsväg": "main"}
    return Layer(
        "road",
        "kommunikation/vaglinje",
        TY,
        lambda t: (zooms[t], {"kind": kinds.get(t, "road")}) if t in zooms else None,
    )


def rails(zoom: int) -> Layer:
    return Layer("rail", "kommunikation/ralstrafik", TY, lambda t: (zoom, {}) if t == "Järnväg" else None)


def names(kinds: dict[str, tuple[str, dict[str, int]]]) -> list[Layer]:
    """Names by kind and size, each size from its own zoom."""

    def pick(kind: str, size: str, text: str, whole: str, part: int, anchor: int = 1, turn: float = 0):
        ours, zooms = kinds.get(kind, ("", {}))
        label = " ".join(((whole if part else text) or "").split())
        if size not in zooms or part > 1 or not label:
            return None
        props = {"kind": ours, "name": label, "size": 8 + 2 * int(size)}
        if anchor != 5:
            props["anchor"] = ANCHORS[anchor - 1]
        # Level names are given the grid's own small turn; only the really turned ones are.
        turn = 0 if math.isnan(turn) else (turn + 180) % 360 - 180
        if abs(turn) >= 5:
            props["turn"] = round(-turn)
        return zooms[size], props

    said = ["textkategori", "textstorleksklass", "karttext", "textstrang", "textdelnr"]
    along = lambda *row: (p := pick(*row)) and (p[0], {k: v for k, v in p[1].items() if k != "anchor"})
    return [
        Layer("place", "text/textpunkt", [*said, "textlage", "textriktning"], pick),
        Layer("place", "text/textlinje", said, along, point=True),
    ]


def contour(height: str, ice: str):
    ele = int(float(height))
    return None if ele % 100 else (10, {"ele": ele, "index": 1} | ({"ice": 1} if ice == "Ja" else {}))


# Each data set: its folder, the zooms it makes and its layers, with the zoom each thing starts at.
SETS: list[tuple[str, range, list[Layer]]] = [
    (
        "topo-1m",
        range(4, 8),
        [
            *areas(4),
            streams({"5": 5, "4": 6, "3": 7}),
            roads({"Motorväg": 5, "Motortrafikled": 5, "Mötesfri väg": 5, "Landsväg": 6}),
            rails(7),
            *names(
                {
                    "Tätort": ("town", {"7": 5, "5": 6, "3": 7}),
                    "Hydrografi": ("lake", {"10": 5, "5": 6, "3": 7}),
                    "Terrängnamn": ("terrain", {"6": 6, "4": 7, "3": 7}),
                }
            ),
        ],
    ),
    (
        "topo-250",
        range(8, 11),
        [
            *areas(8),
            streams({"4": 8, "3": 8, "2": 9, "1": 10}),
            Layer("contour", "hojd/hojdlinje", ["hojdvarde", "i_glaciar"], contour),
            Layer("path", "kommunikation/ovrig_vag", TY, lambda _: (9, {"kind": "trail"})),
            roads(
                {"Motorväg": 8, "Motortrafikled": 8, "Mötesfri väg": 8, "Landsväg": 8, "Landsväg liten": 10},
            ),
            rails(8),
            *names(
                {
                    "Tätort": ("town", {"8": 8, "7": 8, "6": 8, "4": 9, "2": 10}),
                    "Hydrografi": ("lake", {"10": 8, "8": 8, "6": 8, "4": 9, "2": 10}),
                    "Terrängnamn": ("terrain", {"8": 8, "6": 9, "4": 10}),
                }
            ),
        ],
    ),
]


def unpack(folder: Path) -> None:
    """The order's zip holds a zip per theme, each with one GeoPackage."""
    if any(folder.glob("*.gpkg")):
        return
    orders = list(folder.glob("*.zip"))
    if not orders:
        raise SystemExit(f"No order in {folder}: the top of lantmateriet_overview.py says which.")
    with zipfile.ZipFile(orders[0]) as order:
        for name in order.namelist():
            if not name.endswith("_sverige.zip"):
                continue
            with zipfile.ZipFile(io.BytesIO(order.read(name))) as z:
                z.extract(f"{Path(name).stem}.gpkg", folder)


def read(folder: Path, layer: Layer) -> Features | None:
    theme, table = layer.table.split("/")
    meta, _, wkb, values = pyogrio.raw.read(
        folder / f"{theme}_sverige.gpkg", layer=table, columns=layer.columns, force_2d=True
    )
    order = {n: i for i, n in enumerate(meta["fields"])}
    picked = [layer.pick(*row) for row in zip(*(values[order[c]].tolist() for c in layer.columns), strict=True)]
    keep = np.array([i for i, p in enumerate(picked) if p and wkb[i] is not None], dtype=int)
    if not len(keep):
        return None
    geoms, props, zooms = shapely.from_wkb(wkb[keep]), [picked[i][1] for i in keep], [picked[i][0] for i in keep]
    if layer is LAND or layer.name == "water":  # one shape: neighbours, and lakes cut in pieces, would show their seams
        geoms = shapely.get_parts(shapely.union_all(shapely.make_valid(geoms), grid_size=1))
        geoms = geoms[shapely.get_type_id(geoms) == 3]
        props, zooms = [{}] * len(geoms), [zooms[0]] * len(geoms)
    to_merc = Transformer.from_crs(SWEREF, MERCATOR, always_xy=True)
    geoms = shapely.transform(geoms, lambda c: np.column_stack(to_merc.transform(c[:, 0], c[:, 1])))
    if layer.point:
        geoms = shapely.point_on_surface(geoms)
    return Features(layer, geoms, props, np.array(zooms))


def make(name: str, zoom: int, bounds: tuple[float, ...]) -> list[tuple[int, bytes]]:
    """One zoom's tiles, in a process of its own."""
    layers = next(x for folder, _, x in SETS if folder == name)
    features = [f for x in [LAND, *layers] if (f := read(CACHE / name, x))]
    return [(tid, data) for tid, data, _ in cut(features, mercantile.tiles(*bounds, zooms=[zoom]))]


def overview(bounds: tuple[float, ...]) -> list[tuple[int, bytes]]:
    """The tiles of zooms 4 to 10 in a box, as (id, gzipped tile)."""
    for name, *_ in SETS:
        unpack(CACHE / name)
    with ProcessPoolExecutor(4, multiprocessing.get_context("spawn")) as pool:
        jobs = [pool.submit(make, name, z, bounds) for name, zooms, _ in reversed(SETS) for z in reversed(zooms)]
        return sorted((t for j in jobs for t in j.result()), key=lambda t: t[0])
