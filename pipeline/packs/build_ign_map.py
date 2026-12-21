"""France's topo map as our own vector tiles (`ign-topo`), from IGN's open databases (docs/PLAN-france.md).

IGN gives them away per department, under the Licence Ouverte 2.0 (credit: IGN):

- BD TOPO: roads, paths, lifts, water, glaciers, woods, buildings, place names.
- COURBE: contour lines, every 5 m; we take every 10 m.
- OCS GE, the ground's cover: bare ground, which is rock and scree together.
- Spot heights and crevasses are in none of those. They are read from Plan IGN's vector tiles.

Rock, scree, cliffs and the heights of named summits and passes are OpenStreetMap's (ODbL, osm.py): IGN has none of
them as open data. That puts the whole tile set under the ODbL.

The archives go to cache/ign/ (kept, so a second run downloads nothing; about 0.7 GB for a department in the
mountains), the tiles to cache/ign-topo.pmtiles: zooms 8 to 14, and 4 to 7 made from those (overview.py). Never in git.
Each department becomes a file of tiles of its own (cache/ign-parts/<code>.pmtiles), as in build_igmi_map.py.

Usage:
  uv run build_ign_map.py 074                  # Haute-Savoie
  uv run build_ign_map.py 074 073 --again      # their parts made anew, after a change here
  uv run build_ign_map.py 004 005 006 026 038 073 074 --border cache/fr-alps.geojson
                                               # and their outline, for packages/core/scripts/outlines.ts
"""

from __future__ import annotations

import argparse
import gzip
import json
import re
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from html import unescape
from pathlib import Path

import mapbox_vector_tile
import mercantile
import numpy as np
import py7zr
import pyogrio
import requests
import shapely
from pmtiles.reader import MmapSource, all_tiles
from pyproj import Transformer

from osm import height, nature, summit_heights
from overview import overview
from regions import build_all, download, make_part, read
from vector_tiles import EXTENT, About, Features, Layer, join

RESOURCES = "https://data.geopf.fr/telechargement/resource/"
TILES = "https://data.geopf.fr/tms/1.0.0/PLAN.IGN/{}/{}/{}.pbf"
# The archives of a department: IGN's name for the resource, and what its files are called.
# (Two underscores: OCS GE also has files of only what changed, "_DIFF-2019-2022_GPKG_".)
ARCHIVES = {"BDTOPO": "_TOUSTHEMES_GPKG_", "COURBES": "__SHP_", "OCSGE": "__GPKG_"}
LAMBERT = 2154  # Lambert-93, on RGF93: the same datum as WGS 84 to well under a metre
DOWNLOADS, BUILDS = 1, 2  # at once: IGN shuts out who asks for more than 5 files in 5 s; a department takes some GB
HERE = Path(__file__).parent
CACHE = HERE / "cache" / "ign"
PARTS = HERE / "cache" / "ign-parts"
OUT = HERE / "cache" / "ign-topo.pmtiles"
SPOT_ZOOM = 13  # the first of Plan IGN's zooms with all the spot heights
CREVASSE_ZOOM = 14  # and with the crevasses

# The places that are a commune's main one: its people, and the zoom its name starts at when zoomed out, if at all.
SEATS: dict[str, tuple[int, int | None]] = {}  # of the department being built


def named(props: dict, raw: str | None) -> dict:
    """With its name; of several (IGN has a slash between them) the first."""
    return props | ({"name": raw.split("/")[0]} if raw else {})


def tunnel(level: str | None) -> dict:
    return {"tunnel": 1} if (level or "").startswith("-") else {}


# Woods; "Bois" and mixed forest get the ordinary green. Hedges are left out, too small to be more than specks.
WOODS = {
    "Forêt fermée de conifères": "conifer",
    "Forêt fermée mixte": "conifer",
    "Bois": "conifer",
    "Forêt fermée de feuillus": "broadleaf",
    "Peupleraie": "broadleaf",
    "Forêt ouverte": "open",
    "Lande ligneuse": "open",
}


def vegetation(nature: str):
    return (8, {"kind": WOODS[nature]}) if nature in WOODS else None


def field(nature: str):
    return (11, {"kind": "farm"}) if nature in ("Verger", "Vigne") else None


