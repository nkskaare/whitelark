"""Italy's topo map as our own vector tiles (`igmi-topo`), from IGMI's national database (docs/PLAN-italy-map.md).

IGMI (Istituto Geografico Militare) publishes the DBSN, the database its 1:25,000 map is drawn from, as one zipped
file geodatabase per province, under the Open Database License (ODbL 1.0, credit: IGMI). Our tiles are a database made
from it, so they are under the ODbL too. Its codes are explained in IGMI's specification:
https://igmi.esercito.difesa.it/wp-content/uploads/dbsn_specs.pdf

The zips go to cache/dbsn/ (kept, so a second run downloads nothing), the tiles to cache/igmi-topo.pmtiles: zooms
8 to 14, one layer per kind of thing (LAYERS below). MapLibre draws zoom 14 larger past that. Never in git.

Each province becomes a file of tiles of its own (cache/igmi-parts/<code>.pmtiles), and those are joined into one;
where two provinces share a tile, their features are put together. A run that was stopped goes on where it was: a
downloaded zip and a finished part are kept (--again makes the parts anew, after a change here).

Usage:
  uv run build_igmi_map.py all                  # Italy: 107 provinces, about 17 GB downloaded once
  uv run build_igmi_map.py AO BZ                # some provinces
  uv run build_igmi_map.py AO --out try.pmtiles # joined into another file
"""

from __future__ import annotations

import argparse
import gzip
import heapq
import math
import multiprocessing
import re
import tempfile
import time
import zipfile
from collections import Counter
from collections.abc import Callable, Iterable
from concurrent.futures import Future, ProcessPoolExecutor, ThreadPoolExecutor, as_completed, wait
from dataclasses import dataclass, field
from functools import partial
from itertools import groupby
from pathlib import Path

import mapbox_vector_tile
import mercantile
import numpy as np
import pyogrio
import requests
import shapely
from mapbox_vector_tile.Mapbox import vector_tile_pb2
from pmtiles.reader import MmapSource, Reader, all_tiles
from pmtiles.tile import Compression, TileType, tileid_to_zxy, zxy_to_tileid
from pmtiles.writer import Writer
from pyproj import Transformer

SOURCE = "https://igmi.esercito.difesa.it/porta-magna/data/dbsn/{}_dbsn_{}.zip"
# IGMI's province codes, and the date of their files (Lazio's are newer).
PROVINCES = [
    "AO",
    "TO",
    "VC",
    "NO",
    "CN",
    "AT",
    "AL",
    "BI",
    "VB",
    "GE",
    "IM",
    "SP",
    "SV",
    "VA",
    "CO",
    "SO",
    "MI",
    "BG",
    "BS",
    "PV",
    "CR",
    "MN",
    "LC",
    "LO",
    "MB",
    "BZ",
    "TN",
    "VR",
    "VI",
    "BL",
    "TV",
    "VE",
    "PD",
    "RO",
    "UD",
    "GO",
    "TS",
    "PN",
    "PC",
    "PR",
    "RE",
    "MO",
    "BO",
    "FE",
    "RA",
    "FC",
    "RN",
    "MS",
    "LU",
    "PT",
    "FI",
    "LI",
    "PI",
    "AR",
    "SI",
    "GR",
    "PO",
    "PG",
    "TR",
    "PU",
    "AN",
    "MC",
    "AP",
    "FM",
    "VT",
    "RI",
    "RM",
    "LT",
    "FR",
    "AQ",
    "TE",
    "PE",
    "CH",
    "CB",
    "IS",
    "CE",
    "BN",
    "NA",
    "AV",
    "SA",
    "FG",
    "BA",
    "TA",
    "BR",
    "LE",
    "BT",
    "PZ",
    "MT",
    "CS",
    "CZ",
    "RC",
    "KR",
    "VV",
    "TP",
    "PA",
    "ME",
    "AG",
    "CL",
    "EN",
    "CT",
    "RG",
    "SR",
    "SS",
    "NU",
    "CA",
    "OR",
    "SU",
]
DATES = dict.fromkeys(PROVINCES, "2025-07-28") | dict.fromkeys(["VT", "RI", "RM", "LT", "FR"], "2025-09-02")
DOWNLOADS, BUILDS = 3, 3  # at once: easy on IGMI's server, and on this machine (a large province takes some GB)
UA = {"User-Agent": "whitelark/0.1 (+https://whitelark.app)"}
HERE = Path(__file__).parent
CACHE = HERE / "cache" / "dbsn"
PARTS = HERE / "cache" / "igmi-parts"
OUT = HERE / "cache" / "igmi-topo.pmtiles"
ATTRIBUTION = "© IGMI, DBSN (ODbL)"
MIN_ZOOM, MAX_ZOOM = 8, 14
EXTENT = 4096
BUFFER = 64  # tile units kept past the edge, so lines join between tiles
MERC = 20037508.342789244
UNKNOWN = {"", "UNK", "NC", "None", None}
# Words that stay small in a name IGMI writes in capitals ("COLLE DEI VEYS" → "Colle dei Veys").
SMALL = {
    "di",
    "del",
    "dei",
    "delle",
    "della",
    "dell",
    "degli",
    "de",
    "des",
    "du",
    "la",
    "le",
    "les",
    "e",
    "et",
    "da",
    "l",
    "d",
}


