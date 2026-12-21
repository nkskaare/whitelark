"""Austria's topo map as our own vector tiles (`bev-topo-14`, docs/PLAN-austria.md), drawn by the app as Italy's and Sweden's.

BEV (Bundesamt für Eich- und Vermessungswesen) publishes the data behind its maps as free data under CC BY 4.0
(credit: BEV), as zips of shapefiles:

  KM500-V        the 1:500 000, 59 MB: zooms 4 to 8
  KM250-V        the 1:250 000, 241 MB: zooms 9 to 12, and the towns' ground of 13 and 14
  DLM            the landscape model, near 1:10 000, 730 MB: roads, paths, water, glaciers, lifts, huts and names, 13 and 14
  KM50-V lines   the contour lines of the 1:50 000, every 20 m, 625 MB: 13 and 14

The model has no forest, and the 1:250 000's is too coarse up close. Zooms 13 and 14 take it from ESA WorldCover 2021,
what satellites see at 10 m (CC BY 4.0), read at 20 m: about 150 MB.

Everything is cut at Austria's border, where the neighbours' own maps go on. The zips are downloaded once to
cache/bev-topo/ and the map goes to cache/bev-topo-14.pmtiles. Zooms 13 and 14 are built in blocks, one per zoom 8 tile,
each in a process of its own. When BEV publishes a new edition (data.bev.gv.at, search for "KM250-V" or "Digitales
Landschaftsmodell"), change its date in ZIPS, and the names below if they changed.

Usage:
  uv run build_bev_topo.py                                  # all of Austria
  uv run build_bev_topo.py --bbox 11.2 47.15 11.6 47.35     # a try: around Innsbruck
"""

from __future__ import annotations

import argparse
import multiprocessing
import re
import shutil
import time
import zipfile
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, as_completed
from dataclasses import replace
from pathlib import Path

import mercantile
import numpy as np
import pyogrio
import rasterio
import shapely
from pyproj import Transformer
from rasterio import windows
from rasterio.features import shapes, sieve
from rasterio.transform import from_bounds
from rasterio.warp import Resampling, reproject, transform_bounds
from shapely.geometry import shape

from build_bev_map import download
from vector_tiles import MERC, About, Features, Layer, cut, join, joined, write

HERE = Path(__file__).parent
CACHE = HERE / "cache" / "bev-topo"
OUT = HERE / "cache" / "bev-topo-14.pmtiles"
PARTS = CACHE / "parts"
BEV = "https://data.bev.gv.at/download"
# The folder each data set is unpacked to, and its zips.
ZIPS = {
    "KM500": [f"{BEV}/KM_V/KM500/20260723/KM500-V-SHAPE_20260723.zip"],
    "KM250": [f"{BEV}/KM_V/KM250/20260723/KM250-V-SHAPE_20260723.zip"],
    "DLM": [
        f"{BEV}/DLM/DLM_20260323/DLM_{theme}_20260323.zip"
        for theme in ("1000_VERKEHR", "2000_BAUTEN", "4000_GEWAESSER", "5000_BODENBEDECKUNG", "7000_NAMEN")
    ],
    "KM50": [f"{BEV}/KM_V/KM50/20210701/KM50-V_HOEHENSCHICHTLINIEN_SHP_20210701.zip"],
}
DETAIL_ZOOMS = (13, 14)
BUILDS = 4  # blocks at once
WORLDCOVER = (
    "https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{}_Map.tif"
)
WORLDCOVER_TILES = [f"N{lat}E{lon:03}" for lat in (45, 48) for lon in (9, 12, 15)]
TREES = 10  # its class
FOREST_PIXEL = 15  # Mercator metres (10 m on the ground): the grid the forest's edge is drawn on
SPECK = 50  # pixels (half a hectare): smaller woods and clearings are left out
AUSTRIA = (9.5, 46.3, 17.2, 49.1)
LAMBERT, GAUSS_KRUEGER, MERCATOR = 3416, 31255, 3857  # the landscape model is in Gauss-Krüger, the maps in Lambert
UNKNOWN = 9999  # the model's height where it has none
SAME_PLACE = 22_000  # Mercator metres (15 km): two areas of one name nearer than this are one thing
TY = ["OBJEKTART"]
# Austria's outline, in the 1:250 000: the ground under it all, and what everything is cut to.
LAND = Layer("land", "KM250/VERWALTUNGSGRENZEN_F", TY, lambda _: (4, {}))
ABOUT = About(
    "Austria's topo map",
    "© BEV (CC BY 4.0), forest: © ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) "
    "processed by ESA WorldCover consortium (CC BY 4.0)",
    "CC BY 4.0, https://creativecommons.org/licenses/by/4.0/",
    [
        "land",
        "wood",
        "ground",
        "ice",
        "water",
        "stream",
        "contour",
        "road",
        "rail",
        "path",
        "lift",
        "power",
        "barrier",
        "stop",
        "place",
    ],
)


