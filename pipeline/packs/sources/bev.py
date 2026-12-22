"""Austria: BEV (Bundesamt für Eich- und Vermessungswesen). The data behind its maps, as zips of shapefiles for the whole
country, under CC BY 4.0 (the top of build_bev_topo.py says what each holds). Used by build_bev_topo.py; nobody can ask it for
areas yet. Its scanned maps are read by build_bev_map.py alone."""

from __future__ import annotations

import shutil
import zipfile
from pathlib import Path

from inputs import UA, download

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
BUILDINGS = "DLM_8000_BAUWERK_20260323.gpkg"  # 2.6 GB, read as it is
LAMBERT, GAUSS_KRUEGER = 3416, 31255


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


def fetch(*names: str) -> None:
    for name in names:
        if name == BUILDINGS:
            download(f"{BEV}/DLM/DLM_20260323/{BUILDINGS}", CACHE / BUILDINGS, UA)
        else:
            unpacked(name)


def source(table: str) -> Path:
    """The file a table is in. Tables are written as data set/table."""
    folder, name = table.split("/")
    return CACHE / folder if folder == BUILDINGS else CACHE / folder / f"{name}.shp"


def grid(table: str) -> int:
    """The landscape model is in Gauss-Krüger, the maps in Lambert."""
    return GAUSS_KRUEGER if table.startswith("DLM") else LAMBERT
