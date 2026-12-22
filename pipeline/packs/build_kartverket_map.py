"""Norway's topo map as our own vector tiles (`kartverket-n50`), from Kartverket's open data (docs/PLAN-norway-map.md).

- N50 Kartdata, the data of Norway's 1:50,000 map: everything but the finer contour lines and the winter routes.
- DTM1, the 1 m terrain model made from laser scans: contour lines every 5 m from zoom 13. Its files hold coarser copies
  of themselves, and only the 4 m one is read (about 40 MB of a square's 1 GB), between detailed and smooth.
- Tur- og friluftsruter: marked winter routes and ski tracks.
- Zooms 4 to 10 come from the data for those scales (kartverket_overview.py, run first).

All CC BY 4.0 (credit: Kartverket), from nedlasting.geonorge.no into cache/kartverket/. For all of Norway about 79 GB of
terrain is read once and 4 GB downloaded: ask the maintainer first. The terrain is never on disk: a square is read into
memory, made into contour lines (about 3 MB, kept in cache/kartverket/lines/) and dropped. The map is made in blocks (a
tile of zoom 10 each, kept in cache/kartverket/blocks/) and joined at the end. A run that stopped goes on where it was;
to make the map again from new data or with new layers, delete the blocks.

Usage:
  uv run build_kartverket_map.py                             # all of Norway
  uv run build_kartverket_map.py --bbox 8.2 61.5 8.6 61.7    # only the blocks that touch a box: a map of those alone
"""

from __future__ import annotations

import argparse
import math
import multiprocessing
import re
import resource
import time
import zipfile
from concurrent.futures import ProcessPoolExecutor, as_completed
from itertools import pairwise
from pathlib import Path

import contourpy
import mercantile
import numpy as np
import pyogrio
import rasterio
import requests
import shapely
from pmtiles.reader import MmapSource, all_tiles
from pmtiles.tile import tileid_to_zxy, zxy_to_tileid
from pyproj import Transformer

from regions import download, mark, read
from vector_tiles import MAX_ZOOM, About, Features, Layer, cut, join, joined, write

HERE = Path(__file__).parent
CACHE = HERE / "cache" / "kartverket"
OUT = HERE / "cache" / "kartverket-n50.pmtiles"
OVERVIEW = CACHE / "overview.pmtiles"  # the coarser zooms (kartverket_overview.py)
SITE = "https://nedlasting.geonorge.no"
UTM33, MERCATOR = 25833, 3857
LOW = 11  # the first zoom made here; the coarser ones come from OVERVIEW
TERRAIN_FROM = 13  # the zoom our own contour lines take over from N50's at
BUILDS = 4

SQUARE, CELL = 15000, 5  # metres; the files reach 5 m past their square on each side
SMOOTH = 0.7  # cells: takes out the scan's own noise and the smallest boulders; more would smear the cliffs
READS = 3  # squares at a time, each about 0.5 GB of memory; with six the server slowed down

ROADS = {"E": ("main", 11), "R": ("main", 11), "F": ("main", 11), "K": ("road", 12), "P": ("road", 12)}
HUTS = {"Betjent": ("hut", 11), "Selvbetjent": ("hut", 11), "Ubetjent": ("hut", 11), "Rastebu": ("shelter", 12)}
# Kartverket's groups of names as our kinds, and those of single types that differ from their group. The rest is terrain.
NAMES = {
    "rennendeVann": "river",
    "stilleståendeVann": "lake",
    "farvann": "lake",
    "isOgPermafrost": "ice",
    "våtmark": "marsh",
    "gardsbebyggelse": "hamlet",
    "bebyggelsesområder": "hamlet",
    "bolighus": "hamlet",
    "næring": "facility",
    "kulturinstitusjoner": "facility",
    "institusjoner": "facility",
    "kulturminner": "note",
    "samferdselsanlegg": "note",
    "bane": "note",
    "veg": "note",
    "navigasjon": "note",
}
TYPES = {"by": "town", "tettsted": "town", "tettbebyggelse": "village", "bydel": "village"} | dict.fromkeys(
    ("bygdelagBygd", "grend", "tettsteddel"), "village"
)
CHURCHES = {671, 672}  # the building types: churches and chapels


def road(ty: str, category: str, number: float, medium: str):
    if not (ty or "").lower().endswith("bilveg"):  # paths and ferries
        return None
    kind, zoom = ROADS.get(category, ("road", 12))
    said: dict = {}
    if category in ("E", "R", "F"):  # the counties' roads too: red and numbered on Kartverket's map
        said = {} if math.isnan(number) else {"ref": f"{'E' if category == 'E' else ''}{int(number)}"}
    return zoom, {"kind": kind} | said | over(medium)