def plain(name: str | None) -> str:
    """A name as it is said, not as it is set on the paper map ("Tuxer- -Ferner", "Lindauer Htt.", "BRUCK an der Mur")."""
    name = re.sub(r"-\s+-", " ", name or "")
    name = name.replace("Htt.", "Hütte").replace("htt.", "hütte")
    name = re.sub(r"(?<=[a-zäöüß])h\.$", "haus", name)
    name = re.sub(r"[^\W\d_]{3,}", lambda w: w[0].capitalize() if w[0].isupper() else w[0], name)
    return " ".join(name.split())


def only(kinds: dict[str, tuple[int, dict]]):
    """By the kind of thing: the zoom it starts at and what is said of it."""
    return lambda t, *_: kinds.get(t)


def not_in_tunnel(pick):
    """Roads and railways under the ground are left out."""
    return lambda t, where: None if where and "unnel" in where else pick(t)


def town(name: str, status: str, people: float):
    """Places by their size, and the towns in bold (BEV leaves out how many live in most of the smallest ones)."""
    name = plain(name)
    if not name or status == "Stadtteil":
        return None
    for zoom, least in ((4, 1_000_000), (5, 130_000), (6, 50_000), (7, 12_000), (8, 6_000), (9, 5_000)):
        if people >= least:
            return zoom, {"kind": "town", "name": name, "size": round(people / 1000)}
    kind = "town" if status == "Stadt" else "village"
    zoom = 9 if status == "Stadt" else 10 if people >= 1500 else 11 if people >= 300 or status == "Markt" else 12
    return zoom, {"kind": kind, "name": name, "size": round(max(people, 0) / 1000, 1)}


def region(zooms: dict[str, tuple[int, int]]):
    """Mountain ranges, valleys and lands, by how long they are: (the first zoom, the size of the letters)."""

    def pick(ty: str, name: str, length: str):
        zoom, size = zooms.get((length or "").removeprefix("Länge "), (0, 0))
        return (zoom, {"kind": "terrain", "name": plain(name), "size": size}) if zoom and name else None

    return pick


def lake(steps: tuple[tuple[float, int], ...], kinds: set[str]):
    """Lakes' names, the largest first (`steps`: square kilometres and the zoom)."""

    def pick(ty: str, name: str, area: float):
        zoom = next((z for least, z in steps if area >= least), None)
        return (zoom, {"kind": "lake", "name": plain(name), "size": 12}) if zoom and name and ty in kinds else None

    return pick


def top(ty: str, name: str, height: int, rank: str):
    """Summits and passes: the highest of each range first."""
    if not name or height < 0 or ty not in ("Kotenkreuz", "Kotenpunkt Pass", "Kotenpunkt fiktiv"):
        return None
    kind = "pass" if "Pass" in ty else "peak"
    zoom = 9 if rank == "höchste Gebirgshöhe" else 10 if rank == "Berg Pass groß" else 11
    return zoom, {"kind": kind, "name": plain(name), "ele": height, "rank": height}


def contour(ty: str, height: int):
    """Every 100 m, the 500 m ones heavier; the 50 m ones, which only the low hills have, are left out."""
    if ty.startswith("Zwischen"):
        return None
    main = ty.startswith("Haupt")
    return (10 if main else 11), {"ele": height} | ({"index": 1} if main else {}) | (
        {"ice": 1} if ty.endswith("blau") else {}
    )


def stream(zooms: dict[str, int], named: tuple[str, ...] = ()):
    def pick(width: str, name: str, length: str):
        zoom = next((z for w, z in zooms.items() if w in width), None)
        return (zoom, {"name": plain(name)} if name and length in named else {}) if zoom else None

    return pick


def road(ty: str, where: str):
    """The model's ways: roads by their class, and the tracks and paths left to `way`."""
    if where == "Tunnel" or ty not in ROADS:
        return None
    return ROADS[ty]


def way(ty: str, where: str):
    return None if where in ("Tunnel", "Fährverbindung") else WAYS.get(ty)


def brook(ty: str, name: str, where: str):
    """A wide river is an area of its own; what runs in a pipe or through a lake is not drawn."""
    if where in ("Logische Verbindung", "Unterirdisch") or ty == "Fluss > 20 m Breite":
        return None
    return (14 if "zeitweise" in ty else 13), {"name": name} if name else {}


