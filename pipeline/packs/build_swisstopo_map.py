"""Switzerland's topo map as our own vector tiles (`swisstopo-topo`, docs/PLAN-switzerland-map.md), drawn by the app as Italy's
and Austria's, from swisstopo's vector tiles (sources/swisstopo.py): free with credit to swisstopo.

Their tiles are cut and simplified already, so this goes through them one by one, renames what is in them to what the app's
drawing knows (`LAYERS`), leaves the rest out, and cuts it all at the border of Switzerland and Liechtenstein, where the
neighbours' own maps go on. The rock (`hachure`) is swisstopo's drawing for its national maps, stroke by stroke, as it is.

Built in blocks, one per zoom 8 tile with all the tiles under it, each in a process of its own and kept in
cache/swisstopo/blocks/ (--again makes them anew, after a change here), then joined into cache/swisstopo-topo.pmtiles.

Usage:
  uv run build_swisstopo_map.py --fetch                       # all of Switzerland; downloads 2.5 GB, once
  uv run build_swisstopo_map.py --bbox 7.6 45.95 7.8 46.05    # a try, tile by tile from the server: the Matterhorn
"""

from __future__ import annotations

import argparse
import gzip
import math
from collections import Counter
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from functools import lru_cache
from pathlib import Path
from typing import NamedTuple

import mapbox_vector_tile
import mercantile
import numpy as np
import shapely
from mapbox_vector_tile.Mapbox import vector_tile_pb2
from pmtiles.tile import zxy_to_tileid
from shapely.geometry import shape

from blocks import Tiles, build_blocks, tiles_under
from sources.swisstopo import CACHE, fetch, tile
from vector_tiles import EXTENT, About, join, write

HERE = Path(__file__).parent
OUT = HERE / "cache" / "swisstopo-topo.pmtiles"
PARTS = CACHE / "blocks"
SWITZERLAND = (5.9, 45.8, 10.5, 47.82)
MIN_ZOOM, BLOCK_ZOOM, MAX_ZOOM = 4, 8, 14
BUILDS = 4  # blocks at once
ROCK_FROM = 11  # the drawn rock and scree: coarser they weigh more than all the rest and are a grey haze
Pick = dict | list[tuple[str, dict]] | None

ROADS = {
    "motorway": "motorway",
    "trunk": "motorway",
    "primary": "main",
    "secondary": "main",
    "tertiary": "road",
    "minor": "road",
    "service": "road",
}
WAYS = {"track": "track", "path": "path", "footway": "path", "trail": "path", "via_ferrata": "ferrata", "ferry": "boat"}
LIFTS = {
    "gondola": "people",
    "cable_car": "people",
    "chair_lift": "people",
    "drag_lift": "people",
    "aerialway_goods": "cableway",
}
PLACES = {"city": "town", "town": "town", "village": "village"}  # the rest are hamlets
GROUND = {
    "residential": "built",
    "cemetery": "green",
    "sports": "green",
    "pitch": "green",
    "recreation": "green",
    "quarry": "works",
    "landfill": "works",
}
# Single things with a sign: the sign (the app's vector/signs.ts) and who gives way where they crowd (0: nobody).
SIGNS = {
    "alpine_hut": ("hut", 0),
    "inn": ("inn", 1),
    "waterfall": ("waterfall", 2),
    "cave": ("cave", 2),
    "spring": ("spring", 3),
    "castle": ("castle", 4),
    "ruins": ("ruin", 4),
    "observation_tower": ("tower", 4),
    "railway_station": ("station", 4),
    "cable_car_station": ("liftstation", 4),
    "gondola_station": ("liftstation", 4),
    "chair_lift_station": ("liftstation", 4),
    "place_of_worship": ("church", 5),
    "chapel": ("chapel", 5),
    "parking_public": ("parking", 6),
    "communications_tower": ("mast", 6),
    "monument": ("monument", 7),
    "wayside_shrine": ("wayside", 8),
}


def said(p: dict) -> str:
    """A name. Where two languages have their own, swisstopo gives both ("Gobba di Rollin / Dos de Rollin")."""
    return (p.get("name") or "").strip()


def ground(p: dict) -> Pick:
    kind = GROUND.get(p["class"])
    return [("ground", {"kind": kind})] if kind else None


