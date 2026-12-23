"""Sweden: Lantmäteriet. Whole data sets of Sweden, ordered by hand with a free account (the top of build_lantmateriet_map.py
and of lantmateriet_overview.py say which) and put in cache/lantmateriet/ as they come: a zip holding a zip per theme, each
with one GeoPackage. Used by those two; nobody can ask it for areas yet."""

from __future__ import annotations

import shutil
import zipfile
from pathlib import Path

CACHE = Path(__file__).parent.parent / "cache" / "lantmateriet"
SWEREF = 3006  # SWEREF 99 TM: the same datum as WGS 84 to well under a metre
MAP = "gpkg"  # Topografi 10's folder; those of the coarser maps have their names in lantmateriet_overview.py
# The themes we read of Topografi 10; the others (military areas, protected nature, airfields) are not on our map.
THEMES = ["mark", "hydro", "hojd", "kommunikation", "byggnadsverk", "ledningar", "text"]


def source(folder: str, table: str) -> Path:
    """The file a table is in. Tables are written as theme/table."""
    return CACHE / folder / f"{table.split('/')[0]}_sverige.gpkg"


def unpack(folder: str) -> None:
    """A data set's themes as files in its folder, from the order's zip: Topografi 10's lies beside its folder, the others'
    in theirs."""
    out = CACHE / folder
    have = {p.stem for p in out.glob("*.gpkg")}
    wanted = [f"{t}_sverige" for t in THEMES] if folder == MAP else []  # of the others all there are
    if have and have.issuperset(wanted):
        return
    lies = CACHE if folder == MAP else out
    for order in lies.glob("*.zip"):
        with zipfile.ZipFile(order) as z:
            inside = [Path(n).stem for n in z.namelist() if n.endswith("_sverige.zip")]
            if not inside or not set(inside).issuperset(wanted):
                continue
            out.mkdir(exist_ok=True)
            for theme in wanted or inside:
                if theme not in have:
                    print(f"unpacking {theme}", flush=True)
                    with z.open(f"{theme}.zip") as packed, zipfile.ZipFile(packed) as inner:
                        part = out / f"{theme}.part"
                        with inner.open(f"{theme}.gpkg") as src, part.open("wb") as dst:
                            shutil.copyfileobj(src, dst, 1 << 24)
                        part.rename(out / f"{theme}.gpkg")
            return
    raise SystemExit(f"No order from Lantmäteriet in {lies}: the top of the script that reads it says how to get it.")