def home(ty: str, name: str, people: str):
    """Towns, villages, and the hamlets and farms between them."""
    if not name or "aufgelassen" in ty:
        return None
    size = {"> 100.000": 100, "25.000-100.000": 40, "5.000-25.000": 10, "2.000-5.000": 3}.get(people, 0)
    kind = {"Stadt": "town", "Markt": "village", "Dorf": "village"}.get(ty, "hamlet")
    return (14 if ty == "Einzelhäuser" else 13), {"kind": kind, "name": name, "size": size + (ty == "Markt")}


def landform(ty: str, name: str, height: int):
    if not name:
        return None
    if ty in ("Berggipfel", "Übergang"):
        known = {"ele": height, "rank": height} if 0 < height < UNKNOWN else {}
        return 13, {"kind": "peak" if ty == "Berggipfel" else "pass", "name": name} | known
    zoom, size = {"Gebirge": (13, 20), "Tal": (13, 12)}.get(ty, (14, 10))
    return zoom, {"kind": "terrain", "name": name, "size": size}


def named(kind: str, sizes: dict[str, tuple[int, int]]):
    """Names the model places, by their kind: (the first zoom, the size of the letters)."""

    def pick(ty: str, name: str):
        zoom, size = sizes.get(ty, (0, 0))
        return (zoom, {"kind": kind, "name": name, "size": size}) if zoom and name else None

    return pick


def line_20m(ty: str, height: float):
    """Every 20 m, the 100 m ones heavier, and the 10 m ones BEV adds where the ground is flat; not the ticks in hollows."""
    if ty == "Vertiefung":
        return None
    index, fine = ty == "Haupt_HSL", ty == "Zwischen_HSL"
    return (14 if fine else 13), {"ele": round(height)} | ({"index": 1} if index else {}) | (
        {"fine": 1} if fine else {}
    )


ROCK, BUILT = {"kind": "rock"}, {"kind": "built"}
MOTORWAY, MAIN, ROAD = {"kind": "motorway"}, {"kind": "main"}, {"kind": "road"}
TRACK, PATH, PEOPLE = {"kind": "track"}, {"kind": "path"}, {"kind": "people"}
# The landscape model's ways (its F_NAME).
ROADS = {
    "Bundesstraße A": (13, MOTORWAY),
    "Bundesstraße S": (13, MOTORWAY),
    "Bundesstraße R": (13, MOTORWAY),
    "Landesstraße B": (13, MAIN),
    "Landesstraße L": (13, ROAD),
    "Regionalstraße": (13, ROAD),
    "Ortsgasse": (13, ROAD),
    "Betriebsstraße": (14, ROAD),
    "Rastanlagezu- und abfahrt": (14, ROAD),
}
WAYS = {
    "Fahrweg": (13, TRACK),
    "Traktorweg": (13, TRACK),
    "Fußweg breit": (13, PATH),
    "Fußweg": (13, PATH),
    "Fußspur": (13, PATH),
}
NAMED = ["F_NAME", "NAME"]
CABLEWAY = {"kind": "cableway"}
# Single things with a sign, by the model's F_NAME, or by its F_NAME and ART: the sign (the app's vector/signs.ts) and
# who gives way where they crowd (0: nobody, always shown; else the lowest number stays).
SIGNS = {
    "Schutzhütte": ("hut", 0),
    "Biwakschachtel": ("shelter", 0),
    "Gipfelkreuz": ("cross", 0),
    "Ausflugsgasthof": ("inn", 1),
    ("Forsteinrichtung", "Jagdhütte"): ("hunting", 1),
    "Wasserfall": ("waterfall", 2),
    "Höhle": ("cave", 2),
    "Quelle": ("spring", 3),
    "Burg, Schloss": ("castle", 4),
    "Ruine": ("ruin", 4),
    "Turm, Warte": ("tower", 4),
    ("Bahnhof Gebäude", "Hauptbahnhof"): ("station", 4),
    ("Bahnhof Gebäude", "Bahnhof"): ("station", 4),
    ("Bahnhof Gebäude", "Haltestelle"): ("station", 4),
    "Talstation": ("liftstation", 4),
    "Zwischenstation": ("liftstation", 4),
    "Bergstation": ("liftstation", 4),
    ("Versammlungsort rel. Gesellschaften", "Kapelle"): ("chapel", 5),
    **{
        ("Versammlungsort rel. Gesellschaften", f"{church} {towers}"): ("church", 5)
        for church in ("Kirche", "Kirche, Kloster", "Kirche, Stift")
        for towers in ("eintürmig", "mehrtürmig")
    },
    "Parkplatz": ("parking", 6),
    "Sender": ("mast", 6),
    ("Kultur-Touristisches Objekt", "Denkmal"): ("monument", 7),
    ("Kultur-Touristisches Objekt", "Wegkreuz"): ("wayside", 8),
    ("Kultur-Touristisches Objekt", "Bildstock"): ("wayside", 8),
}


