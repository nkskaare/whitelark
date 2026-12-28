"""France: IGN. Open data under the Licence Ouverte 2.0, per department, from its download service (whole databases, as 7z)
and its live one (single tables). Used by build_ign_map.py and, through this package's __init__.py, build_rock.py."""

from __future__ import annotations

import json
import re
import tempfile
import threading
import time
from collections.abc import Iterable
from functools import cache
from html import unescape
from pathlib import Path

import py7zr
import pyogrio
import requests
import shapely

from inputs import download

from .base import Areas, Box, Feature, Heights

HERE = Path(__file__).parent.parent
CACHE = HERE / "cache" / "ign"
KEPT = HERE / "cache" / "areas"
LAMBERT = 2154  # Lambert-93, on RGF93: the same datum as WGS 84 to well under a metre
RESOURCES = "https://data.geopf.fr/telechargement/resource/"
# The archives of a department: IGN's name for the resource, and what its files are called.
# (Two underscores: OCS GE also has files of only what changed, "_DIFF-2019-2022_GPKG_".)
ARCHIVES = {"BDTOPO": "_TOUSTHEMES_GPKG_", "COURBES": "__SHP_", "OCSGE": "__GPKG_"}
BARE_GROUND = "CS1.2.1"  # OCS GE's class of cover: rock and scree in one
GLACIER = "Glacier, névé"  # BD TOPO's kind of water surface

HEIGHTS = Heights(
    LAMBERT,
    "https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&CRS=EPSG:2154"
    "&LAYERS=IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93&FORMAT=image/x-bil;bits=32"
    "&BBOX={0},{1},{2},{3}&WIDTH={size}&HEIGHT={size}",
    "Rock drawn from LiDAR HD © IGN",
    "Licence Ouverte 2.0",
)

asked = threading.Lock()


def page(url: str) -> str:
    """One of the download service's pages, not more than one a second."""
    with asked:
        time.sleep(1.1)
        r = requests.get(url, timeout=60)
    r.raise_for_status()
    return unescape(r.text)


def fetch(code: str, resources: Iterable[str] = ARCHIVES) -> None:
    """A department's archives, the newest of each. Large ones come in pieces, which follow on from each other."""
    for resource in resources:
        kind = ARCHIVES[resource]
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


def live(table: str, where: str, crs: int) -> shapely.Geometry:
    """What a table of IGN's live service holds, as one shape."""
    ask = {
        "SERVICE": "WFS",
        "VERSION": "2.0.0",
        "REQUEST": "GetFeature",
        "OUTPUTFORMAT": "application/json",
        "SRSNAME": f"EPSG:{crs}",
        "COUNT": "5000",
        "TYPENAMES": table,
        "CQL_FILTER": where,
    }
    r = requests.get("https://data.geopf.fr/wfs/ows", params=ask, timeout=60)
    r.raise_for_status()
    found = r.json()
    if found["numberMatched"] > len(found["features"]):
        raise RuntimeError(f"{table}: {found['numberMatched']} shapes, only {len(found['features'])} came")
    if not found["features"]:
        return shapely.Polygon()
    shapes = shapely.from_geojson([json.dumps(f["geometry"]) for f in found["features"]])
    return shapely.union_all(shapely.make_valid(shapely.force_2d(shapes)))


@cache
def outline(department: str) -> shapely.Geometry:
    """In degrees."""
    found = live("ADMINEXPRESS-COG-CARTO.LATEST:departement", f"code_insee='{department}'", 4326)
    if found.is_empty:
        raise LookupError(f"IGN has no department {department}")
    return found


def glaciers(department: str) -> shapely.Geometry:
    """Those in the box round the department: BD TOPO doesn't say which one a glacier is in."""
    west, south, east, north = outline(department).bounds
    box = f"BBOX(geometrie,{west},{south},{east},{north},'EPSG:4326')"
    return live("BDTOPO_V3:surface_hydrographique", f"nature = '{GLACIER}' AND {box}", LAMBERT)


def bare_ground(department: str) -> shapely.Geometry:
    """Not in the live service. The archive (0.2 GB for Haute-Savoie) is deleted once its areas are kept, unless it was
    there already."""
    kept = KEPT / f"FR-{department}-bare-ground.wkb"
    if not kept.exists():
        code = department.zfill(3)
        CACHE.mkdir(parents=True, exist_ok=True)
        had = archive(code, "OCSGE")
        fetch(code, ["OCSGE"])
        packed = archive(code, "OCSGE")
        with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
            with py7zr.SevenZipFile(packed) as z:
                z.extract(tmp, [n for n in z.getnames() if n.endswith("OCCUPATION_SOL.gpkg")])
            where = f"code_cs = '{BARE_GROUND}'"
            _, _, found, _ = pyogrio.raw.read(next(Path(tmp).rglob("*.gpkg")), columns=[], where=where)
        kept.parent.mkdir(parents=True, exist_ok=True)
        kept.write_bytes(shapely.to_wkb(shapely.union_all(shapely.make_valid(shapely.from_wkb(found)))))
        if not had:
            packed.unlink()
    return shapely.from_wkb(kept.read_bytes())


class IgnAreas:
    features = frozenset({Feature.OUTLINE, Feature.BARE_GROUND, Feature.GLACIER})

    def areas(self, feature: Feature, region: str, box: Box) -> Areas:
        department = region.removeprefix("FR-")
        match feature:
            case Feature.OUTLINE:
                return Areas(4326, outline(department))
            case Feature.BARE_GROUND:
                return Areas(LAMBERT, bare_ground(department))
            case Feature.GLACIER:
                return Areas(LAMBERT, glaciers(department))