def surface(nature: str, name: str | None):
    """Lakes and rivers. Glaciers and bogs are among them, with layers of their own below."""
    return None if nature in ("Glacier, névé", "Marais") else (8, named({}, name))


def stream(order: str | None, level: str | None, fictive: bool, nature: str, flows: str | None, name: str | None):
    """By how many streams have joined it (Strahler's order), and whether it runs dry. Not in pipes, and not the made-up lines through lakes."""
    if fictive or (level or "").startswith("-") or nature in ("Glacier, névé", "Conduit forcé", "Conduit buse"):
        return None
    zooms = {"1": 13, "2": 12, "3": 11, "4": 10, "5": 9}
    return zooms.get(order, 8 if order else 13), named({"dry": 1} if flows == "Intermittent" else {}, name)


def contour(ele: float | None):
    """The 100 m lines first, then the 20 m ones, and the 10 m between those last."""
    if ele is None or not float(ele).is_integer() or int(ele) % 10:
        return None
    ele = int(ele)
    if ele % 100 == 0:
        return 11, {"ele": ele, "index": 1}
    return (13, {"ele": ele}) if ele % 20 == 0 else (14, {"ele": ele, "fine": 1})


BUILT = "En service"
SMALL = ("Chemin", "Sentier", "Route empierrée", "Escalier", "Bac ou liaison maritime")


def road(nature: str, importance: str | None, level: str | None, state: str, name: str | None):
    if state != BUILT or nature in SMALL:
        return None
    if nature == "Type autoroutier":
        kind, zoom = "motorway", 8
    else:
        kind, zoom = {"1": ("main", 8), "2": ("main", 9), "3": ("main", 10), "4": ("road", 12)}.get(
            importance, ("road", 13)
        )
    return zoom, named({"kind": kind}, name) | tunnel(level)


def path(nature: str, state: str):
    if state != BUILT or nature not in SMALL:
        return None
    kinds = {"Sentier": "path", "Escalier": "path", "Bac ou liaison maritime": "boat"}
    return (14 if nature == "Escalier" else 12), {"kind": kinds.get(nature, "track")}


def trail(routes: str | None, state: str):
    """A signed walking route goes here. IGN says so on the paths and roads themselves."""
    return (11, {"kind": "trail"}) if state == BUILT and "pédestre" in (routes or "") else None


def lift(nature: str, state: str):
    if state != BUILT:
        return None
    kinds = {"Téléski": "drag", "Télésiège": "chair", "Câble transporteur": "cableway", "Tapis roulant": "drag"}
    return 12, {"kind": kinds.get(nature, "gondola")}


def wall(nature: str, detail: str | None):
    """Rows of fences against avalanches."""
    return (13, {}) if detail == "Paravalanche" else None


def signs(kinds: dict):
    """Single things with a sign: by its nature, or its nature and detail, the sign (the app's vector/signs.ts) and who
    gives way where they crowd (0: nobody, always shown; else the lowest number stays)."""

    def pick(nature: str, detail: str | None, name: str | None):
        kind, minor = kinds.get((nature, detail)) or kinds.get(nature) or (None, 0)
        if not kind:
            return None
        return (14 if minor else 12), named({"kind": kind} | ({"minor": minor} if minor else {}), name)

    return pick


PLACES = signs(
    {
        "Refuge": ("hut", 0),
        ("Refuge", "Refuge non gardé"): ("shelter", 0),
        "Abri de montagne": ("shelter", 0),
        ("Culte chrétien", "Oratoire"): ("wayside", 8),
        ("Culte chrétien", "Chapelle"): ("chapel", 5),
        "Culte chrétien": ("church", 5),
        "Camping": ("camping", 4),
        "Point de vue": ("viewpoint", 4),
        "Monument": ("monument", 7),
    }
)
THINGS = signs({"Croix": ("wayside", 8), "Calvaire": ("wayside", 8), "Antenne": ("mast", 9)})
WATERS = signs({k: ("spring", 3) for k in ("Source", "Source captée", "Résurgence")} | {"Cascade": ("waterfall", 2)})
HOLES = signs({"Grotte": ("cave", 2), "Gouffre": ("cave", 2)})
TRANSPORT = signs(
    {
        ("Parking", "Parking touristique"): ("parking", 6),
        "Gare téléphérique": ("liftstation", 4),
        "Gare voyageurs uniquement": ("station", 4),
        "Gare voyageurs et fret": ("station", 4),
        "Arrêt voyageurs": ("station", 4),
    }
)
HOMES = signs({"Ruines": ("ruin", 4), "Château": ("castle", 4)})