def over(medium: str) -> dict:
    """Of a road or a railway: in a tunnel, on a bridge."""
    return {"tunnel": 1} if medium in ("U", "B") else {"bridge": 1} if medium == "L" else {}


def path(ty: str, marked: str, medium: str):
    if medium == "U":
        return None
    if ty in ("bilferje", "passasjerferje"):
        return LOW, {"kind": "boat"}
    if ty == "sti":
        return (11, {"kind": "trail"}) if marked == "JA" else (12, {"kind": "path"})
    return (12, {"kind": "track"}) if ty in ("traktorveg", "gangOgSykkelveg") else None


def contour(ty: str, height: float, medium: str):
    ele = int(height)
    if ele % 20 or ty == "Hjelpekurve":
        return None
    props = {"ele": ele} | ({"ice": 1} if medium == "I" else {})
    return LOW, props | ({"index": 1} if ele % 100 == 0 else {})


def airport(ty: str, kind: str):
    if ty != "Lufthavn":
        return None
    return (13, {"kind": "heliport", "minor": 2}) if kind == "H" else (LOW, {"kind": "airport"})


def sign(ty: str, building: float):
    if ty == "Bygning" and building in CHURCHES:
        return 13, {"kind": "church", "minor": 1}
    kind, minor = {
        "Campingplass": ("camping", 2),
        "Parkeringsområde": ("parking", 3),
        "MastTele": ("mast", 4),
        "Vindkraftverk": ("turbine", 2),
    }.get(ty, ("", 0))
    return (13, {"kind": kind, "minor": minor}) if kind else None


def lake_height(ty: str, height: float, area: float):
    if ty not in ("Innsjø", "InnsjøRegulert") or math.isnan(height) or area < 60_000:
        return None
    return (LOW if area > 2e6 else 12 if area > 3e5 else 13), {"ele": round(height), "lake": 1}


def only(kinds: set[str], zoom: int, props: dict):
    return lambda t: (zoom, props) if t in kinds else None