def tidy_name(raw: object) -> str | None:
    name = str(raw).strip() if raw is not None else None
    if name in UNKNOWN:
        return None
    if name != name.upper():
        return name
    words = re.split(r"([\s'’-]+)", name.lower())
    return "".join(w if i and w in SMALL else w[:1].upper() + w[1:] for i, w in enumerate(words))


@dataclass
class Layer:
    """One DBSN class (`table`) as one kind of thing in our tiles."""

    name: str  # the tiles' layer
    table: str
    columns: list[str]
    # A row's (first zoom it shows at, its properties), or None to leave it out.
    pick: Callable[..., tuple[int, dict] | None]
    point: bool = False  # areas drawn as a label at a point inside
    min_area: float = 0  # in tile units², leaves out specks


ROADS = {"01": ("motorway", 8), "02": ("main", 8), "03": ("main", 9), "04": ("main", 10)}
PATHS = {"01": "track", "02": "path", "03": "track", "05": "path", "06": "ferrata", "07": "path"}
LIFTS = {"01": "gondola", "02": "gondola", "04": "drag", "05": "cable", "06": "goods", "07": "chair"}
GROUND = {"01": "rock", "03": "scree", "05": "scree", "06": "moraine", "08": "bare", "14": "bare"}
# Spot heights by the scale IGMI says they matter at: 1:50,000, 1:25,000, 1:10,000. The 1:5,000 ones are left out.
SPOTS = {"06": 12, "05": 13, "04": 14}


# Provinces with a name of their own, which IGMI has among the towns.
NOT_TOWNS = {"Monza e della Brianza", "Sud Sardegna", "Verbano-Cusio-Ossola"}


def place(ty: str, raw: str):
    name = tidy_name(raw)
    if not name or not ty or name in NOT_TOWNS:
        return None
    if ty.startswith("0101"):
        return (8 if ty in ("010101", "010102", "010103") else 10), {"kind": "town", "name": name}
    if ty.startswith("0102"):
        return 11, {"kind": "village", "name": name}
    if ty.startswith("01"):
        return (12 if ty == "0103" else 13), {"kind": "hamlet", "name": name}
    if ty == "0201":
        return 11, {"kind": "peak", "name": name}
    if ty == "0205":
        return 11, {"kind": "pass", "name": name}
    if ty.startswith("02"):
        return 12, {"kind": "area", "name": name}
    return None


def road(ty: str, cls: str, sed: str, raw: str):
    if ty == "02":
        return 14, {"kind": "foot"}
    kind, zoom = ROADS.get(cls, ("road", 12 if cls == "05" else 13))
    props = {"kind": kind}
    if sed == "03":
        props["tunnel"] = 1
    if name := tidy_name(raw):
        props["name"] = name
    return zoom, props


def contour(q: float | None):
    """The 100 m lines first, then the 25 m ones; what some provinces have between those (5 and 10 m) last."""
    if q is None or math.isnan(q):
        return None
    ele = int(q)
    if ele % 100 == 0:
        return 11, {"ele": ele, "index": 1}
    return (13 if ele % 25 == 0 else 14), {"ele": ele}


def spot(scale: str | None, q: float | None, where: str | None):
    """On the ground: not on water or a building. Some provinces (South Tyrol) don't say where a height was taken."""
    if scale not in SPOTS or q is None or math.isnan(q) or (where or "")[:2] in ("02", "03"):
        return None
    return SPOTS[scale], {"ele": round(q)}