def settlement(ident: str, nature: str, importance: str | None, name: str | None):
    """A commune's main place by its people, the others by how much IGN says they matter (1 the most)."""
    if not name or nature in ("Ruines", "Château"):
        return None
    if ident in SEATS:
        people, far = SEATS[ident]
        if people >= 5000 or far:
            return (8 if far else 9), {"kind": "town", "name": name, "size": people}
        return (10 if people >= 2000 else 11), {"kind": "village", "name": name, "size": people}
    rank = int(importance or 6)
    if nature == "Quartier":
        rank += 1
    return (12 if rank <= 2 else 13 if rank <= 4 else 14), {"kind": "hamlet", "name": name}


def relief(nature: str, importance: str | None, name: str | None):
    if not name or nature in ("Grotte", "Gouffre"):
        return None
    rank = int(importance or 6)
    if nature in ("Sommet", "Pic", "Col"):
        kind = "pass" if nature == "Col" else "peak"
        return (11 if rank <= 3 else 12 if rank == 4 else 13), {"kind": kind, "name": name}
    return (13 if rank <= 4 else 14), {"kind": "area", "name": name}


NAMED = ["nature", "nature_detaillee", "toponyme"]
WAY = "troncon_de_route"
LAND = Layer("land", "departement", ["code_insee"], lambda code: (8, {"code": code}))
TOPO = [
    Layer("wood", "zone_de_vegetation", ["nature"], vegetation, min_area=12),
    Layer("ground", "zone_de_vegetation", ["nature"], field, min_area=12),
    Layer(
        "ice",
        "surface_hydrographique",
        ["nature", "cpx_toponyme_de_plan_d_eau"],
        lambda t, n: (8, named({"kind": "glacier"}, n)) if t == "Glacier, névé" else None,
        min_area=20,
    ),
    Layer("marsh", "surface_hydrographique", ["nature"], lambda t: (11, {}) if t == "Marais" else None, min_area=12),
    Layer("water", "surface_hydrographique", ["nature", "cpx_toponyme_de_plan_d_eau"], surface, min_area=12),
    Layer(
        "stream",
        "troncon_hydrographique",
        [
            "numero_d_ordre",
            "position_par_rapport_au_sol",
            "fictif",
            "nature",
            "persistance",
            "cpx_toponyme_de_cours_d_eau",
        ],
        stream,
    ),
    Layer("scarp", "ligne_orographique", ["nature"], lambda _: (14, {})),
    Layer("barrier", "construction_lineaire", ["nature", "nature_detaillee"], wall),
    Layer("path", WAY, ["nature", "etat_de_l_objet"], path),
    Layer("path", WAY, ["cpx_nature_itineraire_autre", "etat_de_l_objet"], trail),
    Layer(
        "road",
        WAY,
        ["nature", "importance", "position_par_rapport_au_sol", "etat_de_l_objet", "cpx_toponyme_route_nommee"],
        road,
    ),
    Layer(
        "rail",
        "troncon_de_voie_ferree",
        ["nature", "position_par_rapport_au_sol", "etat_de_l_objet"],
        lambda t, level, state: (9, {}) if state == BUILT and t != "Sans objet" and not tunnel(level) else None,
    ),
    Layer("lift", "transport_par_cable", ["nature", "etat_de_l_objet"], lift),
    Layer("power", "ligne_electrique", ["etat_de_l_objet"], lambda s: (12, {}) if s == BUILT else None),
    Layer("building", "batiment", ["nature"], lambda _: (14, {}), min_area=6),
    Layer("stop", "zone_d_activite_ou_d_interet", NAMED, PLACES, point=True),
    Layer("stop", "construction_ponctuelle", NAMED, THINGS),
    Layer("stop", "detail_hydrographique", NAMED, WATERS),
    Layer("stop", "detail_orographique", NAMED, HOLES),
    Layer("stop", "equipement_de_transport", NAMED, TRANSPORT, point=True),
    Layer("stop", "zone_d_habitation", NAMED, HOMES, point=True),
    Layer("place", "zone_d_habitation", ["cleabs", "nature", "importance", "toponyme"], settlement, point=True),
    Layer("place", "detail_orographique", ["nature", "importance", "toponyme"], relief),
    Layer("place", "lieu_dit_non_habite", ["toponyme"], lambda n: (14, {"kind": "area", "name": n}) if n else None),
]
BARE = Layer(
    "ground",
    "OCCUPATION_SOL",
    ["code_cs"],
    lambda code: (9, {"kind": "mineral"}) if code == "CS1.2.1" else None,
    min_area=12,
)
SPOTS = Layer("spot", "", [], lambda: None)
CREVASSES = Layer("crevasse", "", [], lambda: None)
OSM_GROUND = [
    Layer(
        "ground",
        "multipolygons",
        ["natural"],
        lambda k: (9, {"kind": "scree" if k == "scree" else "rock"}),
        min_area=12,
    )
]
OSM_CLIFFS = Layer("cliff", "lines", ["natural"], lambda _: (12, {}))
OSM_SUMMITS = Layer(
    "place",
    "points",
    ["natural", "name", "ele"],
    lambda k, name, ele: (13, {"kind": "pass" if k == "saddle" else "peak", "name": name or "", "ele": height(ele)}),
)
ABOUT = About(
    "ign-topo",
    "© IGN, © OpenStreetMap contributors",
    "ODbL-1.0",  # holds a part of OpenStreetMap's database; IGN's is etalab-2.0
    list(dict.fromkeys(x.name for x in (LAND, *TOPO, BARE, SPOTS, CREVASSES, OSM_CLIFFS))) + ["contour"],
)