TY = ["objtype"]
GROUND = "N50_Arealdekke_omrade"
GREENS = {"Park", "Gravplass", "SportIdrettPlass", "Golfbane"}
WORKS = {"Industriområde", "Rullebane", "Steinbrudd", "Steintipp"}
WATER = {"Innsjø", "InnsjøRegulert", "Elv", "Havflate"}
QUAYS = {"Molo", "Pir", "KaiBrygge", "Flytebrygge"}
CONTOUR = Layer("contour", "N50_Høyde_senterlinje", ["objtype", "hoyde", "medium"], contour)
N50 = [
    Layer("land", "N50_AdministrativeOmråder_omrade", TY, lambda _: (LOW, {})),
    Layer("wood", GROUND, TY, only({"Skog"}, LOW, {"kind": "conifer"}), min_area=12),
    Layer("ground", GROUND, TY, only({"DyrketMark"}, LOW, {"kind": "farm"}), min_area=12),
    Layer("ground", GROUND, TY, only({"Tettbebyggelse"}, LOW, {"kind": "built"}), min_area=12),
    Layer("ground", GROUND, TY, only({"BymessigBebyggelse"}, LOW, {"kind": "city"}), min_area=12),
    Layer("ground", GROUND, TY, only(GREENS, 12, {"kind": "green"}), min_area=12),
    Layer("ground", GROUND, TY, only(WORKS, LOW, {"kind": "works"}), min_area=12),
    Layer("ground", GROUND, TY, only({"Alpinbakke"}, LOW, {"kind": "piste"}), min_area=12),
    Layer("marsh", GROUND, TY, only({"Myr"}, LOW, {}), min_area=12),
    Layer("ice", GROUND, TY, only({"SnøIsbre"}, LOW, {"kind": "glacier"}), min_area=12),
    Layer("water", GROUND, TY, only(WATER, LOW, {}), min_area=12),
    Layer("stream", "N50_Arealdekke_senterlinje", TY, only({"ElvBekk"}, LOW, {})),
    CONTOUR,
    Layer("park", "N50_Restriksjonsområder_grense", TY, only({"Naturverngrense"}, LOW, {})),
    Layer("path", "N50_Samferdsel_senterlinje", ["typeveg", "rutemerking", "medium"], path),
    Layer("road", "N50_Samferdsel_senterlinje", ["typeveg", "vegkategori", "vegnummer", "medium"], road),
    Layer(
        "rail",
        "N50_Samferdsel_senterlinje",
        ["objtype", "medium"],
        lambda t, m: (LOW, over(m)) if t == "Bane" else None,
    ),
    Layer("dam", "N50_BygningerOgAnlegg_senterlinje", TY, only({"Dam"}, 12, {})),
    Layer("dam", "N50_BygningerOgAnlegg_senterlinje", TY, only(QUAYS, 13, {"kind": "quay"})),
    Layer("path", "N50_BygningerOgAnlegg_senterlinje", TY, only({"Lysløype"}, 12, {"kind": "ski"})),
    Layer("lift", "N50_BygningerOgAnlegg_senterlinje", TY, only({"Skitrekk", "Taubane"}, 12, {"kind": "lift"})),
    Layer("power", "N50_BygningerOgAnlegg_senterlinje", TY, only({"LuftledningLH"}, 12, {})),
    Layer(
        "stop",
        "N50_BygningerOgAnlegg_posisjon",
        ["betjeningsgrad"],
        lambda b: (HUTS[b][1], {"kind": HUTS[b][0]}) if b in HUTS else None,
    ),
    Layer("stop", "N50_BygningerOgAnlegg_posisjon", ["objtype", "bygningstype"], sign),
    Layer("stop", "N50_Samferdsel_posisjon", TY, only({"Stasjon"}, 13, {"kind": "station", "minor": 1})),
    Layer("stop", "N50_Arealdekke_posisjon", TY, only({"Foss"}, 13, {"kind": "waterfall", "minor": 2})),
    Layer("stop", "N50_Arealdekke_posisjon", ["objtype", "lufthavntype"], airport),
    Layer("spot", GROUND, ["objtype", "hoyde", "SHAPE_Area"], lake_height, point=True),
    Layer(
        "building",
        "N50_BygningerOgAnlegg_posisjon",
        ["objtype", "betjeningsgrad"],
        lambda t, b: (13, {}) if t == "Bygning" and b not in HUTS else None,
    ),
    Layer("building", "N50_BygningerOgAnlegg_omrade", TY, only({"Bygning"}, 13, {})),
    Layer(
        "spot",
        "N50_Høyde_posisjon",
        ["objtype", "hoyde"],
        lambda _, h: None if math.isnan(h) else (12, {"ele": round(h)}),
    ),
]
WINTER = Layer("path", "skiloype_senterlinje", TY, lambda _: (LOW, {"kind": "winter"}))
HEIGHT = Layer("height", "", [], lambda: None)
PLACE = Layer("place", "", [], lambda: None)
TINTS = [900, 1200, 1500, 1800]  # the heights the ground turns browner at
UNITED = {
    "land",
    "wood",
    "marsh",
    "ice",
    "water",
}  # cut in pieces, as at the municipalities' borders: put together again
JOINED = {"rail", "dam", "path", "road", "stream", "power", "contour", "park"}
ABOUT = About(
    "kartverket-n50",
    "© Kartverket (CC BY 4.0)",
    "CC-BY-4.0",
    list(dict.fromkeys([*(x.name for x in N50), "height", "place"])),
)


def fetch(folder: str, start: str) -> Path:
    """A data set for all of Norway: its geodatabase, unpacked."""
    name = Path(folder).name
    out = CACHE / "national" / name
    if not any(out.glob("*.gdb")):
        file = f"{start}_0000_Norge_25833_{name}_FGDB.zip"
        got = download(f"{SITE}/geonorge/{folder}/FGDB/{file}", out.with_suffix(".zip"))
        part = out.with_suffix(".part")
        with zipfile.ZipFile(got) as z:
            z.extractall(part)
        part.rename(out)
        got.unlink()
    return next(out.glob("*.gdb"))


def n50() -> Path:
    return fetch("Basisdata/N50Kartdata", "Basisdata")


def routes() -> Path:
    return fetch("Friluftsliv/TurOgFriluftsruter", "Friluftsliv")


def corner(square: tuple[int, int]) -> tuple[int, int]:
    """A square's south-west corner in UTM 33: the file 33-116-128 starts at 140430, 6846000."""
    return 140430 + (square[0] - 116) * SQUARE, 6846000 + (square[1] - 128) * SQUARE


