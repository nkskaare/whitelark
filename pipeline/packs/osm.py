"""What OpenStreetMap knows of the mountains (ODbL): rock, scree, cliffs, and summits and passes with their heights.
A country's own open data often has none of it. Taken from Geofabrik's daily extracts (download.geofabrik.de), once, and
kept as a small file: cache/osm/<extract>.gpkg."""

from __future__ import annotations

import re
import tempfile
import unicodedata
from pathlib import Path

import numpy as np
import pyogrio
import shapely
from pyproj import Transformer

from regions import cut_to, download, read
from vector_tiles import Features, Layer

CACHE = Path(__file__).parent / "cache" / "osm"
# GDAL's own settings leave the heights ("ele") out.
SETTINGS = """closed_ways_are_polygons=natural
attribute_name_laundering=no
[points]
osm_id=no
attributes=name,natural,ele
[lines]
osm_id=no
attributes=natural
[multipolygons]
osm_id=no
attributes=natural
"""
WANTED = {
    "points": ("peak", "saddle"),
    "lines": ("cliff",),
    "multipolygons": ("bare_rock", "rock", "scree", "cliff"),
}


def nature(extract: str) -> Path:
    """Geofabrik's extract (such as `europe/france/rhone-alpes`), with only the tables above left."""
    out = CACHE / f"{extract.split('/')[-1]}.gpkg"
    if out.exists():
        return out
    source = download(
        f"https://download.geofabrik.de/{extract}-latest.osm.pbf", CACHE / f"{extract.split('/')[-1]}.osm.pbf"
    )
    part = out.with_name("part-" + out.name)
    part.unlink(missing_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".ini") as settings:
        settings.write(SETTINGS)
        settings.flush()
        pyogrio.set_gdal_config_options({"OSM_CONFIG_FILE": settings.name})
        for i, (table, kinds) in enumerate(WANTED.items()):
            columns = ["name", "natural", "ele"] if table == "points" else ["natural"]
            where = f"natural IN ({', '.join(repr(k) for k in kinds)})"
            meta, _, wkb, values = pyogrio.raw.read(source, layer=table, columns=columns, where=where)
            pyogrio.raw.write(
                part,
                wkb,
                values,
                meta["fields"],
                layer=table,
                crs="EPSG:4326",
                geometry_type={"points": "Point", "lines": "LineString", "multipolygons": "MultiPolygon"}[table],
                append=i > 0,
            )
    part.rename(out)
    return out


GROUND = Layer(
    "ground",
    "multipolygons",
    ["natural"],
    lambda k: (9, {"kind": "scree" if k == "scree" else "rock"}),
    min_area=12,
)
CLIFFS = Layer("cliff", "lines", ["natural"], lambda _: (12, {}))


def without(geoms: np.ndarray, over: list[shapely.Geometry]) -> np.ndarray:
    """Areas, less what lies under others. What nothing is left of comes back empty."""
    tree, geoms = shapely.STRtree(over), geoms.copy()
    for i, g in enumerate(geoms):
        hits = tree.query(g, "intersects")
        if len(hits):
            g = g.difference(shapely.union_all(shapely.make_valid(np.array(over)[hits])))
        geoms[i] = shapely.multipolygons([p for p in shapely.get_parts(g) if p.geom_type == "Polygon"])
    return geoms


def rock_and_cliffs(source: Path, area: shapely.Geometry, over: list[shapely.Geometry]) -> list[Features]:
    """Rock, scree and cliffs in an area (Web Mercator). `over` is the country's own ground, ice and woods, which go
    before OpenStreetMap's rock where the two overlap."""
    box = Transformer.from_crs(3857, 4326, always_xy=True).transform_bounds(*area.bounds)
    out = []
    if f := read(source, GROUND, 4326, box):
        geoms = without(shapely.intersection(shapely.make_valid(f.geoms), area), over)
        keep = np.flatnonzero(shapely.area(geoms) > 0)
        out.append(Features(f.layer, geoms[keep], [f.props[i] for i in keep], f.zooms[keep]))
    if (cliffs := read(source, CLIFFS, 4326, box)) and (cliffs := cut_to(cliffs, area)):
        out.append(cliffs)
    return out