def sign(ty: str, height: float, name: str | None = None, art: str | None = None):
    """A single thing with its sign, name and height."""
    kind, minor = SIGNS.get(ty) or SIGNS.get((ty, art)) or (None, 0)
    if not kind:
        return None
    # The height is said under the name, of what one walks to.
    said = 0 < height < UNKNOWN and kind in ("hut", "shelter", "inn", "hunting")
    return (14 if minor else 13), {"kind": kind} | ({"minor": minor} if minor else {}) | (
        {"name": name} if name else {}
    ) | ({"ele": round(height)} if said else {})


# Each data set: its zooms and its layers, with the zoom each thing starts at.
SETS: dict[str, tuple[range, list[Layer]]] = {
    "KM500": (
        range(4, 9),
        [
            Layer("wood", "BODENBEDECKUNG", TY, only({"Wald": (4, {"kind": "conifer"})}), min_area=20),
            Layer("ground", "BODENBEDECKUNG", TY, only({"Fels": (7, ROCK)}), min_area=12),
            Layer("ground", "SIEDLUNGSFLAECHEN", TY, only({"Siedlungsfläche": (6, BUILT)}), min_area=12),
            Layer("ice", "GEWAESSERFLAECHEN", TY, only({"Gletscher": (4, {"kind": "glacier"})}), min_area=8),
            Layer("water", "GEWAESSERFLAECHEN", TY, only({k: (4, {}) for k in ("See", "Fluss", "Kanal")}), min_area=8),
            Layer(
                "stream",
                "GEWAESSERLINIEN",
                ["BREITE"],
                only({"0,3 mm": (4, {}), "0,2 mm": (6, {}), "0,15 mm": (7, {}), "0,1 mm": (8, {})}),
            ),
            Layer(
                "rail",
                "BAHN",
                ["OBJEKTART", "LAGE"],
                not_in_tunnel(only({"Bahn mehrgleisig": (7, {}), "Bahn eingleisig": (8, {})})),
            ),
            Layer(
                "road",
                "STRASSEN",
                ["OBJEKTART", "LAGE"],
                not_in_tunnel(
                    only(
                        {
                            "Autobahn": (5, MOTORWAY),
                            "Schnellstraße": (5, MOTORWAY),
                            "Straße 1": (7, MAIN),
                            "Ortsstraße 1": (8, MAIN),
                        }
                    )
                ),
            ),
            Layer(
                "place",
                "GEWAESSERFLAECHEN",
                ["OBJEKTART", "NAME", "FLAECHE"],
                lake(((40, 7), (9, 8)), {"See"}),
                point=True,
            ),
            Layer(
                "place",
                "RAUMGLIEDERUNG",
                ["OBJEKTART", "NAME", "AUSDEHNUNG"],
                region({"> 75 km": (7, 14), "50-80 km": (8, 12)}),
                point=True,
            ),
            Layer("place", "SIEDLUNGSFLAECHEN", ["NAME", "STATUT", "EINWOHNER"], town, point=True),
            Layer("place", "SIEDLUNGSPUNKTE", ["NAME", "STATUT", "EINWOHNER"], town),
        ],
    ),
    "KM250": (
        range(9, 13),
        [
            Layer("wood", "BODENBEDECKUNG_F", TY, only({"Wald": (9, {"kind": "conifer"})}), min_area=20),
            Layer("ground", "BODENBEDECKUNG_F", TY, only({"Fels": (9, ROCK)}), min_area=12),
            Layer(
                "ground",
                "SIEDLUNG_F",
                TY,
                only({"Siedlungsflaeche": (9, BUILT), "Industrieflaeche": (9, BUILT)}),
                min_area=12,
            ),
            Layer("ice", "BODENBEDECKUNG_F", TY, only({"Gletscher": (9, {"kind": "glacier"})}), min_area=8),
            Layer("water", "WASSER_F", TY, only({"Wasserflaeche": (9, {})}), min_area=8),
            Layer(
                "stream",
                "WASSER_L",
                ["OBJEKTART", "NAME", "LAENGE"],
                stream(
                    {"0,35 mm": 9, "0,20 mm": 9, "0,15 mm": 10, "0,10 mm": 11}, ("30-75 km", "75-300 km", "> 300 km")
                ),
            ),
            Layer("contour", "HOEHENLINIEN_L", ["OBJEKTART", "HOEHE"], contour),
            Layer(
                "path",
                "WEG_L",
                TY,
                only(
                    {
                        "Fahrweg": (12, {"kind": "track"}),
                        "Traktorweg": (12, {"kind": "track"}),
                        "Fußweg": (12, {"kind": "path"}),
                    }
                ),
            ),
            Layer(
                "road",
                "STRASSE_L",
                ["OBJEKTART", "LAGE"],
                not_in_tunnel(
                    only(
                        {
                            "Autobahn": (9, MOTORWAY),
                            "Autostraße": (9, MOTORWAY),
                            "Autobahn/Autostraße Rampe": (12, MOTORWAY),
                            "Straße 1. Ordnung": (9, MAIN),
                            "Straße 2. Ordnung": (10, ROAD),
                            "Straße 3. Ordnung": (11, ROAD),
                        }
                    )
                ),
            ),
            Layer(
                "rail",
                "BAHN_L",
                ["OBJEKTART", "LAGE"],
                not_in_tunnel(only({"Bahn mehrgleisig": (9, {}), "Bahn eingleisig": (9, {}), "Bahn schmal": (9, {})})),
            ),
            Layer(
                "lift",
                "LIFT_L",
                TY,
                only({k: (11, {"kind": "people"}) for k in ("Personenseilbahn", "Sessellift", "Schrägaufzug")}),
            ),
            Layer(
                "stop",
                "EINZELSIGNATUREN_P",
                ["OBJEKTART", "NAME_OEK"],
                lambda ty, name: (11, {"kind": "hut", "name": plain(name)}) if ty == "Schutzhaus" else None,
            ),
            Layer(
                "place",
                "WASSER_F",
                ["OBJEKTART", "NAME", "FLAECHE"],
                lake(((3, 9), (0.8, 10), (0.3, 11), (0.1, 12)), {"Wasserflaeche"}),
                point=True,
            ),
            Layer(
                "place",
                "BODENBEDECKUNG_F",
                ["OBJEKTART", "NAME"],
                lambda ty, name: (
                    (11, {"kind": "ice", "name": plain(name), "size": 10}) if ty == "Gletscher" and name else None
                ),
                point=True,
            ),
            Layer(
                "place",
                "LANDSCHAFT_F",
                ["OBJEKTART", "NAME", "AUSDEHNUNG"],
                region(
                    {
                        "> 50 km": (9, 16),
                        "25-50 km": (9, 13),
                        "15-30 km": (10, 12),
                        "8-20 km": (10, 11),
                        "5-15 km": (11, 10),
                    }
                ),
                point=True,
            ),
            Layer("place", "HOEHENPUNKTE_P", ["OBJEKTART", "NAME", "HOEHE", "LAGE"], top),
            Layer("place", "SIEDLUNG_F", ["NAME", "STATUT", "EINWOHNER"], town, point=True),
            Layer("place", "SIEDLUNG_P", ["NAME", "STATUT", "EINWOHNER"], town),
        ],
    ),
}

