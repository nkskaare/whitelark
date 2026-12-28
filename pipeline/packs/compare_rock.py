"""Our drawn rock (build_rock.py) beside swisstopo's, in numbers and in pictures: docs/PLAN-rock.md, "Compared with swisstopo".

swisstopo gives its national map's rock away stroke by stroke, and the 0.5 m heights under it. So a change to our drawing can
be tried on ground where we know how a mapmaker drew it. Six patches of 4 x 4 km, each of a different rock; 0.3 GB of heights
the first time, then about a minute.

Usage:
  uv run compare_rock.py                       # all patches at zoom 14: the numbers
  uv run compare_rock.py salbit --picture      # one, and its picture: swisstopo left, ours right (cache/rock/compare/)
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
from PIL import Image, ImageDraw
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
# The app's stroke widths in screen pixels, by thickness (apps/app/src/map/vector/rock.ts).
WIDTHS = [0.4, 0.6, 0.85, 1.15, 1.45, 1.8, 2.3, 2.9]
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
    """Our strokes as the app draws them where the zoom begins, as ink at 1 m."""
    picture = Image.new("L", (SIZE, SIZE), 0)
    pen = ImageDraw.Draw(picture)
    metres = 156543 * np.cos(np.radians(46.6)) / 2 ** (ZOOM + 1)  # a screen pixel
    cell = rock.CELL[ZOOM]
    for x, y in sheets(at):
        for w, line in rock.strokes(KEPT, (x, y), ZOOM)[0]:
            across = (line[:, 1] - rock.MARGIN) * cell + x - at[0]
            down = (line[:, 0] - rock.MARGIN) * cell + SIZE - rock.SHEET - (y - at[1])
            width = max(1, round(WIDTHS[w - 1] * metres))
            pen.line(list(zip(across.tolist(), down.tolist(), strict=True)), fill=255, width=width)
    return np.array(picture) > 127


def measured(ink: np.ndarray, z: np.ndarray) -> dict[str, list[float]]:
    dr, dc, slope = rock.downhill(ndi.gaussian_filter(z, 2))
    # Where the rock is: the ink with the gaps between strokes closed (on every second metre, for speed).
    small = ndi.binary_closing(ndi.maximum_filter(ink, 2)[::2, ::2], morphology.disk(4))
    face = np.kron(ndi.binary_opening(small, morphology.disk(2)), np.ones((2, 2), bool))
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
    return {
        "rock, by slope": by(face, everywhere, slope, SLOPES),
        "ink on rock, by slope": by(ink, face, slope, SLOPES),
        "strokes downhill, by slope": by(downhill, face & line, slope, SLOPES),
        "ink on rock, by light": by(ink, steep, lit, LIGHT),
        "metres between lines, by light": [1 / max(v, 1e-6) for v in by(line, steep, lit, LIGHT)],
    }


def compare(picture: bool, name: str) -> tuple[dict, dict]:
    at = PATCHES[name]
    z = np.block([[np.load(KEPT / f"{at[0] + i}_{at[1] + j}.npy") for i in (0, 2000)] for j in (2000, 0)])
    drawings = theirs(at), ours(at)
    if picture:
        gy, gx = np.gradient(z)
        relief = 185 + 70 * np.clip((0.8 + 0.56 * (gx + gy) * 0.7) / np.sqrt(1 + gx**2 + gy**2), 0, 1)
        PICTURES.mkdir(parents=True, exist_ok=True)
        side_by_side = np.hstack([np.where(d, 45, relief) for d in drawings]).astype("u1")
        Image.fromarray(side_by_side).save(PICTURES / f"{name}.png")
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
            print(f"{key if i == 0 else '':32}{who:11}" + " ".join(f"{v:5.2f}" for v in values))


if __name__ == "__main__":
    main()