def height(text: str | None) -> int | None:
    m = re.fullmatch(r"\s*(\d+(?:[.,]\d+)?)\s*m?\s*", text or "")
    return round(float(m[1].replace(",", "."))) if m else None


SMALL = {"a", "au", "aux", "d", "de", "des", "du", "en", "l", "la", "le", "les"}


def words(name: str) -> frozenset[str]:
    """A name's words, without accents, articles and capitals: "l'Aiguille du Grépon" is "Aiguille de Grepon"."""
    plain = unicodedata.normalize("NFD", name.lower().replace("œ", "oe").replace("’", "'"))
    plain = "".join(c for c in plain if not unicodedata.combining(c))
    return frozenset(w for w in re.split(r"[^a-z0-9]+", plain) if w and w not in SMALL)


def summit_heights(places: Features, known: Features, spots: Features, metre: float) -> tuple[Features, Features]:
    """Summits and passes with their heights, and the spot heights that are left over.

    The country's names often stand beside the summit, not on it, so a name's height can't be told from the nearest
    spot height. OpenStreetMap has the name and the height at the summit itself: a place gets the height of the one there
    with the same name within 250 m. Where the country has a spot height at that summit (within 40 m, and no more than 3 m
    off), its number and place are taken. `metre` is a metre on the ground in Web Mercator."""
    at, peaks = shapely.STRtree(known.geoms), [i for i, p in enumerate(places.props) if p["kind"] in ("peak", "pass")]
    measured = shapely.STRtree(spots.geoms)
    named = [words(p.get("name", "")) for p in known.props]
    taken: set[int] = set()  # spot heights now written under a name
    used: set[int] = set()
    geoms, props = places.geoms.copy(), list(places.props)

    def surveyed(k: int) -> tuple[shapely.Geometry, int | None]:
        here, ele = known.geoms[k], known.props[k]["ele"]
        near = [
            (shapely.distance(spots.geoms[s], here) / metre, abs(spots.props[s]["ele"] - ele), int(s))
            for s in measured.query(here, "dwithin", distance=40 * metre)
        ]
        if not near:
            return here, ele
        if same := [n for n in near if n[1] <= 3]:
            s = min(same)[2]
            taken.add(s)
            return spots.geoms[s], spots.props[s]["ele"]
        away, off, s = min(near)
        if away <= 10 and off > 10:  # one of the two is wrong: the name goes without, the measured height stays
            return here, None
        if away <= 20 and off <= 10:  # the same top, not two heights beside each other
            taken.add(s)
        return here, ele

    for i in peaks:
        mine = words(props[i]["name"])
        same = [
            int(k) for k in at.query(places.geoms[i], "dwithin", distance=250 * metre) if named[k] and named[k] == mine
        ]
        if not same:
            continue
        k = min(same, key=lambda k: shapely.distance(known.geoms[k], places.geoms[i]))
        used.add(k)
        if known.props[k].get("ele"):
            geoms[i], ele = surveyed(k)
            if ele:
                props[i] = props[i] | {"ele": ele, "rank": ele}
    # Summits only OpenStreetMap has a name for: those not within 60 m of one the country names.
    mine = shapely.STRtree(geoms[peaks]) if peaks else None
    more = [
        k
        for k, p in enumerate(known.props)
        if k not in used
        and p.get("name")
        and p.get("ele")
        and not (mine and len(mine.query(known.geoms[k], "dwithin", distance=60 * metre)))
    ]
    extra = [surveyed(k) for k in more]
    new = [
        {"kind": known.props[k]["kind"], "name": known.props[k]["name"].split("/")[0].strip()}
        | ({"ele": e, "rank": e} if e else {})
        for k, (_, e) in zip(more, extra, strict=True)
    ]
    left = np.array([s for s in range(len(spots.props)) if s not in taken], dtype=int)
    return (
        Features(
            places.layer,
            np.concatenate([geoms, np.array([g for g, _ in extra], dtype=object)]),
            props + new,
            np.concatenate([places.zooms, np.full(len(new), 13)]),
        ),
        Features(spots.layer, spots.geoms[left], [spots.props[s] for s in left], spots.zooms[left]),
    )