FOREST = Layer("wood", "", [], lambda: None, min_area=20)
# Zooms 13 and 14, over the forest: the landscape model, and the 1:250 000's towns (the model has none). No rock: the
# model has none either, and the 1:250 000's lies hundreds of metres off up close.
DETAIL = [
    Layer(
        "ground",
        "KM250/SIEDLUNG_F",
        TY,
        only({"Siedlungsflaeche": (13, BUILT), "Industrieflaeche": (13, BUILT)}),
        min_area=12,
    ),
    Layer("ice", "DLM/BOD_5300_WASSER_F", ["F_NAME"], only({"Gletscher": (13, {"kind": "glacier"})}), min_area=8),
    Layer(
        "water",
        "DLM/BOD_5300_WASSER_F",
        ["F_NAME"],
        only({k: (13, {}) for k in ("See, Teich", "Fluss 5-20 m Breite", "Fluss > 20 m Breite")}),
        min_area=8,
    ),
    Layer("stream", "DLM/GEW_4100_FLIESSEND_L", ["F_NAME", "NAME", "LAGE"], brook),
    Layer("contour", "KM50/KMV50_HOEHENSCHICHTLINIEN", ["HSL_KAT", "HOEHE"], line_20m),
    Layer("path", "DLM/VER_1100_STRASSE_L", ["F_NAME", "LAGE"], way),
    Layer("road", "DLM/VER_1100_STRASSE_L", ["F_NAME", "LAGE"], road),
    Layer(
        "rail",
        "DLM/VER_1300_BAHN_L",
        ["F_NAME", "LAGE"],
        not_in_tunnel(
            only(
                {k: (13, {}) for k in ("Normalspurbahn", "Schmalspurbahn", "Zahnradbahn")}
                | {k: (14, {}) for k in ("Anschlussbahn", "U-Bahn", "Straßenbahn")}
            )
        ),
    ),
    Layer(
        "lift",
        "DLM/VER_1400_LIFT_L",
        ["F_NAME"],
        only(
            {k: (13, PEOPLE) for k in ("Kabinenumlaufseilbahn", "Personenseilbahn", "Sessellift", "Schrägaufzug")}
            | {"Schlepplift": (13, PEOPLE)}
            | {k: (13, CABLEWAY) for k in ("Materialseilbahn", "Lawinensprengseilbahn")}
        ),
    ),
    Layer("power", "DLM/BAU_2700_STROMLEITUNG_L", ["F_NAME"], lambda _: (13, {})),
    # Rows of barriers, and single ones, which are lines of a metre or two.
    Layer(
        "barrier",
        "DLM/BAU_2500_SONSTIGE_L",
        ["F_NAME", "ART"],
        lambda ty, art: (14 if art == "Punkt" else 13, {}) if ty == "Lawinen-, Steinschlagschutzbau" else None,
    ),
    *(
        Layer("stop", f"DLM/{table}", ["F_NAME", "HOEHE", *more], sign)
        for table, *more in (
            ("BAU_2100_KOMMUNAL_P", "NAME", "ART"),
            ("BAU_2200_BETRIEB_P", "NAME"),
            ("BAU_2300_KULTUR_P", "NAME", "ART"),
            ("GEW_4300_BAUTEN_P", "NAME"),
            ("VER_1200_BAUTEN_P", "NAME", "ART"),
            ("VER_1500_LIFTSTATION_P",),
        )
    ),
    Layer("place", "DLM/NAM_7100_SIEDLUNG_P", ["F_NAME", "NAME", "EW_KLASSE"], home),
    Layer(
        "place",
        "DLM/NAM_7200_GEBIET_P",
        NAMED,
        named(
            "terrain",
            {
                "Gebiet > 10 km Länge": (13, 20),
                "Gebiet 5-10 km Länge": (13, 16),
                "Gebiet 2-5 km Länge": (13, 12),
                "Gebiet < 2 km Länge": (14, 10),
            },
        ),
    ),
    Layer("place", "DLM/NAM_7300_GELAENDEFORM_P", ["F_NAME", "NAME", "HOEHE"], landform),
    Layer(
        "place",
        "DLM/NAM_7400_GLETSCHER_P",
        NAMED,
        named(
            "ice",
            {
                "Gletscher > 6 km Länge": (13, 16),
                "Gletscher 2-6 km Länge": (13, 13),
                "Gletscher < 2 km Länge": (13, 10),
            },
        ),
    ),
    Layer(
        "place",
        "DLM/NAM_7500_GEWAESSER_P",
        NAMED,
        named("lake", {"See > 5 km2": (13, 20), "See 2-5 km2": (13, 16), "See < 2 km2": (13, 10)}),
    ),
    Layer("place", "DLM/NAM_7500_GEWAESSER_P", NAMED, named("river", {"Fluss > 20 m Breite": (13, 13)})),
]
# Lines the model cuts at every crossing: joined again, so dashes run on and tiles are small.
JOINED = {"path", "road", "rail", "stream", "power"}