LAYERS = [
    Layer("land", "provin", ["provin_nom"], lambda _: (8, {})),  # a solid ground just as far as the data goes
    Layer("wood", "bosco", ["bosco_ty"], lambda _: (8, {}), min_area=12),
    Layer("ground", "f_nter", ["f_nter_ty"], lambda t: (11, {"kind": GROUND[t]}) if t in GROUND else None, min_area=12),
    Layer(
        "ice",
        "ghi_nv",
        ["ghi_nv_ty", "ghi_nv_nom"],
        lambda t, n: (8, {"kind": "snow" if t == "02" else "glacier"} | ({"name": m} if (m := tidy_name(n)) else {})),
        min_area=20,
    ),
    Layer("water", "sp_acq", ["sp_acq_nom"], lambda n: (8, {"name": m} if (m := tidy_name(n)) else {}), min_area=12),
    Layer("water", "invaso", ["invaso_nom"], lambda n: (8, {"name": m} if (m := tidy_name(n)) else {}), min_area=12),
    Layer("water", "ab_cda", ["ab_cda_sed"], lambda _: (9, {}), min_area=12),
    Layer(
        "stream",
        "el_idr",
        ["el_idr_ty", "el_idr_grh", "el_idr_nom"],
        lambda t, g, n: (
            None
            if t in ("02", "03")
            else ({"01": 8, "02": 9, "03": 10, "04": 11}.get(g, 12), {"name": m} if (m := tidy_name(n)) else {})
        ),
    ),
    Layer("contour", "cv_liv", ["cv_liv_q"], contour),
    Layer("scarp", "scarpt", ["scarpt_con"], lambda _: (14, {})),
    Layer("path", "el_vms", ["el_vms_ty"], lambda t: (12, {"kind": PATHS.get(t, "path")})),
    Layer("road", "tr_str", ["tr_str_ty", "tr_str_cf", "tr_str_sed", "tr_str_nom"], road),
    Layer("rail", "el_fer", ["el_fer_sed"], lambda s: (9, {"tunnel": 1} if s == "03" else {})),
    Layer(
        "lift",
        "el_fne",
        ["el_fne_ty", "el_fne_sta"],
        lambda t, s: None if s in ("02", "03") else (12, {"kind": LIFTS.get(t, "goods")}),
    ),
    Layer("building", "edifc", ["edifc_uso"], lambda _: (14, {}), min_area=6),
    Layer("spot", "pt_quo", ["pt_quo_sca", "pt_quo_q", "pt_quo_sed"], spot),
    Layer("place", "loc_sg", ["loc_sg_ty", "loc_sg_top"], place, point=True),
]


@dataclass
class Features:
    """One layer's shapes in Web Mercator, with what each says and the zoom it starts at."""

    layer: Layer
    geoms: np.ndarray
    props: list[dict]
    zooms: np.ndarray
    # Per zoom: the shapes simplified for it, with an index to find a tile's.
    levels: dict[int, tuple[np.ndarray, np.ndarray, shapely.STRtree]] = field(default_factory=dict)

    def level(self, z: int):
        if z not in self.levels:
            unit = 2 * MERC / 2**z / EXTENT
            keep = np.flatnonzero(self.zooms <= z)
            g = self.geoms[keep]
            if self.layer.min_area:
                big = shapely.area(g) >= self.layer.min_area * unit * unit
                keep, g = keep[big], g[big]
            # At the last zoom a unit is about 0.6 m on the ground: MapLibre draws it up to four times larger.
            g = shapely.simplify(g, unit * (2 if z == MAX_ZOOM else 4), preserve_topology=False)
            full = ~shapely.is_empty(g)
            keep, g = keep[full], g[full]
            self.levels[z] = (keep, g, shapely.STRtree(g))
        return self.levels[z]


def fetch(code: str) -> Path:
    """A province's zip, downloaded once; a download that broke off goes on where it was."""
    archive = CACHE / f"{code}.zip"
    if archive.exists():
        return archive
    CACHE.mkdir(parents=True, exist_ok=True)
    part = archive.with_suffix(".part")
    for attempt in range(8):
        have = part.stat().st_size if part.exists() else 0
        try:
            url = SOURCE.format(code, DATES[code])
            with requests.get(url, headers=UA | {"Range": f"bytes={have}-"}, stream=True, timeout=60) as r:
                r.raise_for_status()
                with part.open("ab" if r.status_code == 206 else "wb") as f:
                    for block in r.iter_content(1 << 20):
                        f.write(block)
            if not zipfile.is_zipfile(part):
                raise OSError(f"{code}: not a whole zip")
            part.rename(archive)
            return archive
        except (requests.RequestException, OSError) as e:
            print(f"  {code}: {e}; again", flush=True)
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"{code} could not be downloaded")