def terrain(square: tuple[int, int]) -> np.ndarray:
    """A square's heights every CELL metres from its south-west corner to its north-east one, both edges with it, y
    rising: from the 4 m copy inside its file. NaN where there are none."""
    x, y = corner(square)
    with (
        rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", GDAL_HTTP_MAX_RETRY=8, GDAL_HTTP_RETRY_DELAY=3),
        rasterio.open(f"/vsicurl/{SITE}/hoydedata/DTM1/33-{square[0]}-{square[1]}.tif", overview_level=1) as d,
    ):
        if tuple(d.bounds) != (x - 5, y - 5, x + SQUARE + 5, y + SQUARE + 5):
            raise RuntimeError(f"square {square} lies at {d.bounds}, not where its number says")
        coarse = d.read(1, masked=True).filled(np.nan)
    # The copy takes one of the 1 m heights for each cell, the first, not their mean: cell i is the height at metre i / k.
    # Read as means, the contour lines would lie too far south and east. A cell more on each side is for the smoothing.
    k = coarse.shape[0] / (SQUARE + 10)
    at = (np.arange(-1, SQUARE / CELL + 2) * CELL + 5 - 0.5) * k
    i = np.minimum(at.astype(int), coarse.shape[0] - 2)  # the last cell's height is a little short of the edge
    f = (at - i).astype(np.float32)
    grid = coarse[i] * (1 - f)[:, None] + coarse[i + 1] * f[:, None]
    grid = (grid[:, i] * (1 - f) + grid[:, i + 1] * f)[::-1]
    r = math.ceil(3 * SMOOTH)
    weights = np.exp(-(np.arange(-r, r + 1) ** 2) / 2 / SMOOTH**2).astype(np.float32)
    weights /= weights.sum()
    # Only of the heights there are, so that the ground isn't lost along the border, where the data ends.
    gone = np.isnan(grid)
    grid, share = np.where(gone, 0, grid), (~gone).astype(np.float32)
    for axis in (0, 1):
        pad = [(r, r) if a == axis else (0, 0) for a in (0, 1)]
        grid, share = (
            sum(w * p.take(range(n, n + grid.shape[axis]), axis) for n, w in enumerate(weights))
            for p in (np.pad(grid, pad, mode="edge"), np.pad(share, pad, mode="edge"))
        )
    grid = np.where(gone, np.nan, grid / np.maximum(share, 1e-6)).astype(np.float32)
    return grid[1:-1, 1:-1]


def lines_file(square: tuple[int, int]) -> Path:
    return CACHE / "lines" / f"{square[0]}-{square[1]}.npz"


def contours(z: np.ndarray) -> dict[int, np.ndarray]:
    """The lines every 5 m above the sea, by height, in metres from the grid's corner. Drawn piece by piece, each only at
    the heights it has, and put end to end: many times faster than every height over the whole square."""
    found: dict[int, list] = {}
    step = 200
    for j in range(0, z.shape[0] - 1, step):
        for i in range(0, z.shape[1] - 1, step):
            piece = z[j : j + step + 1, i : i + step + 1]
            if np.isnan(piece).all():
                continue
            x, y = ((np.arange(n) + at) * float(CELL) for n, at in ((piece.shape[1], i), (piece.shape[0], j)))
            gen = contourpy.contour_generator(x, y, np.ma.masked_invalid(piece), line_type=contourpy.LineType.Separate)
            for ele in range(max(5, math.ceil(np.nanmin(piece) / 5) * 5), math.ceil(np.nanmax(piece)), 5):
                found.setdefault(ele, []).extend(shapely.linestrings(p) for p in gen.lines(ele) if len(p) > 1)
    return {
        e: shapely.get_parts(shapely.line_merge(shapely.multilinestrings(g))) for e, g in sorted(found.items()) if g
    }


def once(geoms: np.ndarray) -> np.ndarray:
    """Lines on the 10 cm grid they are kept on. Round a ridge narrower than that a line goes out and back over itself:
    that stretch is kept once."""
    geoms = shapely.transform(geoms, lambda c: np.round(c, 1))
    simple = shapely.is_simple(geoms)
    mended = [shapely.get_parts(shapely.line_merge(shapely.unary_union(g))) for g in geoms[~simple]]
    return np.concatenate([geoms[simple], *mended])


