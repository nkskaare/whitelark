"""Italy's topo map as our own vector tiles (`igmi-topo`), from IGMI's national database (docs/PLAN-italy-map.md).

IGMI (Istituto Geografico Militare) publishes the DBSN, the database its 1:25,000 map is drawn from, as one zipped
file geodatabase per province, under the Open Database License (ODbL 1.0, credit: IGMI). Our tiles are a database made
from it, so they are under the ODbL too. Its codes are explained in IGMI's specification:
https://igmi.esercito.difesa.it/wp-content/uploads/dbsn_specs.pdf

The zips go to cache/dbsn/ (kept, so a second run downloads nothing), the tiles to cache/igmi-topo.pmtiles: zooms
8 to 14, one layer per kind of thing (LAYERS below). MapLibre draws zoom 14 larger past that. Never in git.

Usage:
  uv run build_igmi_map.py AO                                  # Aosta Valley: 198 MB downloaded once
  uv run build_igmi_map.py AO --bbox 7.2 45.5 7.4 45.6         # a try
"""

from __future__ import annotations

import argparse
import gzip
import multiprocessing
import os
import re
import time
import zipfile
from collections import Counter
from collections.abc import Callable
from concurrent.futures import ProcessPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

import mapbox_vector_tile
import mercantile
import numpy as np
import pyogrio
import requests
import shapely
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from pyproj import Transformer

SOURCE = "https://igmi.esercito.difesa.it/porta-magna/data/dbsn/{}_dbsn_2025-07-28.zip"
UA = {"User-Agent": "whitelark/0.1 (+https://whitelark.app)"}
HERE = Path(__file__).parent
CACHE = HERE / "cache" / "dbsn"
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


def place(ty: str, raw: str):
    name = tidy_name(raw)
    if not name:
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
    Layer(
        "contour",
        "cv_liv",
        ["cv_liv_ty", "cv_liv_q"],
        lambda t, q: (
            (11, {"ele": int(q), "index": 1}) if int(q) % 100 == 0 else (13 if t != "04" else 14, {"ele": int(q)})
        ),
    ),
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
    # On the ground: not on water or a building. Some provinces (South Tyrol) don't say where a height was taken.
    Layer(
        "spot",
        "pt_quo",
        ["pt_quo_sca", "pt_quo_q", "pt_quo_sed"],
        lambda s, q, sed: (SPOTS[s], {"ele": round(q)}) if s in SPOTS and sed[:2] not in ("02", "03") else None,
    ),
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
    """A province's geodatabase, downloaded and unpacked once."""
    folder = CACHE / code
    if not (found := sorted(folder.glob("*.gdb"))):
        archive = CACHE / f"{code}.zip"
        if not archive.exists():
            CACHE.mkdir(parents=True, exist_ok=True)
            part = archive.with_suffix(".part")
            with requests.get(SOURCE.format(code), headers=UA, stream=True, timeout=60) as r:
                r.raise_for_status()
                with part.open("wb") as f:
                    for block in r.iter_content(1 << 20):
                        f.write(block)
            part.rename(archive)
        with zipfile.ZipFile(archive) as z:
            z.extractall(folder)
        found = sorted(folder.glob("*.gdb"))
    return found[0]


def read(gdb: Path, layer: Layer, bbox: tuple[float, ...] | None) -> Features | None:
    # The DBSN is in RDN2008 / Italy zone (EPSG:6875): the same datum as WGS 84 to well under a metre.
    to_db = Transformer.from_crs(4326, 6875, always_xy=True)
    to_merc = Transformer.from_crs(6875, 3857, always_xy=True)
    box = to_db.transform_bounds(*bbox) if bbox else None
    meta, _, wkb, values = pyogrio.raw.read(gdb, layer=layer.table, columns=layer.columns, bbox=box, force_2d=True)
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
    order = np.argsort(line, kind="stable")
    line, area = line[order], area[order]
    starts = np.flatnonzero(np.r_[True, line[1:] != line[:-1]]) if len(line) else []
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


ALL: list[Features] = []  # read before the workers start, so each one has it without copying


def zoom_tiles(z: int, bounds: tuple[float, ...]) -> list[mercantile.Tile]:
    return list(mercantile.tiles(*bounds, zooms=[z]))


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


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("provinces", nargs="+", help="IGMI's province codes: AO, TO, SO …")
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("W", "S", "E", "N"))
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    start = time.time()

    for code in args.provinces:
        gdb = fetch(code)
        first = len(ALL)
        for layer in LAYERS:
            if f := read(gdb, layer, args.bbox):
                ALL.append(f)
                print(f"  {code} {layer.name:9} {layer.table:7} {len(f.geoms):7}", flush=True)
        ice = [g for f in ALL[first:] if f.layer.name == "ice" for g in f.geoms]
        rock = [
            g
            for f in ALL[first:]
            if f.layer.name == "ground"
            for g, p in zip(f.geoms, f.props, strict=True)
            if p["kind"] == "rock"
        ]
        for i in range(first, len(ALL)):
            if ALL[i].layer.name == "contour":
                for name, areas in (("ice", ice), ("rock", rock)):
                    if areas:
                        ALL[i] = mark(ALL[i], np.array(areas), name)
            elif ALL[i].layer.name == "place":
                rank_peaks(ALL[i], [f for f in ALL[first:] if f.layer.name in ("contour", "spot")])
    to_lonlat = Transformer.from_crs(3857, 4326, always_xy=True)
    if args.bbox:
        bounds = tuple(args.bbox)
    else:
        land = np.concatenate([f.geoms for f in ALL if f.layer.name == "contour"])
        bounds = to_lonlat.transform_bounds(*shapely.total_bounds(land))
    print(f"read in {time.time() - start:.0f} s, bounds {[round(v, 3) for v in bounds]}", flush=True)

    jobs = []
    for z in range(MIN_ZOOM, MAX_ZOOM + 1):
        for f in ALL:
            f.level(z)
        tiles = zoom_tiles(z, bounds)
        jobs += [tiles[i : i + 16] for i in range(0, len(tiles), 16)]
    # Forked, so the workers share what was read. Half the cores: the machine is someone's desk.
    done: list[tuple[int, bytes, dict[str, int]]] = []
    with ProcessPoolExecutor(max(1, (os.cpu_count() or 2) // 2), multiprocessing.get_context("fork")) as pool:
        for part in pool.map(cut, jobs):
            done += part
    done.sort(key=lambda d: d[0])

    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open("wb") as fh:
        w = Writer(fh)
        for tid, data, _ in done:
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
                "center_zoom": 11,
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
    total: Counter[str] = Counter()
    for *_, sizes in done:
        total.update(sizes)
    biggest = max(len(d) for _, d, _ in done)
    print(f"{len(done)} tiles, {args.out.stat().st_size / 1e6:.1f} MB, biggest {biggest / 1e3:.0f} kB")
    print("before gzip, MB: " + ", ".join(f"{n} {v / 1e6:.1f}" for n, v in total.most_common()))
    print(f"{args.out} in {time.time() - start:.0f} s")


if __name__ == "__main__":
    main()
