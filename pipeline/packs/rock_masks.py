"""Where drawn rock may lie (build_rock.py): steep ground alone also takes in grass, woods and ice (docs/PLAN-rock.md).

**To change it, edit MASKS and run build_rock.py again.** The strokes are drawn wherever it is steep and kept; the masks
are only used when they are cut into tiles, so nothing is drawn again (for a department, some minutes).

An ONLY mask says where rock may lie: with several, on any of them; with none, everywhere it is steep. A NEVER mask takes
away, also from those. The rules are the same in every country; the areas come from its own agency (sources/), and a mask
it has no data for is left out.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import shapely
from pyproj import Transformer

from sources import Feature, areas

ONLY, NEVER = "only", "never"


@dataclass(frozen=True)
class Mask:
    """`margin` widens the areas by so many metres."""

    rule: str
    feature: Feature
    margin: float = 0


MASKS = [
    # The agencies' edges are a few metres off (measured on IGN's), and thin bands of rock stick out past them.
    Mask(ONLY, Feature.BARE_GROUND, margin=10),
    Mask(NEVER, Feature.GLACIER),
    # For a country without bare ground: there, steep ground above the woods is mostly rock (decision H).
    Mask(NEVER, Feature.FOREST),
]


def where_rock_may_lie(region: str, crs: int, box: tuple[float, ...]) -> shapely.Geometry | None:
    """The masks as one shape in Web Mercator, or None for everywhere. `crs` is a grid in metres, for the margins; the box
    (in degrees) is what is being built."""
    west, south, east, north = box
    wide = (west - 0.05, south - 0.05, east + 0.05, north + 0.05)  # with room for the tiles at its edge
    near = shapely.box(*Transformer.from_crs(4326, crs, always_xy=True).transform_bounds(*wide))
    parts: dict[str, list[shapely.Geometry]] = {ONLY: [], NEVER: []}
    for m in MASKS:
        area = areas(m.feature, region, crs, wide)
        if area is None:
            print(f"mask: {m.rule} {m.feature}, left out: no source for {region}", flush=True)
            continue
        pieces = shapely.get_parts(shapely.get_parts(area))  # twice: a collection may hold shapes of several parts
        pieces = pieces[shapely.intersects(shapely.envelope(pieces), near)]
        print(f"mask: {m.rule} {m.feature}, {shapely.area(pieces).sum() / 1e6:.0f} km² in or near the area", flush=True)
        # Piece by piece, to the metre: an agency's outlines have millions of points, and as one shape this takes minutes.
        pieces = shapely.make_valid(shapely.simplify(pieces, 1, preserve_topology=False))
        parts[m.rule].append(shapely.union_all(shapely.buffer(pieces, m.margin, quad_segs=2)))
    if not parts[ONLY] and not parts[NEVER]:
        return None
    if parts[ONLY]:
        may = shapely.union_all(parts[ONLY])
    else:  # everywhere
        may = near
    if parts[NEVER]:
        may = shapely.difference(may, shapely.union_all(parts[NEVER]))
    to = Transformer.from_crs(crs, 3857, always_xy=True)
    return shapely.make_valid(shapely.transform(may, lambda c: np.column_stack(to.transform(*c.T))))