def cover(p: dict) -> Pick:
    kind, sub = p["class"], p.get("subclass")
    if kind == "wood":
        return [("wood", {"kind": "conifer" if sub == "forest" else "open"})]
    if kind == "ice":
        return [("ice", {"kind": "glacier"})]
    if kind == "wetland":
        return [("marsh", {})]
    return [("ground", {"kind": "green"})] if kind == "grass" else None


def stream(p: dict) -> Pick:
    if p["class"] not in ("river", "stream", "drain") or p.get("brunnel") == "tunnel":
        return None
    return [("stream", ({"dry": 1} if p.get("intermittent") == 1 else {}) | ({"name": said(p)} if said(p) else {}))]


def contour(p: dict) -> Pick:
    """Every 20 m, the 100 m ones heavier, the 10 m ones between for close in. `stone`: on rock and scree, where the paper
    map's lines are grey, not brown."""
    on = p["class"]
    if on == "water" or "lake_depth" in p or "ele" not in p:
        return None
    ele = round(p["ele"])
    grade = {"index": 1} if ele % 100 == 0 else {} if ele % 20 == 0 else {"fine": 1}
    return [("contour", {"ele": ele} | grade | ({"ice": 1} if on == "ice" else {"stone": 1} if on != "land" else {}))]


def way(p: dict) -> Pick:
    kind, over = p["class"], p.get("brunnel")
    if kind in ROADS:
        more = {"tunnel": 1} if over == "tunnel" else {"bridge": 1} if over == "bridge" else {}
        out = [("road", {"kind": ROADS[kind]} | more)]
    elif kind in ("rail", "transit"):
        return [("rail", {"tunnel": 1} if over == "tunnel" else {})]
    elif kind in LIFTS:
        return [("lift", {"kind": LIFTS[kind]})]
    elif kind in WAYS and over != "tunnel":
        out = [("path", {"kind": WAYS[kind]})]
    else:  # `mask_terrain`, which clears the rock beside a path on their map, and lifts no longer there
        return None
    # A marked trail, by its grade: yellow, white-red-white or white-blue-white signs.
    if (grade := p.get("sac_scale")) and kind != "via_ferrata":
        marked = ("path", {"kind": "trail", "grade": {"mountain_hiking": 2, "alpine_hiking": 3}.get(grade, 1)})
        out = [marked] if kind in WAYS and WAYS[kind] == "path" else [*out, marked]
    return out


def number(p: dict) -> Pick:
    return (
        [("road", {"kind": ROADS[p["class"]], "ref": str(p["ref"])})] if p.get("ref") and p["class"] in ROADS else None
    )


def place(p: dict) -> Pick:
    if not said(p) or p["class"] in ("country", "island"):
        return None
    kind, people = PLACES.get(p["class"], "hamlet"), p.get("population") or 0
    return [("place", {"kind": kind, "name": said(p), "size": round(people / 1000, 1)})]


def summit(p: dict) -> Pick:
    """The better known first (swisstopo's rank, 1 to 5), then the higher."""
    if not said(p):
        return None
    ele = round(p["ele"]) if p.get("ele") else None
    kind = "pass" if p["class"] in ("saddle", "mountain_pass") else "peak"
    order = (6 - p.get("rank", 5)) * 10_000 + (ele or 0)
    return [("place", {"kind": kind, "name": said(p), "rank": order} | ({"ele": ele} if ele else {}))]


def spot(p: dict) -> Pick:
    if p["class"] not in ("spot_elevation", "terrain_spot_elevation", "lake_elevation") or "ele" not in p:
        return None
    return [("spot", {"ele": round(p["ele"])} | ({"lake": 1} if p["class"] == "lake_elevation" else {}))]


def area_name(p: dict) -> Pick:
    kind, size = "ice" if p.get("subclass") == "glacier" else "terrain", 9 + min(p.get("size") or 1, 10)
    return [("place", {"kind": kind, "name": said(p), "size": size})] if said(p) else None


def lake_name(p: dict) -> Pick:
    return [("place", {"kind": "lake", "name": said(p), "size": 10 + 2 * (p.get("size") or 0)})] if said(p) else None