def make_lines(square: tuple[int, int]) -> str:
    """A square's contour lines and height tints, kept: whole or not there. In decimetres from its corner, each point as
    its step from the one before, which packs small."""
    start = time.time()
    z = terrain(square)
    read = time.time() - start
    kinds: dict[str, tuple[list[np.ndarray], list[int]]] = {"line": ([], []), "tint": ([], [])}
    if not np.isnan(z).all():
        for ele, found in contours(z).items():
            # A ring of a few metres is a boulder or a leftover of the scan, not a hill.
            keep = [g for g in found if g.length > 80 or not g.is_ring]
            for g in once(shapely.simplify(np.array(keep, dtype=object), 0.6)):
                kinds["line"][0].append(shapely.get_coordinates(g))
                kinds["line"][1].append(ele)
        wide = z[::10, ::10]
        x = np.arange(wide.shape[0]) * CELL * 10
        gen = contourpy.contour_generator(x, x, np.ma.masked_invalid(wide), fill_type=contourpy.FillType.OuterOffset)
        for above in TINTS:
            for points, offsets in zip(*gen.filled(above, 9999), strict=True):
                for n, (a, b) in enumerate(pairwise(offsets)):
                    kinds["tint"][0].append(points[a:b])
                    kinds["tint"][1].append(above if n == 0 else -above)  # below zero: a hole in the one before
    said = {}
    for kind, (parts, values) in kinds.items():
        points = np.round(np.concatenate(parts) * 10).astype(np.int32) if parts else np.empty((0, 2), np.int32)
        said |= {f"{kind}_{n}": np.diff(points[:, i], prepend=0) for i, n in enumerate("xy")}
        said |= {f"{kind}_n": np.array([len(p) for p in parts], np.int32), f"{kind}_of": np.array(values, np.int16)}
    out = lines_file(square)
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_suffix(".part.npz")
    np.savez_compressed(part, **said)
    part.rename(out)
    count, size = len(kinds["line"][0]), out.stat().st_size / 1e6
    return f"{square}: {count} lines, {size:.1f} MB, read in {read:.0f} s, made in {time.time() - start - read:.0f} s"


def kept(square: tuple[int, int], kind: str) -> tuple[list[np.ndarray], np.ndarray]:
    """What make_lines kept of a kind, in UTM 33."""
    with np.load(lines_file(square)) as f:
        points = np.column_stack([np.cumsum(f[f"{kind}_{n}"], dtype=np.int64) for n in "xy"]) / 10 + corner(square)
        return np.split(points, np.cumsum(f[f"{kind}_n"])[:-1]) if len(points) else [], f[f"{kind}_of"]


def all_squares() -> list[tuple[int, int]]:
    """Every square with heights in it: a file of 4 MB is an empty one, out at sea."""
    page = requests.get(f"{SITE}/hoydedata/DTM1/", timeout=60).text
    files = re.findall(r'href="33-(\d+)-(\d+)\.tif".*?(\d+)\s*$', page, re.MULTILINE)
    return [(int(x), int(y)) for x, y, size in files if int(size) > 4_000_000]


def lines(squares: list[tuple[int, int]]) -> None:
    """The contour lines of the squares that have none yet. One that fails doesn't stop the rest."""
    left = [s for s in squares if not lines_file(s).exists()]
    if not left:
        return
    print(f"{len(left)} of {len(squares)} squares to read, about {len(left) * 0.04:.0f} GB", flush=True)
    start, failed = time.time(), []
    fresh = multiprocessing.get_context("spawn")
    with ProcessPoolExecutor(READS, fresh, max_tasks_per_child=8) as pool:
        jobs = {pool.submit(make_lines, s): s for s in left}
        for n, job in enumerate(as_completed(jobs), 1):
            if job.exception():
                failed.append(jobs[job])
            said = f"{jobs[job]}: FAILED, {job.exception()!r}" if job.exception() else job.result()
            print(f"{n}/{len(left)} {said}, {(time.time() - start) / 60:.1f} min in", flush=True)
    if failed:
        raise SystemExit(f"{len(failed)} squares failed: {failed}. Run it again to go on with those.")


def to_mercator(geoms: np.ndarray) -> np.ndarray:
    t = Transformer.from_crs(UTM33, MERCATOR, always_xy=True)
    return shapely.transform(geoms, lambda c: np.column_stack(t.transform(c[:, 0], c[:, 1])))


