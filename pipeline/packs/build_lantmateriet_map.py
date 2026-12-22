"""Sweden's topo map as our own vector tiles (`lantmateriet-topo`), from Lantmäteriet's Topografi 10
(docs/PLAN-sweden-map.md).

Topografi 10 Nedladdning, vektor is the data of Sweden's 1:10,000 map, free under CC BY 4.0 (credit: Lantmäteriet). It
is ordered with a free account at https://geotorget.lantmateriet.se/geodataprodukter/topografi-10-nedladdning-vektor:
the whole of Sweden ("Sverige"), as GeoPackage. Put the zip in cache/lantmateriet/; it is unpacked beside itself once
(about 30 GB). What the tables hold: the product's documentation, "Informationsinnehåll".

Built in blocks, one per zoom 8 tile with all the tiles under it, each in a process of its own and kept in
cache/lantmateriet/parts/ (--again makes them anew, after a change here), then joined into
cache/lantmateriet-topo.pmtiles. Its zooms 11 to 14 are used; 4 to 10 come from Lantmäteriet's own coarser maps
(lantmateriet_overview.py, which says what to order). Never in git.

Usage:
  uv run build_lantmateriet_map.py                            # Sweden
  uv run build_lantmateriet_map.py --bbox 17.8 67.6 19.4 68.5 # the blocks that touch a box: Kebnekaise and Abisko
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path

import mercantile
import numpy as np
import shapely
from pyproj import Transformer

from blocks import Tiles, build_blocks, reach, tiles_under
from inputs import read
from lantmateriet_overview import overview
from sources.lantmateriet import CACHE, MAP, SWEREF, source, unpack
from vector_tiles import MAX_ZOOM, MIN_ZOOM, About, Features, Layer, cut, join, joined

HERE = Path(__file__).parent
PARTS = CACHE / "parts"
OUT = HERE / "cache" / "lantmateriet-topo.pmtiles"
SWEDEN = (10.5, 55.2, 24.3, 69.1)
BUILDS = 5  # blocks at once: a block of steep mountains takes a few GB
WATER = {"Sjö", "Vattendragsyta", "Hav", "Anlagt vatten"}
WOOD = {"Barr- och blandskog": "conifer", "Lövskog": "broadleaf", "Fjällbjörkskog": "birch"}
GROUND = {
    "Åker": "farm",
    "Fruktodling": "farm",
    "Låg bebyggelse": "built",
    "Hög bebyggelse": "built",
    "Sluten bebyggelse": "built",
    "Industri- och handelsbebyggelse": "built",
}
ROADS = {
    "Motorväg": ("motorway", 8),
    "Motortrafikled": ("motorway", 8),
    "Mötesfri väg": ("main", 8),
    "Landsväg": ("main", 8),
    "Landsväg liten": ("road", 10),
    "Övergripande länk": ("road", 11),
    "Infartsväg/Utfartsväg": ("road", 11),
    "Huvudgata": ("road", 11),
    "Småväg": ("road", 12),
    "Lokalgata stor": ("road", 12),
}
PATHS = {
    "Traktorväg": ("track", 13),
    "Cykelväg": ("track", 13),
    "Gångstig": ("path", 12),
    "Svårorienterad gångstig": ("path", 12),
    "Parkväg": ("path", 14),
    "Elljusspår": ("path", 13),
    "Vandringsled": ("trail", 11),
    "Vinterled": ("winter", 11),
    "Vandrings- och vinterled": ("trail", 11),
    "Skidspår": ("ski", 12),
    "Trafikerad båtled": ("boat", 12),
    "Roddled": ("boat", 12),
}
HUTS = {"Raststuga": ("hut", 12), "Vindskydd": ("shelter", 13)}
STOPS = {"Hjälptelefon": ("phone", 13), "Vad": ("ford", 13)}
# Lantmäteriet's kinds of names, and the zoom each starts at by its letter height on the 1:10,000 map (points).
NAMES = {
    "BEBTÄTTX": ("town", {30: 8, 20: 10, 14: 11, 12: 11}),
    "BEBTX": ("hamlet", {20: 11, 14: 12, 12: 13, 10: 14}),
    "ANLTX": ("facility", {20: 12, 14: 12, 12: 12, 10: 13}),
    "KYRKATX": ("facility", {12: 14, 10: 14}),
    "TERRTX": ("terrain", {30: 10, 20: 11, 16: 12, 12: 13, 10: 14}),
    "GLACIÄRTX": ("ice", {20: 11, 16: 12, 12: 13}),
    "VATTTX": ("lake", {30: 9, 20: 10, 16: 11, 12: 12, 10: 13}),
    "VATTDELTX": ("lake", {30: 11, 20: 12, 16: 13, 12: 14, 10: 14}),
    "VATTDRTX": ("river", {30: 10, 20: 11, 16: 12, 12: 13, 10: 14}),
    "SANKTX": ("marsh", {30: 12, 20: 13, 16: 13, 12: 14, 10: 14}),
    "ANLUTX": ("note", {20: 14, 16: 14, 12: 14, 10: 14}),
}
# Where a name stands from its point (tjust): the map drawn by Lantmäteriet puts 1 to the right of it and above.
ANCHORS = [f"{v}-{h}".strip("-") for v in ("bottom", "", "top") for h in ("left", "", "right")]
ANCHORS[4] = "center"


def contour(height: float, index: str, ice: str):
    """The 100 m lines first, then the 25 m ones, last the 5 m ones (`fine`)."""
    ele = int(height)
    props = {"ele": ele} | ({"ice": 1} if ice == "Ja" else {})
    if ele % 100 == 0:
        return 11, props | {"index": 1}
    return (12, props) if index == "Ja" else (14, props | {"fine": 1})


def name(kind: str, text: str, whole: str, part: int, turn: float, anchor: int, size: int):
    """A name in several parts ("Sarek-", "tjåhkkå") comes whole, at its first part."""
    if kind not in NAMES or part > 1:
        return None
    ours, zooms = NAMES[kind]
    label = (whole if part else text or "").strip()
    if not label:
        return None
    props = {"kind": ours, "name": label, "size": int(size)}
    if anchor != 5 and 1 <= anchor <= 9:
        props["anchor"] = ANCHORS[anchor - 1]
    if abs(turn) >= 3:  # counted against the clock, ours with it
        props["turn"] = round(-turn)
    return zooms.get(int(size), 14), props


def path(ty: str):
    if ty not in PATHS:
        return None
    kind, zoom = PATHS[ty]
    return zoom, {"kind": kind} | ({"both": 1} if ty == "Vandrings- och vinterled" else {})


def road(ty: str, over: str):
    kind, zoom = ROADS.get(ty, ("road", 13))
    return zoom, {"kind": kind} | ({"tunnel": 1} if over == "tunnel" else {})


def rail(ty: str, status: str, over: str):
    if status in ("Nedlagd", "Planerad", "Rivet") or ty == "Tunnelbana" and over == "Tunnel":
        return None
    return (9 if ty == "Järnväg" else 12), {"tunnel": 1} if over == "Tunnel" else {}


def one_of(kinds: dict[str, tuple[str, int]]):
    return lambda ty: (kinds[ty][1], {"kind": kinds[ty][0]}) if ty in kinds else None


TY = ["objekttyp"]
LAYERS = [
    Layer("wood", "mark/mark", TY, lambda t: (8, {"kind": WOOD[t]}) if t in WOOD else None, min_area=12),
    Layer("ground", "mark/mark", TY, lambda t: (10, {"kind": GROUND[t]}) if t in GROUND else None, min_area=12),
    Layer("marsh", "mark/sankmark", TY, lambda t: (11, {"kind": "wet"} if t == "Sankmark, våt" else {}), min_area=12),
    Layer("ice", "mark/mark", TY, lambda t: (8, {"kind": "glacier"}) if t == "Glaciär" else None, min_area=20),
    Layer("water", "mark/mark", TY, lambda t: (8, {}) if t in WATER else None, min_area=12),
    Layer("stream", "hydro/hydrolinje", TY, lambda _: (11, {})),
    Layer("contour", "hojd/hojdlinje", ["hojdvarde", "stodkurva", "i_glaciar"], contour),
    Layer("path", "kommunikation/ovrig_vag", TY, path),
    Layer("path", "kommunikation/transportled_fjall", TY, path),
    Layer("road", "kommunikation/vaglinje", ["objekttyp", "bro_och_tunnel"], road),
    Layer("rail", "kommunikation/ralstrafik", ["objekttyp", "status", "bro_och_tunnel"], rail),
    Layer("lift", "byggnadsverk/byggnadsanlaggningslinje", TY, one_of({"Lintrafik": ("lift", 12)})),
    Layer("power", "ledningar/ledningslinje", TY, lambda _: (12, {})),
    Layer("building", "byggnadsverk/byggnad", TY, lambda _: (14, {}), min_area=6),
    Layer(
        "spot",
        "hojd/hojdpunkt",
        ["objekttyp", "hojdvarde"],
        lambda t, h: None if t == "Höjdfixpunkt" or math.isnan(h) else (12, {"ele": round(h)}),
    ),
    Layer("stop", "byggnadsverk/byggnadspunkt", TY, one_of(HUTS)),
    Layer("stop", "kommunikation/ledintressepunkt_fjall", TY, one_of(STOPS)),
    Layer("place", "text/textobjekt", ["detaljtyp", "text", "regtext", "tdelidx", "trikt", "tjust", "thojd"], name),
]
LAND = Layer("land", "mark/mark", TY, lambda t: None if t == "Ej karterat område" else (8, {}))
# Lines the source cuts at every bridge, crossing and house number: joined again, so dashes run on and tiles are small.
JOINED = {"path", "road", "rail", "stream", "power"}
ABOUT = About(
    "lantmateriet-topo",
    "© Lantmäteriet (CC BY 4.0)",
    "CC-BY-4.0",
    list(dict.fromkeys(["land", *(x.name for x in LAYERS)])),
)


def shaped(layer: Layer, box: tuple[float, ...]) -> Features | None:
    """What a table holds in a box (in Sweden's grid)."""
    f = read(source(MAP, layer.table), layer, SWEREF, box, layer.table.split("/")[1])
    return joined(f) if f and layer.name in JOINED else f


def build(block: mercantile.Tile) -> Tiles:
    """One block's tiles, in a process of its own: what it read is gone when it ends."""
    around = reach(block)
    box = Transformer.from_crs(3857, SWEREF, always_xy=True).transform_bounds(*around)
    land = shaped(LAND, box)
    if not land:
        return []
    # One solid ground as far as the data goes: neighbouring areas simplified apart would leave gaps between them.
    clipped = shapely.make_valid(shapely.clip_by_rect(land.geoms, *around))
    whole = shapely.get_parts(shapely.union_all(clipped, grid_size=1))
    whole = whole[shapely.get_type_id(whole) == 3]
    land = Features(LAND, whole, [{}] * len(whole), np.full(len(whole), 8))
    features = [land, *(f for x in LAYERS if (f := shaped(x, box)))]
    done = []
    for z in range(MIN_ZOOM, MAX_ZOOM + 1):
        done += cut(features, tiles_under(block, z))
        for f in features:
            f.levels.pop(z, None)
    return done


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("WEST", "SOUTH", "EAST", "NORTH"), default=SWEDEN)
    ap.add_argument("--again", action="store_true", help="make the blocks anew")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    unpack(MAP)
    blocks = mercantile.tiles(*args.bbox, zooms=[MIN_ZOOM])
    parts = build_blocks(blocks, build, PARTS, ABOUT, range(MIN_ZOOM, MAX_ZOOM + 1), BUILDS, again=args.again)
    join(parts, args.out, ABOUT, overview(args.bbox))


if __name__ == "__main__":
    main()
