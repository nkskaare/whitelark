"""Austria: BEV (Bundesamt für Eich- und Vermessungswesen). The data behind its maps, as zips of shapefiles for the whole
country, under CC BY 4.0 (the top of build_bev_topo.py says what each holds). Its scanned maps are read by build_bev_map.py alone.

Two rasters are far too large to download and are read over the network, box by box, at the coarseness asked for:
  ALS DTM     laser-scanned terrain, 1 m, in squares of 50 km
  Land Cover  what covers the ground, 20 cm, from aerial photos and laser scans of 2021 to 2024 (58 GB). It tells ground
              without plants from the rest: rock, scree, ploughed fields and asphalt in one."""

from __future__ import annotations

import math
import shutil
import zipfile
from functools import cache
from pathlib import Path

import numpy as np
import pyogrio
import rasterio
import shapely
from pyproj import Transformer
from rasterio.enums import Resampling
from rasterio.features import shapes
from rasterio.windows import from_bounds
from shapely.geometry import shape

from inputs import UA, download

from .base import Areas, Box, Feature, Heights

CACHE = Path(__file__).parent.parent / "cache" / "bev-topo"
BEV = "https://data.bev.gv.at/download"
# The folder each data set is unpacked to, and its zips.
ZIPS = {
    "KM500": [f"{BEV}/KM_V/KM500/20260723/KM500-V-SHAPE_20260723.zip"],
    "KM250": [f"{BEV}/KM_V/KM250/20260723/KM250-V-SHAPE_20260723.zip"],
    "DLM": [
        f"{BEV}/DLM/DLM_20260323/DLM_{theme}_20260323.zip"
        for theme in ("1000_VERKEHR", "2000_BAUTEN", "4000_GEWAESSER", "5000_BODENBEDECKUNG", "7000_NAMEN")
    ],
    "KM50": [f"{BEV}/KM_V/KM50/20210701/KM50-V_{x}_SHP_20210701.zip" for x in ("HOEHENSCHICHTLINIEN", "WALD")],
}
# The new 1:50 000, sheet by sheet as BEV finishes them (the south and the east first): the only one with its drawn rock and
# scree and its marked trails. A new sheet: add its number and date.
SHEETS = {
    "1320_1_CRS25833Res50000mN5150000E350000": 20260723,
    "1420_0_CRS25833Res50000mN5150000E400000": 20261014,
    "1420_2_CRS25833Res50000mN5100000E400000": 20260130,
    "1420_3_CRS25833Res50000mN5100000E450000": 20260826,
    "1520_0_CRS25833Res50000mN5150000E500000": 20260130,
    "1520_1_CRS25833Res50000mN5150000E550000": 20260723,
    "1550_2_CRS25833Res50000mN5400000E500000": 20260130,
    "1550_3_CRS25833Res50000mN5400000E550000": 20260130,
    "1640_0_CRS25833Res50000mN5350000E600000": 20260130,
    "1650_2_CRS25833Res50000mN5400000E600000": 20260130,
}
BUILDINGS = "DLM_8000_BAUWERK_20260323.gpkg"  # 2.6 GB, read as it is
LAMBERT, GAUSS_KRUEGER, UTM33 = 3416, 31255, 25833


def unpacked(name: str) -> None:
    """A data set's shapefiles, side by side in a folder (the zips' own folders have names in another encoding)."""
    folder = CACHE / name
    if folder.exists():
        return
    part = CACHE / f"{name}.part"
    part.mkdir(parents=True, exist_ok=True)
    for url in ZIPS[name]:
        with zipfile.ZipFile(download(url, CACHE / url.rsplit("/", 1)[1], UA)) as z:
            for member in z.infolist():
                file = Path(member.filename).name.removeprefix(f"{name}_")
                if file.rsplit(".", 1)[-1] in ("shp", "shx", "dbf", "prj", "cpg"):
                    with z.open(member) as src, (part / file).open("wb") as dst:
                        shutil.copyfileobj(src, dst, 1 << 24)
    part.rename(folder)


def sheets() -> list[str]:
    """The new 1:50 000's sheets, each a file of tables."""
    out = []
    for name, date in SHEETS.items():
        file = CACHE / f"KM50_V_{name}.gpkg"
        if not file.exists():
            zipped = download(f"{BEV}/KM_V/KM50/{date}/KM50_V_{name}_{date}.zip", file.with_suffix(".zip"), UA)
            part = file.with_suffix(".part")
            with zipfile.ZipFile(zipped) as z:
                inside = next(n for n in z.namelist() if n.endswith(".gpkg"))
                with z.open(inside) as src, part.open("wb") as dst:
                    shutil.copyfileobj(src, dst, 1 << 24)
            part.rename(file)
        out.append(file.name)
    return out


def fetch(*names: str) -> None:
    for name in names:
        if name == BUILDINGS:
            download(f"{BEV}/DLM/DLM_20260323/{BUILDINGS}", CACHE / BUILDINGS, UA)
        else:
            unpacked(name)


def source(table: str) -> Path:
    """The file a table is in. Tables are written as data set/table."""
    folder, name = table.split("/")
    return CACHE / folder if folder.endswith(".gpkg") else CACHE / folder / f"{name}.shp"


def grid(table: str) -> int:
    """The landscape model is in Gauss-Krüger, the maps in Lambert, the new 1:50 000 in UTM."""
    if table.startswith("KM50_V_"):
        return UTM33
    return GAUSS_KRUEGER if table.startswith("DLM") else LAMBERT


