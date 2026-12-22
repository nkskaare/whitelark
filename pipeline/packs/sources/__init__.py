"""The mapping agencies' data, by region (base.py says what can be asked). The builders ask here and name no agency.

A new country: a file beside this one that answers in base.py's terms, and its lines in AREAS and HEIGHTS."""

from __future__ import annotations

import numpy as np
import shapely
from pyproj import Transformer

from . import igmi, ign, kartverket
from .base import Areas, AreaSource, Feature, Heights

__all__ = ["Areas", "Feature", "Heights", "areas", "heights"]

# By the country a region's code starts with.
AREAS: dict[str, AreaSource] = {
    "FR": ign.IgnAreas(),
    "IT": igmi.IgmiAreas(),
    "NO": kartverket.KartverketAreas(),
}
HEIGHTS: dict[str, Heights] = {"FR": ign.HEIGHTS, "NO": kartverket.HEIGHTS}


def areas(feature: Feature, region: str, crs: int) -> shapely.Geometry | None:
    """A feature's areas in a region, in the grid asked for. None: no source has it there, which isn't the same as an
    empty shape (there is none of it)."""
    source = AREAS.get(region.split("-")[0])
    if source is None or feature not in source.features:
        return None
    found = source.areas(feature, region)
    if found.crs == crs:
        return found.shape
    to = Transformer.from_crs(found.crs, crs, always_xy=True)
    return shapely.transform(found.shape, lambda c: np.column_stack(to.transform(*c.T)))


def heights(region: str) -> Heights:
    return HEIGHTS[region.split("-")[0]]