def fetch(name: str) -> None:
    """A data set's shapefiles, side by side in a folder (the zips' own folders have names in another encoding)."""
    folder = CACHE / name
    if folder.exists():
        return
    part = CACHE / f"{name}.part"
    part.mkdir(parents=True, exist_ok=True)
    for url in ZIPS[name]:
        with zipfile.ZipFile(download(url, CACHE / url.rsplit("/", 1)[1])) as z:
            for member in z.infolist():
                file = Path(member.filename).name.removeprefix(f"{name}_")
                if file.rsplit(".", 1)[-1] in ("shp", "shx", "dbf", "prj", "cpg"):
                    with z.open(member) as src, (part / file).open("wb") as dst:
                        shutil.copyfileobj(src, dst, 1 << 24)
    part.rename(folder)


def fetch_forest() -> None:
    """Where there are trees, at 20 m: WorldCover's tiles read at half their size, so a quarter is downloaded."""
    folder = CACHE / "forest"
    folder.mkdir(parents=True, exist_ok=True)
    for tile in WORLDCOVER_TILES:
        out = folder / f"{tile}.tif"
        if out.exists():
            continue
        with rasterio.open(f"/vsicurl/{WORLDCOVER.format(tile)}", overview_level=0) as src:
            trees = (src.read(1) == TREES).astype("uint8")
            profile = {"driver": "GTiff", "count": 1, "dtype": "uint8", "compress": "deflate", "tiled": True}
            part = out.with_suffix(".part")
            with rasterio.open(
                part, "w", **profile, width=src.width, height=src.height, crs=src.crs, transform=src.transform
            ) as dst:
                dst.write(trees, 1)
        part.rename(out)


