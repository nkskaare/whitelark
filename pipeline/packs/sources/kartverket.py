"""Norway: Kartverket. Open data under CC BY 4.0: areas from N50 Kartdata (1:50,000), heights from its 1 m terrain model."""

from __future__ import annotations

import re
from functools import cache

import pyogrio
import requests
import shapely

from .base import Areas, Feature, Heights

UTM33 = 25833
N50 = "https://nedlasting.geonorge.no/geonorge/Basisdata/N50Kartdata/FGDB/"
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

    def areas(self, feature: Feature, region: str) -> Areas:
        return Areas(UTM33, ground(region.removeprefix("NO-"), KINDS[feature]))