asked = threading.Lock()


def page(url: str) -> str:
    """One of the download service's pages, not more than one a second."""
    with asked:
        time.sleep(1.1)
        r = requests.get(url, timeout=60)
    r.raise_for_status()
    return unescape(r.text)


def fetch(code: str) -> None:
    """A department's archives, the newest of each. Large ones come in pieces, which follow on from each other."""
    nature(extract(code))  # here, one at a time: departments built side by side share it
    for resource, kind in ARCHIVES.items():
        if archive(code, resource):
            continue
        found = set(
            re.findall(rf"{RESOURCES}{resource}/([\w-]+)", page(f"{RESOURCES}{resource}?zone=D{code}&limit=50"))
        )
        names = [n for n in found if kind in n and f"_D{code}_" in n]
        if not names:
            raise LookupError(f"IGN has no {resource} of {code}")
        name = max(names, key=lambda n: n[-10:])  # they end in their date
        links = sorted(
            set(re.findall(r'https://[^"<> ]+\.7z(?:\.\d+)?(?=["<])', page(f"{RESOURCES}{resource}/{name}")))
        )
        pieces = [download(link, CACHE / link.rsplit("/", 1)[1]) for link in links]
        if len(pieces) > 1:
            whole = CACHE / f"{name}.7z.whole"
            with whole.open("wb") as out:
                for piece in pieces:
                    with piece.open("rb") as f:
                        while block := f.read(1 << 24):
                            out.write(block)
            whole.rename(CACHE / f"{name}.7z")
            for piece in pieces:
                piece.unlink()


def archive(code: str, resource: str) -> Path | None:
    start = {"BDTOPO": "BDTOPO", "COURBES": "COURBE", "OCSGE": "OCS-GE"}[resource]
    return max(CACHE.glob(f"{start}_*{ARCHIVES[resource]}*_D{code}_*.7z"), key=lambda p: p.stem[-10:], default=None)


