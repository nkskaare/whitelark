"""The coarser zooms of Sweden's topo map (build_lantmateriet_map.py), from the two data sets Lantmäteriet makes for
those scales, both CC0 and ordered as Topografi 10 is (docs/PLAN-sweden-map.md): Topografi 1M for zooms 4 to 7 (its zip
in cache/lantmateriet/topo-1m/), Topografi 250 for 8 to 10 (cache/lantmateriet/topo-250/)."""

from __future__ import annotations

import math
import multiprocessing
from concurrent.futures import ProcessPoolExecutor

import mercantile
import shapely

from inputs import as_features, mercator, rows
from sources.lantmateriet import SWEREF, source, unpack
from vector_tiles import Features, Layer, cut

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


def shaped(folder: str, layer: Layer) -> Features | None:
    geoms, picked = rows(source(folder, layer.table), layer, table=layer.table.split("/")[1])
    if len(geoms) and (layer is LAND or layer.name == "water"):
        # One shape: neighbours, and lakes cut in pieces, would show their seams.
        geoms = shapely.get_parts(shapely.union_all(shapely.make_valid(geoms), grid_size=1))
        geoms = geoms[shapely.get_type_id(geoms) == 3]
        picked = [(picked[0][0], {})] * len(geoms)
    return as_features(layer, mercator(geoms, SWEREF), picked)


def make(name: str, zoom: int, bounds: tuple[float, ...]) -> list[tuple[int, bytes]]:
    """One zoom's tiles, in a process of its own."""
    layers = next(x for folder, _, x in SETS if folder == name)
    features = [f for x in [LAND, *layers] if (f := shaped(name, x))]
    return [(tid, data) for tid, data, _ in cut(features, mercantile.tiles(*bounds, zooms=[zoom]))]


def overview(bounds: tuple[float, ...]) -> list[tuple[int, bytes]]:
    """The tiles of zooms 4 to 10 in a box, as (id, gzipped tile)."""
    for name, *_ in SETS:
        unpack(name)
    with ProcessPoolExecutor(4, multiprocessing.get_context("spawn")) as pool:
        jobs = [pool.submit(make, name, z, bounds) for name, zooms, _ in reversed(SETS) for z in reversed(zooms)]
        return sorted((t for j in jobs for t in j.result()), key=lambda t: t[0])
