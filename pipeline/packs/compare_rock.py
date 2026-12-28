"""Our drawn rock (build_rock.py) beside swisstopo's, in numbers and in pictures: docs/PLAN-rock.md, "Compared with swisstopo".

swisstopo gives its national map's rock away stroke by stroke, and the 0.5 m heights under it. So a change to our drawing can
be tried on ground where we know how a mapmaker drew it. Six patches of 4 x 4 km, each of a different rock; 0.3 GB of heights
the first time, then about a minute.

Usage:
  uv run compare_rock.py                       # all patches at zoom 14: the numbers
  uv run compare_rock.py salbit --picture      # one, and its picture: swisstopo, ours, and ours over theirs, with contour lines
"""

from __future__ import annotations

import argparse
import multiprocessing
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from itertools import pairwise

import mapbox_vector_tile
import mercantile
import numpy as np
import shapely
from PIL import Image
from pyproj import Transformer
from rasterio.features import rasterize
from rasterio.transform import from_origin
from scipy import ndimage as ndi
from shapely.geometry import shape
from skimage import morphology

import build_rock as rock
from sources import heights
from sources.swisstopo import LV95, tile

PATCHES = {  # south-west corners in the Swiss grid
    "salbit": (2680000, 1168000),  # granite
    "saentis": (2742000, 1232000),  # limestone
    "eiger": (2640000, 1156000),
    "zermatt": (2614000, 1090000),  # gneiss
    "churfirsten": (2738000, 1222000),
    "engadin": (2816000, 1174000),
}
SIZE = 4000  # metres, and pixels
ZOOM = 14
KEPT = rock.CACHE / f"heights-{LV95}"
PICTURES = rock.CACHE / "compare"
STRIP = 7  # metres to each side of a contour line that are left out of the numbers
SLOPES = [30, 38, 42, 47, 52, 58, 65, 90]
LIGHT = [-1, -0.6, -0.2, 0.2, 0.6, 1.01]  # from the shade to the sun


def sheets(at: tuple[int, int]) -> list[tuple[int, int]]:
    return [(at[0] + i, at[1] + j) for i in range(0, SIZE, rock.SHEET) for j in range(0, SIZE, rock.SHEET)]


def theirs(at: tuple[int, int]) -> np.ndarray:
    """swisstopo's strokes, as ink at 1 m."""
    x, y = at
    degrees = Transformer.from_crs(LV95, 4326, always_xy=True).transform_bounds(x, y, x + SIZE, y + SIZE)
    back = Transformer.from_crs(3857, LV95, always_xy=True)
    found = []
    for t in mercantile.tiles(*degrees, 14):
        layer = mapbox_vector_tile.decode(tile("relief", t) or b"").get("hachure")
        if not layer:
            continue
        q = mercantile.xy_bounds(t)
        k = (q.right - q.left) / layer["extent"]
        shapes = np.array([shape(f["geometry"]) for f in layer["features"]], object)
        found.append(
            shapely.transform(
                shapes,
                lambda c, q=q, k=k: np.column_stack(back.transform(c[:, 0] * k + q.left, c[:, 1] * k + q.bottom)),
            )
        )
    return rasterize(np.concatenate(found), (SIZE, SIZE), transform=from_origin(x, y + SIZE, 1, 1), dtype="u1") > 0


def ours(at: tuple[int, int]) -> np.ndarray:
    """Ours, as ink at 1 m."""
    cell = rock.CELL[ZOOM]
    found = [rock.inked(rock.strokes(KEPT, q, ZOOM)[0], q, cell) for q in sheets(at)]
    grid = from_origin(at[0], at[1] + SIZE, 1, 1)
    return rasterize(np.concatenate(found), (SIZE, SIZE), transform=grid, dtype="u1") > 0


def contour_lines(z: np.ndarray) -> np.ndarray:
    """The 100 m contour lines, 1 m thin. swisstopo's rock holds them as ink: four of five of its lines over 100 m long."""
    step = np.floor(ndi.gaussian_filter(z, 2) / rock.CONTOUR)
    return ndi.maximum_filter(step, 2) != ndi.minimum_filter(step, 2)


def long_lines(line: np.ndarray, where: np.ndarray) -> float:
    """The share of the line that belongs to runs of 50 m and more."""
    runs, n = ndi.label(line & where, np.ones((3, 3), int))
    size = np.bincount(runs.ravel(), minlength=n + 1)[1:]
    return float(size[size >= 50].sum() / max(1, size.sum()))