def plan_ign(kept: Path, areas: np.ndarray, zoom: int, layer: str, kinds: tuple[str, ...]) -> list[dict]:
    """What Plan IGN's vector tiles over these areas (Web Mercator) hold of some kinds of thing: [{text, wkt}], kept."""
    if kept.exists():
        return json.loads(kept.read_text())
    whole = shapely.union_all(areas)
    shapely.prepare(whole)
    box = Transformer.from_crs(3857, 4326, always_xy=True).transform_bounds(*whole.bounds)
    tiles = [t for t in mercantile.tiles(*box, zooms=[zoom]) if whole.intersects(shapely.box(*mercantile.xy_bounds(t)))]
    session = requests.Session()

    def found(t: mercantile.Tile) -> list[dict]:
        for attempt in range(5):
            try:
                r = session.get(TILES.format(t.z, t.x, t.y), timeout=30)
                if r.status_code in (204, 404):
                    return []
                r.raise_for_status()
                break
            except requests.RequestException:
                if attempt == 4:
                    raise
                time.sleep(2 * (attempt + 1))
        data = gzip.decompress(r.content) if r.content[:2] == b"\x1f\x8b" else r.content
        table = mapbox_vector_tile.decode(data).get(layer)
        if not table:
            return []
        b, size = mercantile.xy_bounds(t), table["extent"]
        unit = (b.right - b.left) / size
        out = []
        for f in table["features"]:
            if f["properties"].get("symbo") not in kinds:
                continue
            g = shapely.geometry.shape(f["geometry"])
            # What lies past the tile's edge is in the next one too.
            if g.geom_type == "Point":
                if not (0 <= g.x < size and 0 <= g.y < size):
                    continue
            else:
                g = shapely.clip_by_rect(g, 0, 0, size, size)
            if not g.is_empty:
                g = shapely.transform(g, lambda c: c * unit + [b.left, b.bottom])
                out.append({"text": str(f["properties"].get("texte", "")).strip(), "wkt": g.wkt})
        return out

    with ThreadPoolExecutor(8) as pool:
        all_found = [h for some in pool.map(found, tiles) for h in some]
    kept.write_text(json.dumps(all_found))
    return all_found


def spot_heights(code: str, area: shapely.Geometry) -> Features:
    """The heights Plan IGN writes on its map, in the area."""
    kinds = ("POINT_COTE", "POINT_COTE_TOPO")
    found = plan_ign(CACHE / f"heights-{code}.json", np.array([area]), SPOT_ZOOM, "oro_ponc", kinds)
    found = [h for h in found if re.fullmatch(r"-?\d+", h["text"])]
    points = shapely.from_wkt([h["wkt"] for h in found])
    inside = np.flatnonzero(shapely.contains(area, points))
    return Features(SPOTS, points[inside], [{"ele": int(found[i]["text"])} for i in inside], np.full(len(inside), 13))


def crevasses(code: str, ice: Features) -> Features | None:
    """The crevasses Plan IGN draws on the glaciers, one line each."""
    found = plan_ign(CACHE / f"crevasses-{code}.json", ice.geoms, CREVASSE_ZOOM, "ocs_lin", ("CREVASSE",))
    lines = shapely.from_wkt([h["wkt"] for h in found])
    return Features(CREVASSES, lines, [{} for _ in found], np.full(len(found), 14)) if found else None


def mountains(source: Path, area: shapely.Geometry, features: list[Features]) -> list[Features]:
    """Rock, scree, cliffs and the summits' heights from OpenStreetMap, which IGN's open data doesn't have. IGN's glaciers
    and woods go before OpenStreetMap's rock where the two overlap."""
    box = Transformer.from_crs(3857, 4326, always_xy=True).transform_bounds(*area.bounds)
    over = [g for f in features if f.layer.name in ("ice", "wood") for g in f.geoms]
    tree = shapely.STRtree(over)
    out = []
    for f in (read(source, x, 4326, box) for x in OSM_GROUND):
        if not f:
            continue
        geoms = shapely.intersection(shapely.make_valid(f.geoms), area)
        for i, g in enumerate(geoms):
            hits = tree.query(g, "intersects")
            if len(hits):
                geoms[i] = g.difference(shapely.union_all(shapely.make_valid(np.array(over)[hits])))
            geoms[i] = shapely.multipolygons([p for p in shapely.get_parts(geoms[i]) if p.geom_type == "Polygon"])
        keep = np.flatnonzero(shapely.area(geoms) > 0)
        out.append(Features(f.layer, geoms[keep], [f.props[i] for i in keep], f.zooms[keep]))
    if cliffs := read(source, OSM_CLIFFS, 4326, box):
        out.append(cut_to(cliffs, area))
    known = read(source, OSM_SUMMITS, 4326, box)
    if known:
        inside = np.flatnonzero(shapely.contains(area, known.geoms))
        known = Features(known.layer, known.geoms[inside], [known.props[i] for i in inside], known.zooms[inside])
        places = next(
            i for i, f in enumerate(features) if f.layer.table == "detail_orographique" and f.layer.name == "place"
        )
        spots = next(i for i, f in enumerate(features) if f.layer.name == "spot")
        middle = np.radians((box[1] + box[3]) / 2)
        features[places], features[spots] = summit_heights(features[places], known, features[spots], 1 / np.cos(middle))
    return [*features, *(f for f in out if f)]