def read(gdb: Path, layer: Layer) -> Features | None:
    # The DBSN is in RDN2008 / Italy zone (EPSG:6875): the same datum as WGS 84 to well under a metre.
    to_merc = Transformer.from_crs(6875, 3857, always_xy=True)
    meta, _, wkb, values = pyogrio.raw.read(gdb, layer=layer.table, columns=layer.columns, force_2d=True)
    order = {n: i for i, n in enumerate(meta["fields"])}
    picked = [layer.pick(*row) for row in zip(*(values[order[c]].tolist() for c in layer.columns), strict=True)]
    keep = np.array([i for i, p in enumerate(picked) if p and wkb[i] is not None], dtype=int)
    if not len(keep):
        return None
    geoms = shapely.from_wkb(wkb[keep])
    geoms = shapely.transform(geoms, lambda c: np.column_stack(to_merc.transform(c[:, 0], c[:, 1])))
    if layer.point:
        geoms = shapely.point_on_surface(geoms)
    return Features(layer, geoms, [picked[i][1] for i in keep], np.array([picked[i][0] for i in keep]))


def mark(contours: Features, areas: np.ndarray, name: str) -> Features:
    """Contour lines cut where they cross onto ice or rock, and those parts marked: drawn blue on ice, with IGMI's
    rock ticks on rock."""
    areas = shapely.make_valid(areas)
    tree = shapely.STRtree(areas)
    line, area = tree.query(contours.geoms, predicate="intersects")
    if not len(line):  # flat country: none of them meet
        return contours
    order = np.argsort(line, kind="stable")
    line, area = line[order], area[order]
    starts = np.flatnonzero(np.r_[True, line[1:] != line[:-1]])
    touched = {line[s]: area[s:e] for s, e in zip(starts, [*starts[1:], len(line)], strict=True)}
    geoms, props, zooms = [], [], []
    for i, g in enumerate(contours.geoms):
        parts = [(g, {})]
        if i in touched:
            over = shapely.union_all(areas[touched[i]])
            parts = [(g.difference(over), {}), (g.intersection(over), {name: 1})]
        for part, more in parts:
            lines = [p for p in shapely.get_parts(part) if p.geom_type == "LineString" and not p.is_empty]
            if lines:
                geoms.append(shapely.MultiLineString(lines))
                props.append(contours.props[i] | more)
                zooms.append(contours.zooms[i])
    return Features(contours.layer, np.array(geoms, dtype=object), props, np.array(zooms))


def rank_peaks(places: Features, heights: list[Features]) -> None:
    """Which summit's name goes first where there is no room for all: by the highest of IGMI's contour lines and spot
    heights within about 200 m (many summits have no spot height of their own)."""
    peaks = [i for i, p in enumerate(places.props) if p["kind"] == "peak"]
    if not peaks:
        return
    for f in heights:
        a, b = shapely.STRtree(f.geoms).query(places.geoms[peaks], predicate="dwithin", distance=300)  # 210 m at 46° N
        for i, j in zip(a, b, strict=True):
            p = places.props[peaks[i]]
            p["rank"] = max(p.get("rank", 0), f.props[j]["ele"])


ALL: list[Features] = []  # the province being built


