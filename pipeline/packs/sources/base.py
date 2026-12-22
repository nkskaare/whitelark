"""What a builder can ask of a mapping agency's data, in our words. Each agency answers in a file of its own beside this one,
the only place that knows its services, files and codes; __init__.py finds the right one for a region."""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum
from typing import Protocol

import shapely


class Feature(StrEnum):
    """Kinds of area. No agency maps them all, so a source says which it has."""

    OUTLINE = "outline"  # the region itself
    BARE_GROUND = "bare ground"  # rock and loose stones without plants, in one: few agencies tell them apart everywhere
    GLACIER = "glacier"  # ice and lasting snow; rock that stands out of it is a hole
    FOREST = "forest"


@dataclass(frozen=True)
class Areas:
    """As the agency drew them, not widened or simplified. They may reach past the region's border, and
    neighbours may be left unjoined: joining a county's forest takes minutes."""

    crs: int  # EPSG, positions as (east, north) or (longitude, latitude): the source's own, so nothing is lost
    shape: shapely.Geometry


class AreaSource(Protocol):
    features: frozenset[Feature]

    def areas(self, feature: Feature, region: str) -> Areas:
        """All of a feature in a region, by its ISO 3166-2 code (FR-74, IT-BZ)."""
        ...


@dataclass(frozen=True)
class Heights:
    """A height service that gives any box as raw 32-bit floats, north first."""

    crs: int
    url: str  # with {0} to {3} for west, south, east and north, and {size} for the cells along a side
    credit: str
    licence: str
