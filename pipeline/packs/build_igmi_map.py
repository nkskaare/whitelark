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

IGMI has no cliffs, and in some provinces no rock: both are OpenStreetMap's (ODbL, osm.py; extracts of 2.3 GB for all of
Italy, 0.6 GB for the north-west), as is scree where IGMI has none.

Usage:
  uv run build_igmi_map.py all                  # Italy: 107 provinces, about 17 GB downloaded once
  uv run build_igmi_map.py AO BZ                # some provinces
  uv run build_igmi_map.py AO --out try.pmtiles # joined into another file
"""

from __future__ import annotations

import argparse
import math
import re
import tempfile
import threading
import zipfile
from collections.abc import Iterable
from pathlib import Path

import numpy as np
import pyogrio
import shapely

from osm import CLIFFS, nature, rock_and_cliffs, without
from overview import overview
from regions import build_all, download, make_part, read
from vector_tiles import About, Features, Layer, join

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


ABOUT = About(
    "igmi-topo",
    "© IGMI, DBSN (ODbL), © OpenStreetMap contributors",
    "ODbL-1.0",
    [*dict.fromkeys(x.name for x in (*LAYERS, CLIFFS))],
)
# Geofabrik's five extracts of Italy, each by its first province in PROVINCES, which go in the same order.
EXTRACTS = {"AO": "nord-ovest", "BZ": "nord-est", "MS": "centro", "AQ": "sud", "TP": "isole"}


def extract(code: str) -> str:
    return "europe/italy/" + [EXTRACTS[c] for c in PROVINCES[: PROVINCES.index(code) + 1] if c in EXTRACTS][-1]


extracting = threading.Lock()


def less(f: Features, over: list[shapely.Geometry], kind: str | None = None) -> Features:
    """The shapes, those of one kind if given, less what lies under others."""
    geoms = shapely.make_valid(f.geoms)
    mine = np.array([kind in (None, p["kind"]) for p in f.props])
    geoms[mine] = without(geoms[mine], over)
    keep = np.flatnonzero(shapely.area(geoms) > 0)
    return Features(f.layer, geoms[keep], [f.props[i] for i in keep], f.zooms[keep])


def mountains(source: Path, features: list[Features]) -> list[Features]:
    """Rock, scree and cliffs from OpenStreetMap. IGMI has no cliffs (its scarps are any sudden change of slope, a road's
    bank too), and in some provinces no rock, only scree (Aosta Valley). IGMI's ground goes before OpenStreetMap's, but
    in those provinces OpenStreetMap's rock goes before IGMI's scree and moraine."""
    area = shapely.union_all(shapely.make_valid(np.concatenate([f.geoms for f in features if f.layer.name == "land"])))
    shapely.prepare(area)
    ground = [i for i, f in enumerate(features) if f.layer.name == "ground"]
    own = [g for f in features if f.layer.name in ("ice", "wood", "water") for g in f.geoms]
    has_rock = any(p["kind"] == "rock" for i in ground for p in features[i].props)
    below = [g for i in ground for g in features[i].geoms]
    if has_rock:
        return features + rock_and_cliffs(source, area, own + below)
    more = rock_and_cliffs(source, area, own)
    rock = [g for f in more for g, p in zip(f.geoms, f.props, strict=True) if p.get("kind") == "rock"]
    for i in ground:
        features[i] = less(features[i], rock)
    # OpenStreetMap's scree only where IGMI has no ground: IGMI tells moraine from scree.
    return features + [less(f, below, "scree") if f.layer.name == "ground" else f for f in more]


def fetch(code: str) -> None:
    with extracting:  # one at a time: the provinces of a part of Italy share it
        nature(extract(code))
    download(SOURCE.format(code, DATES[code]), CACHE / f"{code}.zip", UA)


def build(code: str) -> str:
    """One province's tiles, in a process of its own: what it read is gone when it ends."""
    with tempfile.TemporaryDirectory(dir=CACHE, prefix=f"{code}-") as folder:  # the geodatabase is 3 times the zip
        with zipfile.ZipFile(CACHE / f"{code}.zip") as z:
            z.extractall(folder)
        gdb = next(Path(folder).rglob("*.gdb"))
        there = {name for name, _ in pyogrio.list_layers(gdb)}
        # The DBSN is in RDN2008 / Italy zone (EPSG:6875): the same datum as WGS 84 to well under a metre.
        features = [f for layer in LAYERS if layer.table in there and (f := read(gdb, layer, 6875))]
    features = mountains(nature(extract(code)), features)
    return make_part(features, PARTS / f"{code}.pmtiles", ABOUT)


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
    build_all(todo, fetch, build, DOWNLOADS, BUILDS)
    parts = [PARTS / f"{c}.pmtiles" for c in codes]
    join(parts, args.out, ABOUT, overview(parts, capitals(codes).get))


if __name__ == "__main__":
    main()