def cut(tiles: list[mercantile.Tile]) -> list[tuple[int, bytes, dict[str, int]]]:
    out = []
    for t in tiles:
        b = mercantile.xy_bounds(t)
        unit = (b.right - b.left) / EXTENT
        pad = BUFFER * unit
        box = (b.left - pad, b.bottom - pad, b.right + pad, b.top + pad)
        layers: dict[str, list[dict]] = {}
        for f in ALL:
            keep, geoms, tree = f.level(t.z)
            hits = np.sort(tree.query(shapely.box(*box)))
            if not len(hits):
                continue
            clipped = shapely.clip_by_rect(geoms[hits], *box)
            clipped = shapely.transform(clipped, lambda c, b=b, u=unit: np.round((c - [b.left, b.bottom]) / u))
            for g, i in zip(clipped, keep[hits], strict=True):
                if g.is_empty:
                    continue
                if g.geom_type in ("Polygon", "MultiPolygon") and not g.is_valid:
                    # Repaired, a shape can come with stray lines and points beside its areas: only the areas are kept.
                    parts = shapely.get_parts(shapely.make_valid(g, method="structure", keep_collapsed=False))
                    parts = [p for q in parts for p in shapely.get_parts(q) if p.geom_type == "Polygon" and p.area]
                    if not parts:
                        continue
                    g = shapely.MultiPolygon(parts)
                layers.setdefault(f.layer.name, []).append({"geometry": g, "properties": f.props[i]})
        if not layers:
            continue
        # A tile is its layers one after another, so each is encoded on its own and its size known.
        packed = {
            n: mapbox_vector_tile.encode({"name": n, "features": fs}, default_options={"extents": EXTENT})
            for n, fs in layers.items()
        }
        data = gzip.compress(b"".join(packed.values()), 9)
        out.append((zxy_to_tileid(t.z, t.x, t.y), data, {n: len(d) for n, d in packed.items()}))
    return out


def write(out: Path, tiles: Iterable[tuple[int, bytes]], bounds: tuple[float, ...]) -> None:
    """A PMTiles file, whole or not there: written beside its place first."""
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_suffix(".part")
    with part.open("wb") as fh:
        w = Writer(fh)
        for tid, data in tiles:
            w.write_tile(tid, data)
        e7 = [round(v * 1e7) for v in bounds]
        w.finalize(
            {
                "tile_type": TileType.MVT,
                "tile_compression": Compression.GZIP,
                "min_zoom": MIN_ZOOM,
                "max_zoom": MAX_ZOOM,
                "min_lon_e7": e7[0],
                "min_lat_e7": e7[1],
                "max_lon_e7": e7[2],
                "max_lat_e7": e7[3],
                "center_zoom": 8,
                "center_lon_e7": (e7[0] + e7[2]) // 2,
                "center_lat_e7": (e7[1] + e7[3]) // 2,
            },
            {
                "name": "igmi-topo",
                "attribution": ATTRIBUTION,
                "license": "ODbL-1.0",
                "vector_layers": [{"id": n, "fields": {}} for n in dict.fromkeys(x.name for x in LAYERS)],
            },
        )
    part.rename(out)


def build(code: str) -> str:
    """One province's tiles, in a process of its own: what it read is gone when it ends."""
    start = time.time()
    with tempfile.TemporaryDirectory(dir=CACHE, prefix=f"{code}-") as folder:  # the geodatabase is 3 times the zip
        with zipfile.ZipFile(CACHE / f"{code}.zip") as z:
            z.extractall(folder)
        gdb = next(Path(folder).rglob("*.gdb"))
        there = {name for name, _ in pyogrio.list_layers(gdb)}
        ALL[:] = [f for layer in LAYERS if layer.table in there and (f := read(gdb, layer))]
    ice = [g for f in ALL if f.layer.name == "ice" for g in f.geoms]
    rock = [
        g for f in ALL if f.layer.name == "ground" for g, p in zip(f.geoms, f.props, strict=True) if p["kind"] == "rock"
    ]
    for i, f in enumerate(ALL):
        if f.layer.name == "contour":
            for name, areas in (("ice", ice), ("rock", rock)):
                if areas:
                    ALL[i] = mark(ALL[i], np.array(areas), name)
        elif f.layer.name == "place":
            rank_peaks(f, [h for h in ALL if h.layer.name in ("contour", "spot")])
    land = np.concatenate([f.geoms for f in ALL if f.layer.name == "land"])
    bounds = Transformer.from_crs(3857, 4326, always_xy=True).transform_bounds(*shapely.total_bounds(land))
    done = []
    for z in range(MIN_ZOOM, MAX_ZOOM + 1):
        done += cut(list(mercantile.tiles(*bounds, zooms=[z])))
        for f in ALL:
            f.levels.pop(z, None)
    done.sort(key=lambda d: d[0])
    out = PARTS / f"{code}.pmtiles"
    write(out, ((tid, data) for tid, data, _ in done), bounds)
    counts = Counter()
    for f in ALL:
        counts[f.layer.name] += len(f.geoms)
    few = ", ".join(f"{n} {counts[n]}" for n in ("contour", "spot", "path", "place"))
    return (
        f"{len(done)} tiles, {out.stat().st_size / 1e6:.0f} MB in {time.time() - start:.0f} s ({few}; rock {len(rock)})"
    )