LAEA, COVER_GRID = 3035, 31287  # the terrain's grid, and Land Cover's
TERRAIN = f"/vsicurl/{BEV}/ALS/DTM/20250915/ALS_DTM_CRS3035RES50000mN{{y}}E{{x}}.tif"
TERRAIN_SQUARE = 50_000  # metres
COVER = f"/vsicurl/{BEV}/LC/20251015/AT_Gesamtmosaik_LC_2021-2024.tif"
COVER_SQUARE = 8000  # metres: read at once
COVER_CELL = 1.6  # metres: one of the file's own coarser copies
BARE = 2  # Land Cover's class "Bodenflächen"
# Each request is the bytes needed and no more, and no asking for the folder's list.
REMOTE = {
    "GDAL_DISABLE_READDIR_ON_OPEN": "EMPTY_DIR",
    "GTIFF_SRS_SOURCE": "EPSG",
    "GDAL_HTTP_MAX_RETRY": 6,
    "GDAL_HTTP_RETRY_DELAY": 2,
}


def terrain(box: Box, size: int) -> np.ndarray:
    """The heights in a box of the terrain's grid, north first, from the squares it lies in."""
    w, s, e, n = box
    cell = (e - w) / size
    out = np.full((size, size), -9999, "f4")
    for x in range(int(w // TERRAIN_SQUARE) * TERRAIN_SQUARE, math.ceil(e), TERRAIN_SQUARE):
        for y in range(int(s // TERRAIN_SQUARE) * TERRAIN_SQUARE, math.ceil(n), TERRAIN_SQUARE):
            part = (max(w, x), max(s, y), min(e, x + TERRAIN_SQUARE), min(n, y + TERRAIN_SQUARE))
            with rasterio.Env(**REMOTE):
                try:
                    file = rasterio.open(TERRAIN.format(x=x, y=y))
                except rasterio.errors.RasterioIOError as err:
                    if "404" in str(err) or "does not exist" in str(err):
                        continue  # a square wholly abroad
                    raise
                with file:
                    rows, cols = round((part[3] - part[1]) / cell), round((part[2] - part[0]) / cell)
                    z = file.read(
                        1,
                        window=from_bounds(*part, file.transform),
                        out_shape=(rows, cols),
                        boundless=True,
                        fill_value=-9999,
                        resampling=Resampling.nearest if cell <= 1 else Resampling.average,
                    )
            top, left = round((n - part[3]) / cell), round((part[0] - w) / cell)
            out[top : top + rows, left : left + cols] = z
    return out


HEIGHTS = Heights(LAEA, None, "Rock drawn from ALS DTM 1 m © BEV", "CC BY 4.0", terrain)


def bare_ground(box: Box, least: float = 200) -> np.ndarray:
    """The ground without plants in a box of Land Cover's grid, as polygons of at least so many m²: the raster's edges,
    a little smoothed."""
    with rasterio.Env(**REMOTE), rasterio.open(COVER, OVERVIEW_LEVEL=round(math.log2(COVER_CELL / 0.2)) - 1) as file:
        window = from_bounds(*box, file.transform).round_offsets().round_lengths()
        bare = (file.read(1, window=window, boundless=True, fill_value=0) == BARE).astype("u1")
        at = file.window_transform(window)
    found = [shape(g) for g, v in shapes(bare, bare == 1, transform=at) if v == 1]
    found = np.array([g for g in found if g.area >= least], object)
    if not len(found):
        return found
    # Bushes and shadows make thousands of holes: the small ones are filled.
    holes = [[r for r in g.interiors if shapely.Polygon(r).area >= least] for g in found]
    found = np.array([shapely.Polygon(g.exterior, h) for g, h in zip(found, holes, strict=True)], object)
    return shapely.make_valid(shapely.simplify(found, COVER_CELL, preserve_topology=False))


@cache
def glaciers() -> shapely.Geometry:
    ground = "DLM_5000_BODENBEDECKUNG_20260323"
    folder = CACHE / "ground"
    if not folder.exists():
        with zipfile.ZipFile(download(f"{BEV}/DLM/DLM_20260323/{ground}.zip", CACHE / f"{ground}.zip", UA)) as z:
            part = folder.with_suffix(".part")
            z.extractall(part)
            part.rename(folder)
    file = next(folder.rglob("*BOD_5300_WASSER_F.shp"))
    return shapely.geometrycollections(shapely.from_wkb(pyogrio.raw.read(file, where="F_NAME = 'Gletscher'")[2]))


class BevAreas:
    """Bare ground at the scale of a photo, and the landscape model's glaciers."""

    features = frozenset({Feature.BARE_GROUND, Feature.GLACIER})

    def areas(self, feature: Feature, region: str, box: Box) -> Areas:
        if feature == Feature.GLACIER:
            return Areas(GAUSS_KRUEGER, glaciers())
        near = Transformer.from_crs(4326, COVER_GRID, always_xy=True).transform_bounds(*box)
        # In squares: as one picture, a state would not fit in memory.
        squares = [
            (x, y, min(x + COVER_SQUARE, near[2]), min(y + COVER_SQUARE, near[3]))
            for x in np.arange(near[0], near[2], COVER_SQUARE)
            for y in np.arange(near[1], near[3], COVER_SQUARE)
        ]
        found = [bare_ground(q) for q in squares]
        return Areas(COVER_GRID, shapely.geometrycollections(np.concatenate(found)))
