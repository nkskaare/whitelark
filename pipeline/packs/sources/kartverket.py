"""Norway: Kartverket. Open data under CC BY 4.0. Areas come from N50 Kartdata (1:50,000) by county, heights from its 1 m
terrain model. The map builders (build_kartverket_map.py, kartverket_overview.py) take whole data sets of all of Norway, and
the terrain model's own files, in squares."""

from __future__ import annotations

import re
import zipfile
from functools import cache
from pathlib import Path

import pyogrio
import requests
import shapely

from inputs import download

from .base import Areas, Box, Feature, Heights

CACHE = Path(__file__).parent.parent / "cache" / "kartverket"
UTM33 = 25833
SITE = "https://nedlasting.geonorge.no"
N50 = f"{SITE}/geonorge/Basisdata/N50Kartdata/FGDB/"
TERRAIN = f"{SITE}/hoydedata/DTM1/"
SQUARE = 15000  # metres: one of the terrain model's files, which reach 5 m past it on each side
GROUND = "N50_Arealdekke_omrade"
KINDS = {Feature.GLACIER: "SnøIsbre", Feature.FOREST: "Skog"}  # N50 has no bare ground (docs/PLAN-norway-map.md)

HEIGHTS = Heights(
    UTM33,
    "https://hoydedata.no/arcgis/rest/services/NHM_DTM_25833/ImageServer/exportImage?f=image&format=bsq"
    "&pixelType=F32&noData=-9999&interpolation=RSP_BilinearInterpolation&bboxSR=25833&imageSR=25833"
    "&bbox={0},{1},{2},{3}&size={size},{size}",
    "Rock drawn from NHM DTM 1 m © Kartverket",
    "CC BY 4.0",
)


def national(folder: str, start: str, out: Path) -> Path:
    """A data set for all of Norway: its geodatabase, unpacked."""
    if not any(out.glob("*.gdb")):
        file = f"{start}_0000_Norge_{UTM33}_{Path(folder).name}_FGDB.zip"
        got = download(f"{SITE}/geonorge/{folder}/FGDB/{file}", out.with_suffix(".zip"))
        part = out.with_suffix(".part")
        with zipfile.ZipFile(got) as z:
            z.extractall(part)
        part.rename(out)
        got.unlink()
    return next(out.glob("*.gdb"))


def n50() -> Path:
    return national("Basisdata/N50Kartdata", "Basisdata", CACHE / "national" / "N50Kartdata")


def routes() -> Path:
    return national("Friluftsliv/TurOgFriluftsruter", "Friluftsliv", CACHE / "national" / "TurOgFriluftsruter")


def coarser(name: str) -> Path:
    """The data of a smaller scale: N250, N500 or N1000."""
    return national(f"Basisdata/{name}Kartdata", "Basisdata", CACHE / "overview" / name)


def terrain_file(square: tuple[int, int]) -> str:
    return f"{TERRAIN}33-{square[0]}-{square[1]}.tif"


def all_squares() -> list[tuple[int, int]]:
    """Every square with heights in it: a file of 4 MB is an empty one, out at sea."""
    page = requests.get(TERRAIN, timeout=60).text
    files = re.findall(r'href="33-(\d+)-(\d+)\.tif".*?(\d+)\s*$', page, re.MULTILINE)
    return [(int(x), int(y)) for x, y, size in files if int(size) > 4_000_000]


def corner(square: tuple[int, int]) -> tuple[int, int]:
    """A square's south-west corner in UTM 33: the file 33-116-128 starts at 140430, 6846000."""
    return 140430 + (square[0] - 116) * SQUARE, 6846000 + (square[1] - 128) * SQUARE


def under(box: tuple[float, ...]) -> list[tuple[int, int]]:
    """The squares a box (UTM 33) touches."""
    (x0, y0), (x1, y1) = (((x - 140430) // SQUARE + 116, (y - 6846000) // SQUARE + 128) for x, y in (box[:2], box[2:]))
    return [(x, y) for x in range(int(x0), int(x1) + 1) for y in range(int(y0), int(y1) + 1)]


@cache
def ground(county: str, kind: str) -> shapely.Geometry:
    """One kind of N50's ground in a county, read out of its archive on the server: only that table is sent, not all of it
    (0.4 to 0.5 GB for Innlandet and Vestland)."""
    r = requests.get(N50, timeout=60)
    r.raise_for_status()
    found = re.search(rf"Basisdata_{county}_[\w-]+_{UTM33}_N50Kartdata_FGDB(?=\.zip)", r.text)
    if not found:
        raise LookupError(f"Kartverket has no N50 of county {county}")
    _, _, shapes, _ = pyogrio.raw.read(
        f"/vsizip//vsicurl/{N50}{found[0]}.zip/{found[0]}.gdb",
        layer=GROUND,
        columns=["objtype"],  # without it the filter below finds nothing, and says nothing
        where=f"objtype = '{kind}'",
        force_2d=True,
    )
    return shapely.geometrycollections(shapely.make_valid(shapely.from_wkb(shapes)))


class KartverketAreas:
    features = frozenset(KINDS)

    def areas(self, feature: Feature, region: str, box: Box) -> Areas:
        return Areas(UTM33, ground(region.removeprefix("NO-"), KINDS[feature]))