def own(f: Features, area: shapely.Geometry, others: np.ndarray) -> Features | None:
    """What is this department's: IGN's files reach a little into the next one, which would draw it again. A shape
    belongs where its middle lies, whole; abroad, to the department that has it."""
    middle = shapely.point_on_surface(f.geoms)
    keep = np.flatnonzero(
        shapely.contains(area, middle) | ~np.any([shapely.contains(o, middle) for o in others], axis=0)
    )
    if not len(keep):
        return None
    return Features(f.layer, f.geoms[keep], [f.props[i] for i in keep], f.zooms[keep])


def cut_to(f: Features, area: shapely.Geometry) -> Features | None:
    """Lines cut at the department's border: the contour lines come in squares that reach far past it."""
    near = np.flatnonzero(shapely.intersects(area, f.geoms))
    geoms = f.geoms[near]
    across = ~shapely.contains(area, geoms)
    geoms[across] = shapely.intersection(geoms[across], area)
    lines = shapely.length(geoms) > 0
    near, geoms = near[lines], geoms[lines]
    return Features(f.layer, geoms, [f.props[i] for i in near], f.zooms[near]) if len(near) else None


def seats(topo: Path) -> dict[str, int]:
    """Fills SEATS; the towns that show when zoomed out, by name: the regions' capitals from zoom 5, the departments'
    from 6, other towns of 20 000 people from 7."""
    columns = ["lien_vers_chef_lieu", "population", "nom_officiel", "chef_lieu_de_region", "chef_lieu_de_departement"]
    meta, _, _, values = pyogrio.raw.read(topo, layer="commune", columns=columns, read_geometry=False)
    by_name = dict(zip(meta["fields"], values, strict=True))
    towns = {}
    for seat, people, name, region, department in zip(*(by_name[c].tolist() for c in columns), strict=True):
        people = int(people or 0)
        far = 5 if region else 6 if department else 7 if people >= 20000 else None
        if seat:
            SEATS[seat] = people, far
        if far:
            towns[name] = far
    return towns


# Geofabrik's extract that holds a department: the Alps' two regions, else all of France (5 GB).
EXTRACTS = {
    **dict.fromkeys(("001", "007", "026", "038", "042", "069", "073", "074"), "europe/france/rhone-alpes"),
    **dict.fromkeys(("004", "005", "006", "013", "083", "084"), "europe/france/provence-alpes-cote-d-azur"),
}


def extract(code: str) -> str:
    return EXTRACTS.get(code, "europe/france")