def sign(p: dict) -> Pick:
    kind, minor = SIGNS.get(p.get("subclass")) or SIGNS.get(p["class"]) or (None, 0)
    if not kind:
        return None
    return [("stop", {"kind": kind} | ({"minor": minor} if minor else {}) | ({"name": said(p)} if said(p) else {}))]


def line_of(p: dict) -> Pick:
    kind = {"avalanche_protector": "barrier", "power_line": "power"}.get(p["class"])
    return [(kind, {})] if kind else None


# Their layer, and what each thing in it is in ours, bottom first.
LAYERS: dict[str, Callable[[dict], Pick]] = {
    "landuse": ground,
    "landcover": cover,
    "contour_line": contour,
    "water": lambda p: None if p["class"] == "pool" else [("water", {})],
    "waterway": stream,
    "park": lambda p: [("park", {})] if p["class"] == "national_park" else None,
    "construct": lambda p: [("building", {})] if p["class"] in ("dam", "dam_wall") else None,
    "building": lambda p: None if p.get("class") == "underground" else [("building", {})],
    "building_ln": line_of,
    "transportation": way,
    "transportation_name": number,
    "spot_elevation": spot,
    "poi": sign,
    "place": place,
    "mountain_peak": summit,
}
NAMES: dict[str, Callable[[dict], Pick]] = {"area_name": area_name, "water_name": lake_name}
LINES = ("contour", "stream", "path", "road", "rail", "lift", "power")
ABOUT = About(
    "swisstopo-topo",
    "© swisstopo",
    "swisstopo open government data: free, with credit",
    ["land", "wood", "ground", "marsh", "ice", "scree", "hachure", "contour", "water", "stream", "barrier", "park"]
    + ["building", "road", "rail", "path", "power", "lift", "stop", "place", "spot"],
)


def country(layers: dict) -> shapely.Geometry | None:
    """Switzerland and Liechtenstein in this tile, in its own units: the ground, and what the rest is cut to."""
    lands = layers.get("administrative_unit", {"features": []})["features"]
    ours = [shape(f["geometry"]) for f in lands if f["properties"].get("iso_a2") in ("CH", "LI")]
    return shapely.union_all(shapely.make_valid(ours)) if ours else None


def read(data: bytes, wanted: Iterable[str]) -> dict:
    """The layers asked for of a tile. Reading the rest too would take most of the time."""
    if not data:
        return {}
    their = vector_tile_pb2.tile()
    their.ParseFromString(data)
    some = vector_tile_pb2.tile()
    for layer in their.layers:
        if layer.name in wanted:
            some.layers.add().CopyFrom(layer)
    return mapbox_vector_tile.decode(some.SerializeToString())


class Name(NamedTuple):
    """A name on the map. Tiles cut one written along a line into pieces, each with the box of the whole (`box`)."""

    geom: shapely.Geometry
    layer: str
    props: dict
    box: str | None


@lru_cache(4096)
def names_in(t: mercantile.Tile) -> list[Name]:
    """The names in one of their tiles, in its units."""
    theirs = read(tile("base", t), NAMES)
    return [
        Name(shape(f["geometry"]), *picked[0], f["properties"].get("bbox_coord"))
        for name, pick in NAMES.items()
        for f in theirs.get(name, {"features": []})["features"]
        if (picked := pick(f["properties"]))
    ]


def names(t: mercantile.Tile) -> list[Name]:
    """The names for a tile. Zooms 12 and 13 also get those of the next, which the paper map has at that scale; where they
    crowd, the app leaves out the smaller."""
    own = names_in(t)
    if t.z not in (12, 13):
        return own
    have, more = {n.props["name"] for n in own}, []
    for child in mercantile.children(t):
        at = [child.x % 2 / 2, (1 - child.y % 2) / 2, 0.5, 0.5]
        more += [n._replace(geom=moved(n.geom, *at)) for n in names_in(child) if n.props["name"] not in have]
    # A name along a line comes in up to four pieces here.
    whole: dict[tuple, list[Name]] = {}
    for i, n in enumerate(more):
        whole.setdefault((n.props["name"], n.box) if n.geom.geom_type != "Point" else (i,), []).append(n)
    return own + [n[0]._replace(geom=shapely.union_all([q.geom for q in n])) for n in whole.values()]