def merge(tiles: list[bytes]) -> bytes:
    """One tile of several provinces' tiles: a layer may be in a tile once, so their features go into one, each
    feature's properties pointed at that layer's own lists of names and values."""
    out = vector_tile_pb2.tile()
    layers: dict[str, tuple] = {}
    for data in tiles:
        tile = vector_tile_pb2.tile()
        tile.ParseFromString(gzip.decompress(data))
        for layer in tile.layers:
            if layer.name not in layers:
                new = out.layers.add(name=layer.name, version=layer.version, extent=layer.extent)
                layers[layer.name] = (new, {}, {})
            new, keys, values = layers[layer.name]
            for k in layer.keys:
                if k not in keys:
                    keys[k] = len(keys)
                    new.keys.append(k)
            for v in layer.values:
                if (raw := v.SerializeToString()) not in values:
                    values[raw] = len(values)
                    new.values.add().CopyFrom(v)
            key_at = [keys[k] for k in layer.keys]
            value_at = [values[v.SerializeToString()] for v in layer.values]
            for feature in layer.features:
                f = new.features.add()
                f.CopyFrom(feature)
                f.tags[:] = [(value_at if i % 2 else key_at)[t] for i, t in enumerate(feature.tags)]
    return gzip.compress(out.SerializeToString(), 9)


def join(codes: list[str], out: Path) -> None:
    """The provinces' files as one, read side by side in the order of the tiles."""
    files = [(PARTS / f"{c}.pmtiles").open("rb") for c in codes]
    headers = [Reader(MmapSource(f)).header() for f in files]
    lows = [min(h[k] for h in headers) / 1e7 for k in ("min_lon_e7", "min_lat_e7")]
    highs = [max(h[k] for h in headers) / 1e7 for k in ("max_lon_e7", "max_lat_e7")]
    biggest: Counter[int] = Counter()
    count = shared = 0

    def tiles():
        nonlocal count, shared
        parts = [((zxy_to_tileid(*zxy), data) for zxy, data in all_tiles(MmapSource(f))) for f in files]
        for tid, group in groupby(heapq.merge(*parts, key=lambda t: t[0]), key=lambda t: t[0]):
            same = [data for _, data in group]
            data = merge(same) if len(same) > 1 else same[0]
            z = tileid_to_zxy(tid)[0]
            biggest[z] = max(biggest[z], len(data))
            count, shared = count + 1, shared + (len(same) > 1)
            yield tid, data

    write(out, tiles(), (*lows, *highs))
    for f in files:
        f.close()
    print(f"{out}: {count} tiles, {shared} of them shared by provinces, {out.stat().st_size / 1e9:.2f} GB")
    print("biggest tile by zoom, kB: " + ", ".join(f"{z}: {n / 1e3:.0f}" for z, n in sorted(biggest.items())))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("provinces", nargs="+", choices=["all", *PROVINCES], metavar="CODE", help="AO, TO, SO …, or all")
    ap.add_argument("--again", action="store_true", help="make the provinces' parts anew")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    codes = PROVINCES if "all" in args.provinces else args.provinces
    todo = [c for c in codes if args.again or not (PARTS / f"{c}.pmtiles").exists()]
    start = time.time()

    # Built as they come in, each in a fresh process, so its memory is given back. One that fails doesn't stop the rest.
    failed: list[str] = []
    fresh = multiprocessing.get_context("spawn")
    with ProcessPoolExecutor(BUILDS, fresh, max_tasks_per_child=1) as pool, ThreadPoolExecutor(DOWNLOADS) as net:

        def make(code: str) -> Future[str]:
            fetch(code)
            return pool.submit(build, code)

        def report(code: str, f: Future[str]) -> None:
            if f.exception():
                failed.append(code)
            what = f"FAILED, {f.exception()!r}" if f.exception() else f.result()
            print(f"{code}: {what}, {(time.time() - start) / 60:.0f} min in", flush=True)

        downloads = {net.submit(make, c): c for c in todo}
        builds = []
        for d in as_completed(downloads):
            code = downloads[d]
            if d.exception():
                report(code, d)
            else:
                d.result().add_done_callback(partial(report, code))
                builds.append(d.result())
        wait(builds)
    if failed:
        raise SystemExit(f"Not joined: {' '.join(failed)} failed. Run it again to go on with those.")
    join(codes, args.out)


if __name__ == "__main__":
    main()