def build(code: str) -> str:
    """One department's tiles, in a process of its own: what it read is gone when it ends."""
    with tempfile.TemporaryDirectory(dir=CACHE, prefix=f"{code}-") as temp:
        folder = Path(temp)
        for resource in ARCHIVES:
            with py7zr.SevenZipFile(archive(code, resource)) as z:
                z.extractall(folder / resource)
        topo = next((folder / "BDTOPO").rglob("*.gpkg"))
        land = read(topo, LAND, LAMBERT)
        mine = np.array([f"0{p['code']}"[-3:] == code for p in land.props])  # "74" is 074; Corsica's are 02A, 02B
        area, others = shapely.union_all(land.geoms[mine]), land.geoms[~mine]
        for g in (area, *others):
            shapely.prepare(g)
        land = Features(LAND, np.array([area]), [{}], np.array([8]))
        towns = seats(topo)
        features = [own(f, area, others) if len(others) else f for x in TOPO if (f := read(topo, x, LAMBERT))]
        features.append(read(next((folder / "OCSGE").rglob("OCCUPATION_SOL.gpkg")), BARE, LAMBERT))
        for sheet in sorted((folder / "COURBES").rglob("*.shp")):
            if "ALTITUDE" in pyogrio.read_info(sheet)["fields"]:  # one is only the squares' outlines
                f = read(sheet, Layer("contour", sheet.stem, ["ALTITUDE"], contour), LAMBERT)
                features.append(cut_to(f, area) if f else None)
    features = [f for f in features if f]
    features.append(spot_heights(code, area))
    if ice := next((f for f in features if f.layer.name == "ice"), None):
        features.append(crevasses(code, ice))
    features = mountains(nature(extract(code)), area, [f for f in features if f])
    PARTS.mkdir(parents=True, exist_ok=True)
    (PARTS / f"{code}.towns.json").write_text(json.dumps(towns))
    return make_part([land, *(f for f in features if f)], PARTS / f"{code}.pmtiles", ABOUT)


def outline(files: list[Path], out: Path) -> None:
    """The departments' border as GeoJSON, from the land in their zoom 10 tiles (to about 40 m), for
    packages/core/scripts/outlines.ts: the map's own outline, as it holds only a part of the country."""
    land = []
    for file in files:
        with file.open("rb") as fh:
            for (z, x, y), data in all_tiles(MmapSource(fh)):
                layer = mapbox_vector_tile.decode(gzip.decompress(data)).get("land") if z == 10 else None
                if layer:
                    b = mercantile.xy_bounds(x, y, z)
                    unit = (b.right - b.left) / EXTENT
                    shapes = [shapely.geometry.shape(f["geometry"]) for f in layer["features"]]
                    shapes = shapely.transform(shapes, lambda c, b=b, u=unit: c * u + [b.left, b.bottom])
                    land += list(shapely.make_valid(shapes))
    # Grown and shrunk by 60 m: closes the slivers between departments. Specks and small holes are left out.
    whole = shapely.union_all(shapely.buffer(land, 60)).buffer(-60)
    pieces = [p for p in shapely.get_parts(whole) if p.area > 4e6]
    holes = [shapely.Polygon(r) for p in pieces for r in p.interiors if shapely.Polygon(r).area > 4e6]
    whole = shapely.union_all([shapely.Polygon(p.exterior) for p in pieces])
    # The app's outlines have no holes (a country's are its lakes). A piece of another department inside (the Enclave des
    # Papes, of 084 in 026) is opened to the outside by a cut 2 km wide where it is nearest.
    for hole in holes:
        cut = shapely.shortest_line(hole, whole.boundary)
        whole = whole.difference(hole.union(cut.buffer(1000)))
    whole = shapely.multipolygons([p for p in shapely.get_parts(whole) if p.area > 4e6])
    to_degrees = Transformer.from_crs(3857, 4326, always_xy=True)
    whole = shapely.transform(whole, lambda c: np.column_stack(to_degrees.transform(c[:, 0], c[:, 1])))
    feature = {"type": "Feature", "properties": {"ADM0_A3": "FR-ALPS"}, "geometry": shapely.geometry.mapping(whole)}
    out.write_text(json.dumps({"type": "FeatureCollection", "features": [feature]}))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("departments", nargs="+", metavar="CODE", help="three signs, as IGN has them: 074, 02A")
    ap.add_argument("--again", action="store_true", help="make the departments' parts anew")
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--border", type=Path, metavar="GEOJSON", help="only the departments' outline, from their parts")
    args = ap.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    build_all(
        [c for c in args.departments if args.again or not (PARTS / f"{c}.pmtiles").exists()],
        fetch,
        build,
        DOWNLOADS,
        BUILDS,
    )
    parts = [PARTS / f"{c}.pmtiles" for c in args.departments]
    towns: dict[str, int] = {}
    for c in args.departments:
        towns |= json.loads((PARTS / f"{c}.towns.json").read_text())
    if args.border:
        return outline(parts, args.border)
    join(parts, args.out, ABOUT, overview(parts, towns.get))


if __name__ == "__main__":
    main()