def moved(g: shapely.Geometry, x: float, y: float, sx: float, sy: float) -> shapely.Geometry:
    return shapely.transform(g, lambda c: c * [sx, sy] + [x * EXTENT, y * EXTENT])


def standing(n: Name, t: mercantile.Tile) -> tuple[shapely.Point, dict] | None:
    """Where a name written along a line stands, and its turn: the point of the line nearest the middle of the whole. Only
    one tile gets it: all that hold a piece are asked."""
    if n.geom.geom_type == "Point":
        return n.geom, n.props
    if not n.box:
        return None
    box = [float(v) for v in n.box.replace("[", "").replace("]", "").split(",")]
    at = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
    c, (x, y) = mercantile.tile(*at, t.z), mercantile.xy(*at)
    around = sorted((max(abs(q.x - c.x), abs(q.y - c.y)), q) for q in mercantile.tiles(*box, zooms=[t.z]))
    best = None
    for ring, q in around:  # outwards from the middle, until nothing further out can be nearer
        if best and best[0] <= (ring - 1) * EXTENT:
            break
        b = mercantile.xy_bounds(q)
        size = b.right - b.left
        middle = shapely.Point((x - b.left) / size * EXTENT, (y - b.bottom) / size * EXTENT)
        for piece in names(q):
            if piece.box != n.box or piece.props["name"] != n.props["name"] or piece.geom.geom_type == "Point":
                continue
            for line in shapely.get_parts(shapely.clip_by_rect(piece.geom, 0, 0, EXTENT, EXTENT)):
                if line.geom_type == "LineString" and line.length:
                    far = line.distance(middle)
                    if best is None or far < best[0]:
                        best = far, q, line, line.project(middle)
    if best is None or best[1] != t:
        return None
    _, _, line, at = best
    a, b = (line.interpolate(max(0, min(line.length, at + d))) for d in (-150, 150))
    turn = -math.degrees(math.atan2(b.y - a.y, b.x - a.x))  # clockwise, and never upside down
    turn = (turn + 90) % 180 - 90
    return line.interpolate(at), n.props | ({"turn": round(turn)} if abs(turn) >= 3 else {})


def whole_lines(features: list[dict]) -> list[dict]:
    """The lines that say the same, end to end as one, so that dashes run on and names have room."""
    same: dict[tuple, list[dict]] = {}
    for f in features:
        same.setdefault(tuple(sorted(f["properties"].items())), []).append(f)
    out = []
    for fs in same.values():
        lines = [p for f in fs for p in shapely.get_parts(f["geometry"])]
        lines = shapely.get_parts(shapely.line_merge(shapely.multilinestrings(lines)))
        out += [{"geometry": g, "properties": fs[0]["properties"]} for g in lines]
    return out


def strokes(data: bytes, inside: shapely.Geometry | None) -> dict[str, bytes]:
    """The drawn rock and the scree. Away from the border the layers are taken as they are, unread: they are most of it."""
    if inside is None:
        their = vector_tile_pb2.tile()
        their.ParseFromString(data)
        out = {}
        for layer in their.layers:
            if layer.name in ("hachure", "scree"):
                one = vector_tile_pb2.tile()
                one.layers.add().CopyFrom(layer)
                out[layer.name] = one.SerializeToString()
        return out
    out = {}
    for name, layer in read(data, ("hachure", "scree")).items():
        geoms = np.array([shape(f["geometry"]) for f in layer["features"]])
        keep = np.flatnonzero(
            shapely.contains_properly(inside, shapely.centroid(geoms))
        )  # strokes are small: whole or not
        fs = [{"geometry": geoms[i], "properties": layer["features"][i]["properties"]} for i in keep]
        if fs:
            out[name] = mapbox_vector_tile.encode({"name": name, "features": fs}, default_options={"extents": EXTENT})
    return out