def under(box: tuple[float, ...]) -> list[tuple[int, int]]:
    """The squares a box (UTM 33) touches."""
    (x0, y0), (x1, y1) = (((x - 140430) // SQUARE + 116, (y - 6846000) // SQUARE + 128) for x, y in (box[:2], box[2:]))
    return [(x, y) for x in range(int(x0), int(x1) + 1) for y in range(int(y0), int(y1) + 1)]


def on(box: tuple[float, ...]) -> list[tuple[int, int]]:
    """Those that have contour lines."""
    return [s for s in under(box) if lines_file(s).exists()]


def meet(lines: list[tuple[int, np.ndarray]]) -> None:
    """Lines of two squares end up to a few metres apart on the edge between them, as each file's coarse copy takes other
    heights. Brings two ends of one height within 6 m of each other together, in place."""
    ends: dict[tuple, list[tuple[float, int, int]]] = {}
    for n, (ele, points) in enumerate(lines):
        for end in (0, -1):
            for axis, first in ((0, 140430), (1, 6846000)):
                if (points[end, axis] - first) % SQUARE == 0:
                    ends.setdefault((ele, axis, points[end, axis]), []).append((points[end, 1 - axis], n, end))
    for (_, axis, edge), found in ends.items():
        found.sort()
        n = 0
        while n < len(found) - 1:
            (a, line, end), (b, other, other_end) = found[n : n + 2]
            # From either side of the edge: the lines' middles lie on different sides of it.
            sides = [lines[i][1][:, axis].mean() > edge for i in (line, other)]
            if b - a < 6 and sides[0] != sides[1]:
                lines[line][1][end, 1 - axis] = lines[other][1][other_end, 1 - axis] = (a + b) / 2
                n += 1
            n += 1


def our_contours(box: tuple[float, ...], ice: np.ndarray, water: np.ndarray) -> Features | None:
    """Contour lines every 5 m: 100 m (`index`) and 20 m from zoom 13, 10 m (`fine`) and 5 m (`finest`) from 14. Blue on
    N50's glaciers, none across its lakes."""
    found: list[tuple[int, np.ndarray]] = []
    for square in on(box):
        for points, ele in zip(*kept(square, "line"), strict=True):
            low, high = points.min(axis=0), points.max(axis=0)
            if low[0] <= box[2] and low[1] <= box[3] and high[0] >= box[0] and high[1] >= box[1]:
                found.append((int(ele), points))
    meet(found)
    props, zooms = [], []
    for ele, _ in found:
        said = {"index": 1} if ele % 100 == 0 else {} if ele % 20 == 0 else {"fine" if ele % 10 == 0 else "finest": 1}
        props.append({"ele": ele} | said)
        zooms.append(TERRAIN_FROM if ele % 20 == 0 else MAX_ZOOM)
    if not props:
        return None
    f = joined(
        Features(CONTOUR, to_mercator(np.array([shapely.linestrings(p) for _, p in found])), props, np.array(zooms))
    )
    if len(water):
        f = mark(f, water, "lake")
        dry = [i for i, p in enumerate(f.props) if "lake" not in p]
        f = Features(CONTOUR, f.geoms[dry], [f.props[i] for i in dry], f.zooms[dry])
    return mark(f, ice, "ice") if len(ice) else f


def tints(box: tuple[float, ...]) -> Features | None:
    """The ground above each of TINTS, for the zooms further out."""
    geoms, props = [], []
    for square in on(box):
        rings: list[tuple[int, list[np.ndarray]]] = []
        for points, above in zip(*kept(square, "tint"), strict=True):
            if above > 0:
                rings.append((int(above), [points]))
            else:
                rings[-1][1].append(points)
        geoms += [shapely.Polygon(r[0], r[1:]) for _, r in rings]
        props += [{"above": above} for above, _ in rings]
    if not geoms:
        return None
    return Features(HEIGHT, to_mercator(shapely.make_valid(np.array(geoms))), props, np.full(len(geoms), LOW))


def names(source: Path, box: tuple[float, ...] | None, data: str = "N50") -> list[tuple]:
    """A data set's names as they stand on the map: (place, middle, Kartverket's type, our kind, whole name, letter
    height, turn). The data has each line of a name by itself ("Skards-", "tinden") with the whole name beside it."""
    columns = [
        "TextString",
        "FontSize",
        "Angle",
        "objtype",
        "fulltekst",
        "stedsnummer",
        "navneobjektgruppe",
        "navneobjekttype",
    ]
    meta, _, wkb, values = pyogrio.raw.read(
        source, layer=f"{data}_Stedsnavn_tekstplassering", columns=columns, bbox=box
    )
    order = {n: i for i, n in enumerate(meta["fields"])}
    to_deg = Transformer.from_crs(UTM33, 4326, always_xy=True)
    found: dict[tuple, dict] = {}
    for geom, *row in zip(shapely.from_wkb(wkb), *(values[order[c]].tolist() for c in columns), strict=True):
        text, size, angle, ty, whole, place, group, sort = row
        if ty != "StedsnavnTekst" or not text or geom is None:
            continue
        whole, text = " ".join((whole or text).split()), text.strip()
        e = found.setdefault(
            (place, whole),
            {
                "parts": {},
                "own": [],
                "size": size,
                "angle": angle,
                "sort": sort,
                "kind": TYPES.get(sort) or NAMES.get(group, "terrain"),
            },
        )
        if text == whole:
            e["own"].append((geom.centroid, angle))  # whole where it stands; a long river has several
        else:
            e["parts"].setdefault(text, geom.centroid)
    placed = []
    for (place, whole), e in found.items():
        at = e["own"]
        if not at:
            points = list(e["parts"].values())
            at = [(shapely.Point(np.mean([p.x for p in points]), np.mean([p.y for p in points])), e["angle"])]
        for point, angle in at:
            lon, lat = to_deg.transform(point.x, point.y)
            # Counted against the clock from the grid's east, which itself is turned against true east.
            turn = -(angle - (lon - 15) * math.sin(math.radians(lat)))
            placed.append((place, point, e["sort"], e["kind"], whole, e["size"], round(turn)))
    return placed


def places(source: Path, box: tuple[float, ...]) -> Features | None:
    geoms, props, zooms = [], [], []
    x0, y0, x1, y1 = box
    # From further round than the block: a name's lines may stand on both sides of its edge.
    for _, point, _, kind, name, size, turn in names(source, (x0 - 4000, y0 - 4000, x1 + 4000, y1 + 4000)):
        geoms.append(point)
        # Kartverket's letters go from 6 to 14 points; our drawing counts 10 to 30.
        said = {"kind": kind, "name": name, "size": round(min(30, max(10, 10 + (size - 6.5) * 2.7)))}
        props.append(said | ({"turn": turn} if abs(turn) >= 5 else {}))
        zooms.append(11 if size >= 9 or kind == "town" or kind == "ice" and size >= 7 else 12 if size >= 7.4 else 13)
    return Features(PLACE, to_mercator(np.array(geoms)), props, np.array(zooms)) if geoms else None


def whole(f: Features) -> Features:
    """Areas of one kind as one, without the municipalities' borders in them."""
    parts = shapely.get_parts(shapely.union_all(shapely.make_valid(f.geoms), grid_size=0.1))
    parts = parts[shapely.get_type_id(parts) == shapely.GeometryType.POLYGON]
    return Features(f.layer, parts, [f.props[0]] * len(parts), np.full(len(parts), f.zooms.min()))


def together(source: Path, layer: Layer, box: tuple[float, ...]) -> Features | None:
    """A layer's shapes in a box, those cut in pieces put together."""
    if not (f := read(source, layer, UTM33, box)):
        return None
    if layer.name == "building":  # the sign on the 1:50,000 map: a small square, here about 10 m on the ground
        points = shapely.get_type_id(f.geoms) == shapely.GeometryType.POINT
        f.geoms = np.where(points, shapely.buffer(f.geoms, 11, cap_style="square"), f.geoms)
    return whole(f) if layer.name in UNITED else joined(f) if layer.name in JOINED else f


def inside(f: Features, area: shapely.Geometry) -> Features | None:
    """The parts of a layer's shapes that lie in an area."""
    shapely.prepare(area)
    cut = np.where(shapely.covers(area, f.geoms), f.geoms, shapely.intersection(f.geoms, area))
    parts, of = shapely.get_parts(cut, return_index=True)
    # What only touches the area leaves points and lines behind.
    kept = (shapely.get_dimensions(parts) == shapely.get_dimensions(f.geoms)[of]) & ~shapely.is_empty(parts)
    of = of[kept]
    return Features(f.layer, parts[kept], [f.props[i] for i in of], f.zooms[of]) if len(of) else None


def unscanned(theirs: Features | None, ours: Features | None, block: shapely.Geometry) -> Features | None:
    """N50's own contour lines, every 20 m, where the terrain has none: it lacks some small islands far out (it says 0 m
    there, or has no file)."""
    # Cut to the block first: a line can be 100 km long, and its middle far from here.
    if not theirs or not (theirs := inside(theirs, block)):
        return None
    middles = shapely.line_interpolate_point(theirs.geoms, 0.5, normalized=True)
    near = np.zeros(len(middles), bool)
    if ours:
        stretch = math.cosh(shapely.get_y(middles).mean() / 6378137)  # Mercator's metres to one on the ground
        near[shapely.STRtree(ours.geoms).query(middles, "dwithin", 200 * stretch)[0]] = True
    left = np.flatnonzero(~near)
    return (
        Features(CONTOUR, theirs.geoms[left], [theirs.props[i] for i in left], theirs.zooms[left])
        if len(left)
        else None
    )


def block_file(block: mercantile.Tile) -> Path:
    return CACHE / "blocks" / f"{block.x}-{block.y}.pmtiles"


def build(block: mercantile.Tile) -> str:
    """The tiles under one block, in a file of its own."""
    start = time.time()
    b = mercantile.xy_bounds(block)
    pad = (b.right - b.left) / 50
    edge = (b.left - pad, b.bottom - pad, b.right + pad, b.top + pad)
    box = Transformer.from_crs(MERCATOR, UTM33, always_xy=True).transform_bounds(*edge)
    features = [f for x in N50 if (f := together(n50(), x, box))]
    theirs = next((f for f in features if f.layer is CONTOUR), None)
    ice, water = ([g for f in features if f.layer.name == n for g in f.geoms] for n in ("ice", "water"))
    ours = our_contours(box, np.array(ice, dtype=object), np.array(water, dtype=object))
    tint = tints(box)
    more = unscanned(theirs, ours, shapely.box(*edge))
    # The laser scans go on a little past the border, N50 doesn't.
    land = [g for f in features if f.layer.name == "land" for g in f.geoms]
    norway = shapely.union_all(shapely.make_valid(shapely.clip_by_rect(np.array(land, dtype=object), *edge)))
    if not norway.covers(shapely.box(*edge).buffer(-1)):
        ours, tint = (inside(f, norway) if f else None for f in (ours, tint))
    rest = [f for f in features if f is not theirs]
    rest += [f for f in (places(n50(), box), together(routes(), WINTER, box)) if f]
    done = []
    for z in range(LOW, MAX_ZOOM + 1):
        shown = [f for f in (*rest, *((theirs, tint if z <= 12 else None) if z < TERRAIN_FROM else (ours, more))) if f]
        done += cut(shown, mercantile.children(block, zoom=z))
        for f in shown:
            f.levels.pop(z, None)
    if not done:  # kept too, as an empty file, so a run doesn't try it again
        block_file(block).write_bytes(b"")
        return "nothing here"
    done.sort(key=lambda d: d[0])
    write(block_file(block), ((tid, data) for tid, data, _ in done), tuple(mercantile.bounds(block)), ABOUT, LOW)
    biggest = max(len(data) for _, data, _ in done) / 1e3
    size = block_file(block).stat().st_size / 1e6
    return f"{len(done)} tiles, {size:.1f} MB, the largest {biggest:.0f} kB, in {time.time() - start:.0f} s"


def main() -> None:
    args = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    args.add_argument("--bbox", type=float, nargs=4, metavar=("W", "S", "E", "N"), help="only a part, in degrees")
    bbox = args.parse_args().bbox
    if not OVERVIEW.exists():
        raise SystemExit(
            "Run kartverket_overview.py first: zooms 4 to 10, and which blocks have any of Norway in them."
        )
    with OVERVIEW.open("rb") as f:
        coarse = [(zxy_to_tileid(*zxy), data) for zxy, data in all_tiles(MmapSource(f))]
    blocks = [mercantile.Tile(x, y, z) for z, x, y in (tileid_to_zxy(t) for t, _ in coarse) if z == LOW - 1]
    squares = all_squares()
    if bbox:
        blocks = [b for b in blocks if b in set(mercantile.tiles(*bbox, zooms=[LOW - 1]))]
        to_utm = Transformer.from_crs(4326, UTM33, always_xy=True)
        near = {s for b in blocks for s in under(to_utm.transform_bounds(*mercantile.bounds(b)))}
        squares = [s for s in squares if s in near]
    lines(squares)
    n50(), routes()
    (CACHE / "blocks").mkdir(exist_ok=True)
    left = [b for b in blocks if not block_file(b).exists()]
    print(f"{len(left)} of {len(blocks)} blocks to build", flush=True)
    start, failed = time.time(), []
    with ProcessPoolExecutor(BUILDS, multiprocessing.get_context("spawn"), max_tasks_per_child=20) as pool:
        jobs = {pool.submit(build, b): b for b in left}
        for n, job in enumerate(as_completed(jobs), 1):
            if job.exception():
                failed.append(jobs[job])
            said = f"FAILED, {job.exception()!r}" if job.exception() else job.result()
            name = block_file(jobs[job]).stem
            print(f"{n}/{len(left)} {name}: {said}, {(time.time() - start) / 60:.1f} min in", flush=True)
    if failed:
        names = " ".join(block_file(b).stem for b in failed)
        raise SystemExit(f"Not joined: {len(failed)} blocks failed: {names}. Run it again to go on with those.")
    # Every block's file is open at once while they are joined, and counts twice (macOS: the file and its mapping).
    resource.setrlimit(resource.RLIMIT_NOFILE, (2 * len(blocks) + 200, resource.getrlimit(resource.RLIMIT_NOFILE)[1]))
    join([p for b in blocks if (p := block_file(b)).stat().st_size], OUT, ABOUT, coarse)


if __name__ == "__main__":
    main()