def forest(border, box: tuple[float, ...]) -> Features | None:
    """The forest in a box (Mercator), its edge smoothed. In pieces of a zoom 10 tile that lap over each other a little,
    so no shape is huge and no seam shows."""
    side, lap = 2 * MERC / 2**10, 10 * FOREST_PIXEL
    found = []
    for west in np.arange(box[0], box[2], side):
        for south in np.arange(box[1], box[3], side):
            piece = (west - lap, south - lap, west + side + lap, south + side + lap)
            if not shapely.intersects(border, shapely.box(*piece)):
                continue
            n = round((piece[2] - piece[0]) / FOREST_PIXEL)
            grid = from_bounds(*piece, n, n)
            trees = np.zeros((n, n), "float32")
            for file in sorted((CACHE / "forest").glob("*.tif")):
                with rasterio.open(file) as src:
                    west4, south4, east4, north4 = transform_bounds(MERCATOR, src.crs, *piece)
                    b = src.bounds
                    if west4 > b.right or east4 < b.left or south4 > b.top or north4 < b.bottom:
                        continue
                    window = windows.from_bounds(west4, south4, east4, north4, src.transform)
                    window = (
                        window.round_offsets()
                        .round_lengths(op="ceil")
                        .intersection(windows.Window(0, 0, src.width, src.height))
                    )
                    part = np.zeros((n, n), "float32")
                    reproject(
                        src.read(1, window=window).astype("float32"),
                        part,
                        src_transform=src.window_transform(window),
                        src_crs=src.crs,
                        dst_transform=grid,
                        dst_crs=f"EPSG:{MERCATOR}",
                        resampling=Resampling.cubic_spline,  # smooths too
                    )
                    trees = np.maximum(trees, part)
            mask = sieve((trees > 0.5).astype("uint8"), SPECK)
            found += [shape(g) for g, _ in shapes(mask, mask=mask == 1, transform=grid)]
    if not found:
        return None
    geoms = shapely.make_valid(shapely.simplify(np.array(found), FOREST_PIXEL))
    edge = ~shapely.contains_properly(border, geoms)
    geoms[edge] = shapely.intersection(geoms[edge], border)
    geoms = shapely.get_parts(shapely.get_parts(geoms))
    geoms = geoms[shapely.get_dimensions(geoms) == 2]
    return Features(FOREST, geoms, [{"kind": "conifer"}] * len(geoms), np.full(len(geoms), 13))


def one_each(geoms: np.ndarray, picked: list) -> list[int]:
    """Of areas with the same name near each other (a lake or a town in parts), the largest: its name is said once."""
    kept: dict[str, list[int]] = {}
    for i in np.argsort(-shapely.area(geoms)):
        same = kept.setdefault(picked[i][1]["name"], [])
        if all(shapely.distance(geoms[i], geoms[k]) > SAME_PLACE for k in same):
            same.append(int(i))
    return sorted(i for same in kept.values() for i in same)


def read(layer: Layer, border, rivers: set[str], box: tuple[float, ...] | None = None) -> Features | None:
    """A layer's shapes inside the border, in Web Mercator; `box` (also Mercator): only what meets it."""
    crs = GAUSS_KRUEGER if layer.table.startswith("DLM/") else LAMBERT
    meta, _, wkb, values = pyogrio.raw.read(
        CACHE / f"{layer.table}.shp",
        columns=layer.columns,
        force_2d=True,
        bbox=box and Transformer.from_crs(MERCATOR, crs, always_xy=True).transform_bounds(*box),
    )
    order = {n: i for i, n in enumerate(meta["fields"])}
    picked = [layer.pick(*row) for row in zip(*(values[order[c]].tolist() for c in layer.columns), strict=True)]
    # A wide river's water has its name too: that stands along its line. (Towns keep theirs: Wien, Enns and Steyr are
    # rivers as well.)
    keep = [
        i
        for i, p in enumerate(picked)
        if p and wkb[i] is not None and not (p[1].get("kind") == "lake" and p[1]["name"] in rivers)
    ]
    if not keep:
        return None
    to_merc = Transformer.from_crs(crs, MERCATOR, always_xy=True)
    geoms = shapely.transform(
        shapely.from_wkb(wkb[keep]), lambda c: np.column_stack(to_merc.transform(c[:, 0], c[:, 1]))
    )
    picked = [picked[i] for i in keep]
    dims = shapely.get_dimensions(geoms)
    geoms = np.where(dims == 2, shapely.make_valid(geoms), geoms)
    if layer.point:  # a range or a land that is mostly abroad has its name there
        here = shapely.area(shapely.intersection(geoms, border)) > shapely.area(geoms) / 2
        geoms, picked, dims = geoms[here], [p for p, h in zip(picked, here, strict=True) if h], dims[here]
    # Cut to Austria: only what crosses the border needs the work.
    edge = ~shapely.contains_properly(border, geoms)
    geoms[edge] = shapely.intersection(geoms[edge], border)
    # What a cut leaves of an area can be stray lines and points: only what has its own dimension is kept.
    parts, of = shapely.get_parts(geoms, return_index=True)
    sub, at = shapely.get_parts(parts, return_index=True)
    of = of[at]
    ok = (shapely.get_dimensions(sub) == dims[of]) & ~shapely.is_empty(sub)
    geoms, picked = sub[ok], [picked[i] for i in of[ok]]
    if not len(geoms):
        return None
    if layer.point:
        kept = one_each(geoms, picked)
        geoms, picked = shapely.point_on_surface(geoms[kept]), [picked[i] for i in kept]
    return Features(layer, geoms, [p for _, p in picked], np.array([z for z, _ in picked]))


