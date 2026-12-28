"""Italy: IGMI (Istituto Geografico Militare). Its national database, DBSN, as one zipped file geodatabase per province, under
the Open Database License (ODbL 1.0). What its codes mean: https://igmi.esercito.difesa.it/wp-content/uploads/dbsn_specs.pdf
Used by build_igmi_map.py and, through this package's __init__.py, by whoever asks for areas."""

from __future__ import annotations

import tempfile
import zipfile
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import numpy as np
import pyogrio
import shapely

from inputs import UA, download

from .base import Areas, Box, Feature

HERE = Path(__file__).parent.parent
CACHE = HERE / "cache" / "dbsn"
KEPT = HERE / "cache" / "areas"
ITALY = 6875  # RDN2008 / Italy zone: the same datum as WGS 84 to well under a metre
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
# Kinds of ground (table f_nter). Its code 03 (landslides and fans), 06 (moraine) and 08 (gullied clay) are shapes of the
# land: what grows on them isn't said.
ROCK, SCREE, NAKED = "01", "05", "14"
SNOW = "02"  # lasting snow, among the glaciers (ghi_nv)
# Each feature's table, and of which column which codes (none: all). Rock and scree in one: Aosta Valley has all its rock
# under scree (docs/PLAN-italy-map.md).
TABLES: dict[Feature, tuple[str, str, tuple[str, ...]]] = {
    Feature.OUTLINE: ("provin", "provin_nom", ()),
    Feature.BARE_GROUND: ("f_nter", "f_nter_ty", (ROCK, SCREE, NAKED)),
    Feature.GLACIER: ("ghi_nv", "ghi_nv_ty", ()),
}


def archive(code: str) -> Path:
    return CACHE / f"{code}.zip"


def fetch(code: str) -> None:
    download(SOURCE.format(code, DATES[code]), archive(code), UA)


def packed(code: str) -> str:
    """A province's geodatabase as GDAL reads it inside its zip: good for a table or two."""
    with zipfile.ZipFile(archive(code)) as z:
        gdb = next(n[: n.index(".gdb") + 4] for n in z.namelist() if ".gdb/" in n)
    return f"/vsizip/{archive(code)}/{gdb}"


@contextmanager
def unpacked(code: str) -> Iterator[Path]:
    """The geodatabase as files, 3 times the zip, gone afterwards."""
    with tempfile.TemporaryDirectory(dir=CACHE, prefix=f"{code}-") as folder:
        with zipfile.ZipFile(archive(code)) as z:
            z.extractall(folder)
        yield next(Path(folder).rglob("*.gdb"))


def keep(code: str, files: dict[Feature, Path]) -> None:
    """All of a province's areas, read in one go and kept. The zip (0.2 GB for Aosta Valley) is deleted then, unless it was
    there already."""
    if code not in DATES:
        raise LookupError(f"IGMI has no province {code}")
    had = archive(code).exists()
    fetch(code)
    source = packed(code)
    there = {name for name, _ in pyogrio.list_layers(source)}
    KEPT.mkdir(parents=True, exist_ok=True)
    for feature, file in files.items():
        table, column, codes = TABLES[feature]
        found = np.array([], dtype=object)
        if table in there:  # no glaciers in the lowlands
            # Not picked with `where`: without a column asked for, GDAL then finds nothing in a geodatabase.
            _, _, found, (kinds,) = pyogrio.raw.read(source, layer=table, columns=[column], force_2d=True)
            found = found[np.isin(kinds, codes)] if codes else found
        file.write_bytes(shapely.to_wkb(shapely.union_all(shapely.make_valid(shapely.from_wkb(found)))))
    if not had:
        archive(code).unlink()


class IgmiAreas:
    """By province, with IGMI's own two letters: IT-BZ, and IT-AO, which ISO 3166-2 dropped in 2019 for the region's IT-23."""

    features = frozenset(TABLES)

    def areas(self, feature: Feature, region: str, box: Box) -> Areas:
        files = {f: KEPT / f"{region}-{f.replace(' ', '-')}.wkb" for f in TABLES}
        if not files[feature].exists():
            keep(region.removeprefix("IT-"), files)
        return Areas(ITALY, shapely.from_wkb(files[feature].read_bytes()))