def crossings(line: np.ndarray, where: np.ndarray) -> float:
    """Places where four strokes or more meet, to a km of line: a tangle, not a drawing."""
    around = np.ones((3, 3), int)
    knots = line & (ndi.convolve(line.astype(int), around, mode="constant") > 3)
    knot, n = ndi.label(ndi.binary_dilation(knots, around), around)
    arm, _ = ndi.label(line & (knot == 0), around)
    beside = ndi.maximum_filter(knot, 3)
    touch = (arm > 0) & (beside > 0)
    arms = np.unique(np.stack([beside[touch], arm[touch]]), axis=1)[0]
    return float((np.bincount(arms, minlength=n + 1) > 3).sum() / max(1e-6, (line & where).sum() / 1000))


def measured(ink: np.ndarray, z: np.ndarray) -> dict[str, list[float]]:
    dr, dc, slope = rock.downhill(ndi.gaussian_filter(z, 2))
    # Where the rock is: the ink with the gaps between strokes closed (on every second metre, for speed).
    small = ndi.binary_closing(ndi.maximum_filter(ink, 2)[::2, ::2], morphology.disk(4))
    face = np.kron(ndi.binary_opening(small, morphology.disk(2)), np.ones((2, 2), bool))
    face &= ndi.distance_transform_edt(~contour_lines(z)) > STRIP  # not swisstopo's contour lines: they aren't rock
    line = morphology.skeletonize(ink)
    # Which way the strokes run, from how the ink changes: 0 along the slope, 90 straight down.
    gy, gx = np.gradient(ndi.gaussian_filter(ink.astype("f4"), 1.5))
    yy, xx, xy = (ndi.gaussian_filter(q, 2) for q in (gy * gy, gx * gx, gy * gx))
    turn = 0.5 * np.arctan2(2 * xy, yy - xx)
    downhill = np.abs(np.cos(turn) * dr + np.sin(turn) * dc) < np.cos(np.pi / 4)
    lit = np.cos(np.arctan2(dc, -dr) - rock.LIGHT)

    def by(value: np.ndarray, where: np.ndarray, of: np.ndarray, steps: list[float]) -> list[float]:
        return [float(value[where & (of >= a) & (of < b)].mean()) for a, b in pairwise(steps)]

    everywhere, steep = np.ones(ink.shape, bool), face & (slope > 42)
    along = line & ~downhill
    return {
        "rock, by slope": by(face, everywhere, slope, SLOPES),
        "ink on rock, by slope": by(ink, face, slope, SLOPES),
        "strokes downhill, by slope": by(downhill, face & line, slope, SLOPES),
        "ink on rock, by light": by(ink, steep, lit, LIGHT),
        "along the slope, in runs of 50 m": [long_lines(along, face)],
        "crossings to a km of line": [crossings(line, face)],
        "metres between lines, by light": [1 / max(v, 1e-6) for v in by(line, steep, lit, LIGHT)],
    }


def compare(picture: bool, name: str) -> tuple[dict, dict]:
    at = PATCHES[name]
    z = np.block([[np.load(KEPT / f"{at[0] + i}_{at[1] + j}.npy") for i in (0, 2000)] for j in (2000, 0)])
    drawings = theirs(at), ours(at)
    if picture:
        gy, gx = np.gradient(z)
        relief = 185 + 70 * np.clip((0.8 + 0.56 * (gx + gy) * 0.7) / np.sqrt(1 + gx**2 + gy**2), 0, 1)
        brown = ndi.binary_dilation(contour_lines(z))[..., None]
        PICTURES.mkdir(parents=True, exist_ok=True)
        a, b = drawings
        over = np.dstack(
            [np.where(b, 225, np.where(a, 40, relief)), np.where(a | b, 90, relief), np.where(a, 230, relief)]
        )
        apart = [np.dstack([np.where(d, 45, relief)] * 3) for d in drawings]
        Image.fromarray(np.hstack([np.where(brown, [176, 92, 30], q) for q in (*apart, over)]).astype("u1")).save(
            PICTURES / f"{name}.png"
        )
    a, b = (measured(d, z) for d in drawings)
    return a, b


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("patches", nargs="*", choices=[*PATCHES, []], help="none: all")
    p.add_argument("--picture", action="store_true")
    args = p.parse_args()
    names = args.patches or list(PATCHES)
    KEPT.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(8) as web:
        list(web.map(partial(rock.fetch, heights("CH"), KEPT), [s for n in names for s in sheets(PATCHES[n])]))
    with multiprocessing.get_context("spawn").Pool(3) as pool:
        found = pool.map(partial(compare, args.picture), names, chunksize=1)
    print(f"slopes from {SLOPES} degrees; light from shade to sun; the mean of {', '.join(names)}")
    for key in found[0][0]:
        for who, i in (("swisstopo", 0), ("ours", 1)):
            values = np.nanmean([f[i][key] for f in found], 0)
            print(f"{key if i == 0 else '':34}{who:11}" + " ".join(f"{v:5.2f}" for v in values))


if __name__ == "__main__":
    main()