def country() -> Features:
    """Austria, whole."""
    f = read(LAND, shapely.box(-MERC, -MERC, MERC, MERC), set())
    shapely.prepare(f.geoms)
    return f


def make(name: str, zoom: int, bounds: tuple[float, ...]) -> list[tuple[int, bytes, dict[str, int]]]:
    """One of the zooms 4 to 12, in a process of its own."""
    land = country()
    border = shapely.multipolygons(land.geoms)
    shapely.prepare(border)
    lines = pyogrio.raw.read(CACHE / "KM250" / "WASSER_L.shp", columns=["NAME"], read_geometry=False)[3][0]
    rivers = {plain(n) for n in lines.tolist() if n}
    layers = [replace(x, table=f"{name}/{x.table}") for x in SETS[name][1]]
    features = [land, *(read(x, border, rivers) for x in layers)]
    return cut([f for f in features if f], mercantile.tiles(*bounds, zooms=[zoom]))


def build(block: mercantile.Tile, bounds: tuple[float, ...]) -> str:
    """One block's tiles of zooms 13 and 14, in a process of its own."""
    start = time.time()
    b = mercantile.xy_bounds(block)
    pad = (b.right - b.left) / 50  # past the edge: a tile's own buffer is a sixty-fourth at most
    edge = (b.left - pad, b.bottom - pad, b.right + pad, b.top + pad)
    land = country()
    border = shapely.intersection(shapely.multipolygons(land.geoms), shapely.box(*edge))
    done = []
    if not border.is_empty:
        shapely.prepare(border)
        features = [f for f in (forest(border, edge), *(read(x, border, set(), edge) for x in DETAIL)) if f]
        features = [land, *(joined(f) if f.layer.name in JOINED else f for f in features)]
        for z in DETAIL_ZOOMS:
            wanted = set(mercantile.tiles(*bounds, zooms=[z]))
            done += cut(features, [t for t in mercantile.children(block, zoom=z) if t in wanted])
        done.sort(key=lambda d: d[0])
    out = PARTS / f"{block.x}-{block.y}.pmtiles"
    if not done:
        return "nothing here"
    write(out, ((tid, data) for tid, data, _ in done), mercantile.bounds(block), ABOUT, *DETAIL_ZOOMS)
    sizes: Counter[str] = Counter()
    for *_, layers in done:
        sizes.update(layers)
    heavy = ", ".join(f"{n} {s / 1e6:.0f}" for n, s in sizes.most_common(5))
    return f"{len(done)} tiles, {out.stat().st_size / 1e6:.0f} MB in {time.time() - start:.0f} s (MB unzipped: {heavy})"


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("WEST", "SOUTH", "EAST", "NORTH"), default=AUSTRIA)
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    for name in ZIPS:
        fetch(name)
    fetch_forest()
    shutil.rmtree(PARTS, ignore_errors=True)
    PARTS.mkdir(parents=True)
    fresh = multiprocessing.get_context("spawn")
    tiles = []
    with ProcessPoolExecutor(BUILDS, fresh, max_tasks_per_child=1) as pool:
        jobs = {z: pool.submit(make, name, z, args.bbox) for name, (zooms, _) in SETS.items() for z in reversed(zooms)}
        blocks = {pool.submit(build, b, args.bbox): b for b in mercantile.tiles(*args.bbox, zooms=[8])}
        for z, job in sorted(jobs.items()):
            made = job.result()
            tiles += [t[:2] for t in made]
            print(f"zoom {z}: {len(made)} tiles, {sum(len(t[1]) for t in made) / 1e6:.1f} MB", flush=True)
        for n, job in enumerate(as_completed(blocks), 1):
            b = blocks[job]
            print(f"block {n}/{len(blocks)} {b.x}-{b.y}: {job.result()}", flush=True)
    join(sorted(PARTS.glob("*.pmtiles")), args.out, ABOUT, sorted(tiles, key=lambda t: t[0]))


if __name__ == "__main__":
    main()
