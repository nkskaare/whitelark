"""Italy's topo map as our own vector tiles (`igmi-topo`), from IGMI's national database (docs/PLAN-italy-map.md).

IGMI (Istituto Geografico Militare) publishes the DBSN, the database its 1:25,000 map is drawn from, as one zipped
file geodatabase per province, under the Open Database License (ODbL 1.0, credit: IGMI). Our tiles are a database made
from it, so they are under the ODbL too. Its codes are explained in IGMI's specification:
https://igmi.esercito.difesa.it/wp-content/uploads/dbsn_specs.pdf

The zips go to cache/dbsn/ (kept, so a second run downloads nothing), the tiles to cache/igmi-topo.pmtiles: zooms
8 to 14, and 4 to 7 made from those (overview.py), one layer per kind of thing (LAYERS below). MapLibre draws zoom 14 larger past that. Never in git.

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
import math
import multiprocessing
import re
import tempfile
import time
import zipfile
from collections import Counter
from collections.abc import Iterable
from concurrent.futures import Future, ProcessPoolExecutor, ThreadPoolExecutor, as_completed, wait
from functools import partial
from pathlib import Path

import mercantile
import numpy as np
import pyogrio
import requests
import shapely
from pyproj import Transformer

from overview import overview
from vector_tiles import MAX_ZOOM, MIN_ZOOM, About, Features, Layer, cut, join, write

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
    name = " ".join(str(raw).split()) if raw is not None else None
    if name in UNKNOWN:
        return None
    if name != name.upper():
        return name
    words = re.split(r"([\s'’\"(.-]+)", name.lower())
    return "".join(
        # What follows a dot is the end of a shortened word ("M.te") when it is short, else a word ("S.Giuseppe").
        w if i and (len(w) in (2, 3) if words[i - 1] == "." else w in SMALL) else w[:1].upper() + w[1:]
        for i, w in enumerate(words)
    )


ROADS = {"01": ("motorway", 8), "02": ("main", 8), "03": ("main", 9), "04": ("main", 10)}
PATHS = {"01": "track", "02": "path", "03": "track", "05": "path", "06": "ferrata", "07": "path"}
LIFTS = {"01": "gondola", "02": "gondola", "04": "drag", "05": "cable", "06": "goods", "07": "chair"}
GROUND = {"01": "rock", "03": "scree", "05": "scree", "06": "moraine", "08": "bare", "14": "bare"}
# Spot heights by the scale IGMI says they matter at: 1:50,000, 1:25,000, 1:10,000. The 1:5,000 ones are left out.
SPOTS = {"06": 12, "05": 13, "04": 14}


# Provinces with a name of their own, which IGMI has among the towns.
NOT_TOWNS = {"Monza e della Brianza", "Sud Sardegna", "Verbano-Cusio-Ossola"}


# Huts and bivouacs. IGMI has a code for a mountain hut, but many stand only by their name, on a building or a place.
HUT = re.compile(r"(rif\.|biv\.|(rifugio|refuge|schutzh[aü]us|bivacco|bivouac|biwak)\b)", re.IGNORECASE)
NOT_HUTS = ("02", "03", "05", "06", "08")  # buildings of public service, worship, transport and trade


def hut(raw: str, coded: bool):
    name = tidy_name(raw)
    if not coded and not (name and HUT.match(name)):
        return None
    kind = "shelter" if name and name.lower().startswith("biv") else "hut"
    if name and name.lower() in ("rifugio", "bivacco"):  # the sign says as much
        name = None
    return 12, {"kind": kind} | ({"name": name} if name else {})


def place(ty: str, raw: str):
    name = tidy_name(raw)
    if not name or not ty or name in NOT_TOWNS or HUT.match(name):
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
    Layer(
        "stop",
        "edifc",
        ["edifc_nome", "edifc_uso"],
        lambda n, u: None if (u or "").startswith(NOT_HUTS) else hut(n, u == "1204"),
        point=True,
    ),
    Layer("stop", "edi_min", ["edi_min_nm"], lambda n: hut(n, False), point=True),
    Layer("stop", "loc_sg", ["loc_sg_top"], lambda n: hut(n, False), point=True),
    Layer("spot", "pt_quo", ["pt_quo_sca", "pt_quo_q", "pt_quo_sed"], spot),
    Layer("place", "loc_sg", ["loc_sg_ty", "loc_sg_top"], place, point=True),
]


ABOUT = About("igmi-topo", "© IGMI, DBSN (ODbL)", "ODbL-1.0", list(dict.fromkeys(x.name for x in LAYERS)))
ALL: list[Features] = []  # the province being built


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


def one_each(huts: list[Features]) -> Features:
    """One sign for each hut: IGMI has a hut's houses one by one, and its name again among the places. Of those within
    about 100 m the first with a name stays."""
    geoms = np.concatenate([f.geoms for f in huts])
    props = [p for f in huts for p in f.props]
    zooms = np.concatenate([f.zooms for f in huts])
    order = sorted(range(len(props)), key=lambda i: "name" not in props[i])
    tree, gone, keep = shapely.STRtree(geoms), set(), []
    for i in order:
        if i not in gone:
            keep.append(i)
            gone.update(tree.query(geoms[i], predicate="dwithin", distance=140).tolist())  # 100 m at 45° N
    return Features(huts[0].layer, geoms[keep], [props[i] for i in keep], zooms[keep])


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


def build(code: str) -> str:
    """One province's tiles, in a process of its own: what it read is gone when it ends."""
    start = time.time()
    with tempfile.TemporaryDirectory(dir=CACHE, prefix=f"{code}-") as folder:  # the geodatabase is 3 times the zip
        with zipfile.ZipFile(CACHE / f"{code}.zip") as z:
            z.extractall(folder)
        gdb = next(Path(folder).rglob("*.gdb"))
        there = {name for name, _ in pyogrio.list_layers(gdb)}
        ALL[:] = [f for layer in LAYERS if layer.table in there and (f := read(gdb, layer))]
    if huts := [f for f in ALL if f.layer.name == "stop"]:
        ALL[:] = [f for f in ALL if f.layer.name != "stop"] + [one_each(huts)]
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
        done += cut(ALL, mercantile.tiles(*bounds, zooms=[z]))
        for f in ALL:
            f.levels.pop(z, None)
    done.sort(key=lambda d: d[0])
    out = PARTS / f"{code}.pmtiles"
    write(out, ((tid, data) for tid, data, _ in done), bounds, ABOUT)
    counts = Counter()
    for f in ALL:
        counts[f.layer.name] += len(f.geoms)
    few = ", ".join(f"{n} {counts[n]}" for n in ("contour", "spot", "path", "place", "stop"))
    return (
        f"{len(done)} tiles, {out.stat().st_size / 1e6:.0f} MB in {time.time() - start:.0f} s ({few}; rock {len(rock)})"
    )


def capitals(codes: Iterable[str]) -> dict[str, int]:
    """The zoom each capital's name starts at when zoomed out: Rome and the regions' from 5, the provinces' from 7."""
    zooms = {"010101": 5, "010102": 5, "010103": 7}
    out = {}
    for code in codes:
        archive = CACHE / f"{code}.zip"
        with zipfile.ZipFile(archive) as z:
            gdb = next(n[: n.index(".gdb") + 4] for n in z.namelist() if ".gdb/" in n)
        columns = ["loc_sg_ty", "loc_sg_top"]
        places = pyogrio.raw.read(f"/vsizip/{archive}/{gdb}", layer="loc_sg", columns=columns, read_geometry=False)[3]
        for ty, raw in zip(*places, strict=True):
            if ty in zooms and (made := place(ty, raw)):
                out[made[1]["name"]] = zooms[ty]
    out.pop("Città del Vaticano", None)  # it would push Rome's name away
    return out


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
    parts = [PARTS / f"{c}.pmtiles" for c in codes]
    join(parts, args.out, ABOUT, overview(parts, capitals(codes).get))


if __name__ == "__main__":
    main()