def make(t: mercantile.Tile) -> tuple[int, bytes, dict[str, int]] | None:
    """One tile of ours from theirs."""
    data = tile("base", t)
    if not data:
        return None
    theirs = read(data, {*LAYERS, "administrative_unit"})
    land = country(theirs)
    if land is None or land.is_empty:
        return None
    shapely.prepare(land)
    whole = land.covers(shapely.box(0, 0, EXTENT, EXTENT))
    ours: dict[str, list[dict]] = {"land": [{"geometry": p, "properties": {}} for p in shapely.get_parts(land)]}
    ours["land"] = [f for f in ours["land"] if f["geometry"].geom_type == "Polygon"]
    for name, pick in LAYERS.items():
        for f in theirs.get(name, {"features": []})["features"]:
            if not (picked := pick(f["properties"])):
                continue
            g = shape(f["geometry"])
            if g.geom_type == "Point":
                if not (0 <= g.x < EXTENT and 0 <= g.y < EXTENT and land.contains(g)):
                    continue
            elif not whole and not land.contains_properly(g):
                dims = shapely.get_dimensions(g)
                parts = shapely.get_parts(shapely.intersection(shapely.make_valid(g), land))
                parts = [p for p in shapely.get_parts(parts) if shapely.get_dimensions(p) == dims and not p.is_empty]
                if not parts:
                    continue
                g = (shapely.multipolygons if dims == 2 else shapely.multilinestrings)(parts)
            for layer, props in picked:
                ours.setdefault(layer, []).append({"geometry": g, "properties": props})
    for n in names(t):
        if (at := standing(n, t)) and 0 <= at[0].x < EXTENT and 0 <= at[0].y < EXTENT and land.contains(at[0]):
            ours.setdefault(n.layer, []).append({"geometry": at[0], "properties": at[1]})
    for n in LINES:
        if n in ours:
            ours[n] = whole_lines(ours[n])
    packed = {
        n: mapbox_vector_tile.encode({"name": n, "features": fs}, default_options={"extents": EXTENT})
        for n, fs in ours.items()
        if fs
    }
    if t.z >= ROCK_FROM and (relief := tile("relief", t)):
        packed |= strokes(relief, None if whole else land)
    data = gzip.compress(b"".join(packed.values()), 9)
    return zxy_to_tileid(t.z, t.x, t.y), data, {n: len(d) for n, d in packed.items()}


def build(block: mercantile.Tile) -> Tiles:
    return [m for z in range(BLOCK_ZOOM, MAX_ZOOM + 1) for t in tiles_under(block, z) if (m := make(t))]


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("WEST", "SOUTH", "EAST", "NORTH"))
    ap.add_argument("--fetch", action="store_true", help="download the two sets whole (2.5 GB)")
    ap.add_argument("--again", action="store_true", help="make the blocks anew")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    box = args.bbox or SWITZERLAND
    coarse = sorted(m[:2] for t in mercantile.tiles(*box, zooms=range(MIN_ZOOM, BLOCK_ZOOM)) if (m := make(t)))
    if args.bbox:  # a try: only the box's own tiles, not whole blocks
        with ThreadPoolExecutor(8) as pool:
            wanted = [t for t in mercantile.tiles(*box, zooms=range(BLOCK_ZOOM, MAX_ZOOM + 1))]
            list(pool.map(lambda t: [tile(s, t) for s in ("base", "relief")], wanted))
        done = [m for t in wanted if (m := make(t))]
        sizes: Counter[str] = Counter()
        for *_, layers in done:
            sizes.update(layers)
        write(args.out, sorted([*coarse, *(m[:2] for m in done)]), tuple(box), ABOUT, MIN_ZOOM)
        print(f"{args.out}: {len(done)} tiles, {args.out.stat().st_size / 1e6:.1f} MB; kB unzipped by layer:")
        print({n: round(s / 1e3) for n, s in sizes.most_common()})
        return
    if args.fetch:
        fetch()
    if any(not (CACHE / f"{s}.mbtiles").exists() for s in ("base", "relief")):
        raise SystemExit("All of Switzerland needs the two sets, 2.5 GB: run with --fetch, or try a --bbox.")
    parts = build_blocks(
        mercantile.tiles(*box, zooms=[BLOCK_ZOOM]), build, PARTS, ABOUT, range(BLOCK_ZOOM, MAX_ZOOM + 1), BUILDS,
        again=args.again,
    )  # fmt: skip
    join(parts, args.out, ABOUT, coarse)


if __name__ == "__main__":
    main()
