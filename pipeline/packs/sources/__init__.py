"""The mapping agencies' data, by region (base.py says what can be asked). The builders ask here and name no agency.

A new country: a file beside this one that answers in base.py's terms, and its lines in AREAS and HEIGHTS."""

from __future__ import annotations

import numpy as np
import shapely
from pyproj import Transformer

from . import bev, igmi, ign, kartverket, swisstopo
from .base import Areas, AreaSource, Box, Feature, Heights

__all__ = ["Areas", "Box", "Feature", "Heights", "areas", "heights"]

# By the country a region's code starts with.
AREAS: dict[str, AreaSource] = {
    "AT": bev.BevAreas(),
    "FR": ign.IgnAreas(),
    "IT": igmi.IgmiAreas(),
    "NO": kartverket.KartverketAreas(),
}
HEIGHTS: dict[str, Heights] = {
    "AT": bev.HEIGHTS,
    "CH": swisstopo.HEIGHTS,
    "FR": ign.HEIGHTS,
    "NO": kartverket.HEIGHTS,
}


WORLD: Box = (-180, -85, 180, 85)


def areas(feature: Feature, region: str, crs: int, box: Box = WORLD) -> shapely.Geometry | None:
    """A feature's areas in a region, in the grid asked for; what is outside the box (in degrees) may be missing. None: no source has it there, which isn't the same as an
    empty shape (there is none of it)."""
    source = AREAS.get(region.split("-")[0])
    if source is None or feature not in source.features:
        return None
    found = source.areas(feature, region, box)
    if found.crs == crs:
        return found.shape
    to = Transformer.from_crs(found.crs, crs, always_xy=True)
    return shapely.transform(found.shape, lambda c: np.column_stack(to.transform(*c.T)))


def heights(region: str) -> Heights:
    return HEIGHTS[region.split("-")[0]]
