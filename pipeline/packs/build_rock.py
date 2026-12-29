"""Drawn rock from LiDAR terrain, as a vector layer of its own (`rock-<area>`), to lie over a topo map: docs/PLAN-rock.md.

A trial. It is our reading of the measured terrain, not a mapping agency's drawing: a stroke says "steep here, lying
this way", not "a mapmaker saw rock here".

How: the method of Roman Geisthövel's thesis, "Automatic Swiss style rock depiction" (ETH Zürich 2017,
https://doi.org/10.3929/ethz-b-000201368), our own code from its text (numbers in brackets are its sections), and for the
strokes swisstopo's own rules, as written down by Jenny, Gilgen, Geisthövel, Marston and Hurni, "Design Principles for
Swiss-style Rock Drawing" (The Cartographic Journal 51, 2014). compare_rock.py sets the result beside swisstopo's. Each
zoom is a drawing of its own, so further out is simpler.

1. Generalise (5.1): heights smoothed along the fall line, which straightens faces and sharpens ridges and gullies.
2. Tones (5.2): the edges between light and shade, in one hillshade from the north-west and one from the side, each with a
   light and a dark side; the faces between are filled in smoothly from them.
3. Skeleton: the clearest edges, gullies thick and ridges thin, and the line where the ground breaks off into a face.
4. Elements: the rock as a patchwork of small faces, each with one direction and one tone.
5. Strokes: along the slope on most rock. Steep faces get short lines along the slope, a row apart, with strokes that
   hang from them and end short of the next. The 100 m contour lines are ink too, with a little white around them.
   Thicker and closer in the shade. No stroke may start or go where another has ink.

The thesis is given a rock mask. Ours is steep ground, and of that what the masks in rock_masks.py leave: the
mapping agency's bare ground, less its glaciers (sources/). They are used last, when the tiles are cut: change them there and run
this again, and nothing is drawn anew.

Usage:
  uv run build_rock.py aravis                  # a try: 10 x 8 km, 0.5 GB of heights
  uv run build_rock.py haute-savoie --tidy     # a department: 15 GB of heights, some hours

Heights go to cache/rock/heights-<crs>/ and are kept, or with --tidy deleted once drawn. The strokes go to
cache/rock/ink/<area>/, a file per sheet, so a run that stopped goes on where it was (--again draws them anew); the tiles to
cache/rock-<area>.pmtiles.
"""

from __future__ import annotations

import argparse
import math
import os
import time
from collections import deque
from collections.abc import Callable
from concurrent.futures import Future, ProcessPoolExecutor, ThreadPoolExecutor
from copy import copy
from functools import cache, partial
from pathlib import Path

import mapbox_vector_tile
import mercantile
import numpy as np
import requests
import shapely
import zopfli.gzip
from pmtiles.tile import tileid_to_zxy, zxy_to_tileid
from pyproj import Transformer
from scipy import ndimage as ndi
from scipy.fft import dctn, idctn
from scipy.spatial import Delaunay
from skimage import morphology
from skimage.feature import canny
from skimage.measure import find_contours
from skimage.segmentation import slic

from rock_masks import where_rock_may_lie
from sources import Feature, Heights, areas, heights
from vector_tiles import MERC, About, write

HERE = Path(__file__).parent
CACHE = HERE / "cache" / "rock"
SHEET = 2000  # metres (and pixels) along a side: one request, one part of the work
# A zoom's drawing, by metres a cell. Strokes lie GAP cells apart: at zoom 14 that is swisstopo's 1:25 000 (7 strokes to 2 mm,
# 7 m), at 13 its 1:50 000. Closer in the map shows zoom 14's drawing larger, as swisstopo's own does.
CELL = {13: 4, 14: 2}
LOW, HIGH = min(CELL), max(CELL)
GAP_LIGHT, GAP_DARK = 4.3, 3.5  # cells from stroke to stroke, in the light and in the shade
ROW = 13.0  # cells between the lines that bound rows of strokes down a steep face
LEDGE = 10, 28  # cells: how long such a line is, from and to. Longer ones would read as contour lines
CONTOUR = 100  # metres between the contour lines drawn on rock: every map's thick ones
PLAIN = 0.08  # of the rows: without hanging strokes, filled along the slope like flatter rock
SKELETON, CLEAR = 14, 0.45  # cells and 0 to 1: how long and how clear a gully or a ridge must be to be drawn
LEAN, FAT = 1.5, 2.3  # cells: a stroke's thickness in the light and in the shade
ELEMENT = 420  # cells: about how large the small faces are that rock is drawn as (40 m across at zoom 14)
MARGIN = 64  # cells around a sheet, so what is drawn at its edge knows what lies past it
REACH = 12  # cells each way along the fall line: how strongly the terrain is generalised
FACE, FACE_CORE = 38, 46  # degrees: a face is ground over FACE that holds some over FACE_CORE
FACE_AREA = 100  # cells: smaller ones are left out
WALL = 47  # degrees: about from here on strokes run down the slope, not along it
STEP = 14  # cells: what "around it" is, for ground that is steeper than that
PIECE = 8, 30  # cells: how long a stroke across the slope is, from and to
LIGHT = math.radians(315)  # where the light comes from, 45° up
CONTRAST = 0.12  # the least step in tone over a skeleton line
# The region (ISO 3166-2), for its heights, outline and masks, and a box in it (west, south, east, north) for a try.
AREAS: dict[str, tuple[str, tuple[float, ...] | None]] = {
    "aravis": ("FR-74", (6.505, 45.905, 6.605, 45.995)),
    "haute-savoie": ("FR-74", None),
    "kalkkoegel": ("AT-7", (11.21, 47.1, 11.34, 47.17)),
    "reisskofel": ("AT-2", (13.09, 46.655, 13.22, 46.715)),
    "galdhopiggen": ("NO-34", (8.2, 61.6, 8.4, 61.675)),
    "hurrungane": ("NO-46", (7.78, 61.425, 7.96, 61.495)),
}
# What keeps the tiles small (docs/PLAN-rock.md): well under half the size, for next to nothing to see.
SMOOTH = 0.25  # cells: bends smaller than this are left out
GRID = 2048  # tile units: a quarter of a pixel
BEND, SPECK = 0.8, 2.5  # tile units: smaller bends, and ink smaller than SPECK squared, are left out of the tiles
EDGE = 16  # tile units kept past a tile's edge, so strokes join
# Which sheets of a department are worth their heights: those with some steep ground in a coarse look first.
LOOK, LOOK_STEEP, LOOK_LEAST = 25, 36, 8  # metres a cell, degrees, cells


def ask(url: str) -> bytes:
    for attempt in range(8):
        try:
            r = requests.get(url, timeout=60)
            r.raise_for_status()
            return r.content
        except requests.RequestException:
            if attempt == 7:
                raise
            time.sleep(2 * 2**attempt)
    raise AssertionError


def keep(out: Path, values: np.ndarray) -> None:
    part = out.with_suffix(".part.npy")
    np.save(part, values.astype("f4"))
    part.rename(out)


def look_up(source: Heights, box: tuple[int, int, int, int], size: int) -> np.ndarray:
    """The heights in a box, north first; no data where there is none."""
    if source.read:
        z = source.read(box, size)
    else:
        data = ask(source.url.format(*box, size=size))
        if len(data) < size * size * 4:
            raise RuntimeError(f"no heights for {box}: {data[:200]!r}")
        z = np.frombuffer(data, "<f4", size * size).reshape(size, size)
    return np.where(z < -500, np.nan, z)


def fetch(source: Heights, folder: Path, at: tuple[int, int]) -> None:
    """A sheet's heights, by its south-west corner; kept."""
    x, y = at
    out = folder / f"{x}_{y}.npy"
    if not out.exists():
        keep(out, look_up(source, (x, y, x + SHEET, y + SHEET), SHEET))


def with_margin(folder: Path, at: tuple[int, int], cell: int) -> np.ndarray:
    """A sheet at so many metres a cell, with a strip of its neighbours around it; no data where there is none."""
    n, m = SHEET // cell, MARGIN
    out = np.full((n + 2 * m, n + 2 * m), np.nan, "f4")
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):  # j northwards, rows southwards
            f = folder / f"{at[0] + i * SHEET}_{at[1] + j * SHEET}.npy"
            if not f.exists():
                continue
            # The strip or the whole of it, where it goes and where it comes from.
            to_c, from_c = {-1: (0, n - m), 0: (m, 0), 1: (m + n, 0)}[i], n if i == 0 else m
            to_r, from_r = {1: (0, n - m), 0: (m, 0), -1: (m + n, 0)}[j], n if j == 0 else m
            z = np.load(f, mmap_mode="r")[
                to_r[1] * cell : (to_r[1] + from_r) * cell, to_c[1] * cell : (to_c[1] + from_c) * cell
            ]
            z = z.reshape(from_r, cell, from_c, cell).mean((1, 3))
            out[to_r[0] : to_r[0] + from_r, to_c[0] : to_c[0] + from_c] = z
    return out


def downhill(z: np.ndarray, cell: float = 1) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """The way down as (row, column) of length 1, and the slope in degrees."""
    gr, gc = np.gradient(z, cell)
    size = np.hypot(gr, gc)
    safe = np.maximum(size, 1e-6)
    return -gr / safe, -gc / safe, np.degrees(np.arctan(size))


def along_fall_line(z: np.ndarray) -> np.ndarray:
    """Generalised (5.1): each height the mean of those along its fall line, up and down (line integral convolution)."""
    dr, dc, _ = downhill(ndi.gaussian_filter(z, 1.0))
    total, count = z.copy(), 1
    rows, cols = np.indices(z.shape, dtype="f4")
    for way in (1, -1):
        r, c = rows.copy(), cols.copy()
        for _ in range(REACH):
            at = (r + 0.5).astype("i4").clip(0, z.shape[0] - 1), (c + 0.5).astype("i4").clip(0, z.shape[1] - 1)
            r += way * dr[at]
            c += way * dc[at]
            total += ndi.map_coordinates(z, (r, c), order=1, mode="nearest")
            count += 1
    return total / count


def faces(slope: np.ndarray) -> np.ndarray:
    """Where the rock faces are, by steepness alone: small gaps closed and small specks gone."""
    steep = ndi.binary_closing(np.pad(slope > FACE, 4), morphology.disk(3))[4:-4, 4:-4]
    labels, n = ndi.label(steep)
    if not n:
        return steep
    enough = ndi.sum_labels(slope > FACE_CORE, labels, np.arange(n + 1)) > FACE_AREA / 5
    keep = enough & (np.bincount(labels.ravel(), minlength=n + 1) > FACE_AREA)
    keep[0] = False
    out = ndi.gaussian_filter(keep[labels].astype("f4"), 1.5) > 0.45
    holes, n = ndi.label(~out)
    return out | (np.bincount(holes.ravel(), minlength=n + 1) < FACE_AREA)[holes]


def blend(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Two pictures as one with the stronger contrasts of both (Poisson editing, 5.2): solved with cosines."""
    f = np.zeros_like(a)
    for axis in (0, 1):
        da, db = np.diff(a, axis=axis), np.diff(b, axis=axis)
        d = np.where(np.abs(da) >= np.abs(db), da, db)
        lo, hi = [slice(None)] * 2, [slice(None)] * 2
        lo[axis], hi[axis] = slice(0, -1), slice(1, None)
        f[tuple(lo)] += d
        f[tuple(hi)] -= d
    n, m = a.shape
    k = (2 * np.cos(np.pi * np.arange(n) / n) - 2)[:, None] + (2 * np.cos(np.pi * np.arange(m) / m) - 2)[None]
    k[0, 0] = 1
    q = dctn(f, norm="ortho") / k
    q[0, 0] = 0
    y = idctn(q, norm="ortho")
    return np.clip(y + a.mean(), 0, 1).astype("f4")


def near(q: tuple[int, int], pixels: set) -> list[tuple[int, int]]:
    """Which of the pixels touch this one."""
    return [p for a in (-1, 0, 1) for b in (-1, 0, 1) if (p := (q[0] + a, q[1] + b)) in pixels]


def traced(thin: np.ndarray, least: int) -> list[np.ndarray]:
    """Thin lines in a picture as paths of (row, column), cut at the forks, at least so many cells long."""
    thin = morphology.skeletonize(thin)  # or a slanting line's corners look like forks
    around = ndi.convolve(thin.astype("u1"), np.ones((3, 3), "u1"), mode="constant")
    labels, _ = ndi.label(thin & (around <= 3), np.ones((3, 3)))
    out = []
    for i, box in enumerate(ndi.find_objects(labels), 1):
        p = np.argwhere(labels[box] == i)
        if len(p) < least:
            continue
        left = {tuple(q) for q in p.tolist()}
        start = min(left, key=lambda q: len(near(q, left)))
        path = [start]
        left.discard(start)
        while step := near(path[-1], left):
            nxt = min(step, key=lambda q: abs(q[0] - path[-1][0]) + abs(q[1] - path[-1][1]))
            path.append(nxt)
            left.discard(nxt)
        if len(path) >= least:
            out.append(np.array(path) + [box[0].start, box[1].start])
    return out


def skeleton(pictures: list[np.ndarray], where: np.ndarray) -> list[np.ndarray]:
    """The lines where light turns to shade, from both pictures; of two that lie together, the straighter (5.2.1)."""
    paths = []
    for picture in pictures:
        for p in traced(canny(picture, sigma=1.0, low_threshold=0.04, high_threshold=0.1, mask=where), 6):
            k = min(5, (len(p) - 1) // 2)
            soft = ndi.uniform_filter1d(p.astype("f4"), 3, axis=0, mode="nearest")
            pace = np.hypot(*np.diff(soft, axis=0).T).mean()  # a slanting step is longer
            straight = np.hypot(*(soft[2 * k :] - soft[: -2 * k]).T).mean() / (2 * k * pace)
            paths.append((straight * min(len(p), 40), p))
    taken = np.zeros(where.shape, bool)
    out = []
    for _, p in sorted(paths, key=lambda q: -q[0]):
        free = ~taken[p[:, 0], p[:, 1]]
        for run in ndi.find_objects(ndi.label(free)[0]):
            q = p[run[0]]
            if len(q) < 6:
                continue
            out.append(q)
            for a in (-1, 0, 1):
                for b in (-1, 0, 1):
                    taken[(q[:, 0] + a).clip(0, taken.shape[0] - 1), (q[:, 1] + b).clip(0, taken.shape[1] - 1)] = True
    return out


def sides(paths: list[np.ndarray], shape: tuple[int, int]) -> list[tuple[np.ndarray, np.ndarray]]:
    """The cells along each line's left and right."""
    out = []
    for p in paths:
        way = np.gradient(ndi.uniform_filter1d(p.astype("f4"), 5, axis=0, mode="nearest"), axis=0)
        way /= np.maximum(np.hypot(*way.T), 1e-6)[:, None]
        across = np.column_stack([-way[:, 1], way[:, 0]])
        out.append(tuple((p + k * 1.6 * across).round().astype(int).clip(0, np.array(shape) - 1) for k in (1, -1)))
    return out


def smooth_faces(picture: np.ndarray, line: np.ndarray, rounds: int = 24) -> np.ndarray:
    """Even tones within a face: spread to the neighbours, but never over a skeleton line."""
    # The thesis turns its fall-line smoothing round a circle for this ("rotational LIC"), and calls it akin to diffusion.
    free = (~line).astype("f4")
    out = picture * free
    weight = ndi.uniform_filter(free, 3)
    for _ in range(rounds):
        out = ndi.uniform_filter(out, 3) / np.maximum(weight, 1e-3) * free
    return np.where(line, picture, out)


def fill_between(known: np.ndarray, value: np.ndarray) -> np.ndarray:
    """The smoothest picture with these values at the known cells (Laplace's equation): coarse first, then finer."""
    if min(known.shape) > 24:
        n, m = ((s + 1) // 2 * 2 for s in known.shape)
        pad = ((0, n - known.shape[0]), (0, m - known.shape[1]))
        k = np.pad(known, pad).reshape(n // 2, 2, m // 2, 2)
        v = np.pad(np.where(known, value, 0), pad).reshape(n // 2, 2, m // 2, 2)
        count = k.sum((1, 3))
        half = fill_between(count > 0, v.sum((1, 3)) / np.maximum(count, 1))
        out = np.repeat(np.repeat(half, 2, 0), 2, 1)[: known.shape[0], : known.shape[1]]
    else:
        out = np.full(known.shape, value[known].mean() if known.any() else 0.5, "f4")
    out = np.where(known, value, out)
    kernel = np.array([[0, 1, 0], [1, 0, 1], [0, 1, 0]], "f4") / 4
    for _ in range(30):
        out = np.where(known, value, ndi.convolve(out, kernel, mode="nearest"))
    return out.astype("f4")


def toned(z: np.ndarray, where: np.ndarray, cell: float) -> tuple[np.ndarray, list[np.ndarray], list, list[float]]:
    """The shaded relief (5.2): tones (0 dark, 1 light), its skeleton lines, their sides, and each one's step in tone."""
    dr, dc, slope = downhill(z, cell)
    s = np.radians(slope)
    # How far the ground faces the light, as a hillshade and from the side only (−1 to 1, blind to steepness).
    toward = np.sin(s) * (-dr * math.cos(LIGHT) + dc * math.sin(LIGHT))
    aside = np.sin(s) * (-dr * math.cos(LIGHT + math.pi / 2) + dc * math.sin(LIGHT + math.pi / 2))
    lit = np.clip((np.cos(s) + toward) / math.sqrt(2), 0, 1)
    main = blend(lit, (toward + 1) / 2)
    paths = skeleton([main, (aside + 1) / 2], where)
    line = np.zeros(where.shape, bool)
    for p in paths:
        line[p[:, 0], p[:, 1]] = True
    plus, minus = blend(lit, (aside + 1) / 2), blend(lit, (1 - aside) / 2)
    main, plus, minus = (smooth_faces(q, line) for q in (main, plus, minus))
    both = sides(paths, where.shape)
    if not paths:
        return main, paths, both, []

    def step(picture: np.ndarray, i: int) -> float:
        left, right = both[i]
        return float(np.median(picture[left[:, 0], left[:, 1]]) - np.median(picture[right[:, 0], right[:, 1]]))

    n = len(paths)
    steps = np.array([[step(q, i) for q in (main, plus, minus)] for i in range(n)])
    # The picture a line would rather take its tones from: like the hillshade where that has contrast, else the stronger.
    sure = np.abs(steps[:, 0]) >= CONTRAST
    fits = np.where(np.sign(steps[:, 1:]) == np.sign(steps[:, :1]), np.abs(steps[:, 1:]), -1)
    rather = np.where(sure, fits.argmax(1), np.abs(steps[:, 1:]).argmax(1))
    # Neighbours: lines joined in a triangulation of points along them; the closer, the stronger the bond.
    spots = np.concatenate([p[::4] for p in paths]).astype("f8")
    owner = np.concatenate([np.full(len(p[::4]), i) for i, p in enumerate(paths)])
    bonds: list[dict[int, float]] = [{} for _ in paths]
    if len(spots) > 4:
        t = Delaunay(spots, qhull_options="QJ").simplices
        arcs = np.unique(np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [0, 2]]]), axis=1), axis=0)
        arcs = arcs[owner[arcs[:, 0]] != owner[arcs[:, 1]]]
        strength = 1 / np.maximum(np.hypot(*(spots[arcs[:, 0]] - spots[arcs[:, 1]]).T), 1)
        for a, b, w in zip(owner[arcs[:, 0]].tolist(), owner[arcs[:, 1]].tolist(), strength.tolist(), strict=True):
            bonds[a][b] = bonds[a].get(b, 0) + w
            bonds[b][a] = bonds[b].get(a, 0) + w
    weight = np.array([sum(b.values()) for b in bonds])
    order = np.argsort(-weight).tolist()
    given = np.full(n, -1)
    for i in order:  # the lines that matter most
        if sure[i] and all(weight[j] <= weight[i] for j in bonds[i]):
            given[i] = rather[i]
    for strict in (True, False):  # then as their neighbours have it
        for i in order:
            if given[i] >= 0:
                continue
            votes = [0.0, 0.0]
            for j, w in bonds[i].items():
                if given[j] >= 0:
                    votes[given[j]] += w * (weight[i] + weight[j])
            if min(votes) == 0 and max(votes) > 0:
                given[i] = int(np.argmax(votes))
            elif not strict:
                given[i] = int(np.argmax(votes)) if max(votes) > 0 else rather[i]
    first = given.copy()  # a line at odds with a weightier neighbour is left out of the first picture
    for i in order:
        if any(given[j] != given[i] and weight[j] > weight[i] for j in bonds[i]):
            first[i] = -1
    known, value = np.zeros(where.shape, bool), np.zeros(where.shape, "f4")

    def paint(i: int, picture: np.ndarray, mix: np.ndarray | None = None) -> None:
        for q in both[i]:
            v = picture[q[:, 0], q[:, 1]]
            known[q[:, 0], q[:, 1]] = True
            value[q[:, 0], q[:, 1]] = v if mix is None else (v + mix[q[:, 0], q[:, 1]]) / 2

    # Away from the rock the hillshade itself.
    edge = ~ndi.binary_dilation(where, iterations=3)
    known |= edge
    value[edge] = main[edge]
    for i in order[::-1]:
        if first[i] >= 0:
            paint(i, (plus, minus)[first[i]])
    rough = fill_between(known, value)
    for i in order:
        if first[i] < 0:
            left, right = both[i]
            at = np.concatenate([left, right])
            pictures = [main, plus, minus]
            enough = [k for k in range(3) if abs(steps[i, k]) >= CONTRAST] or [int(np.abs(steps[i]).argmax())]
            best = min(enough, key=lambda k: np.abs(pictures[k][at[:, 0], at[:, 1]] - rough[at[:, 0], at[:, 1]]).sum())
            paint(i, pictures[best], rough)
    tone = fill_between(known, value)
    return tone, paths, both, [step(tone, i) for i in range(n)]


def angular(line: np.ndarray, rng: np.random.Generator, shake: float = 0.25) -> np.ndarray:
    """A few straight stretches in place of a smooth curve, as craggy rock is drawn."""
    at = [0]
    while at[-1] < len(line) - 1:
        at.append(at[-1] + int(rng.integers(3, 8)))
    at[-1] = len(line) - 1
    if len(at) > 2 and at[-1] - at[-2] < 2:
        del at[-2]
    out = line[at].astype("f8")
    out[1:-1] += rng.normal(0, shake, out[1:-1].shape)
    return out


def shaped(line: np.ndarray, width: np.ndarray) -> np.ndarray:
    """A stroke as the outline of its ink: a pen's line of changing thickness (in cells)."""
    way = np.gradient(line, axis=0)
    across = np.column_stack([-way[:, 1], way[:, 0]]) / np.maximum(np.hypot(*way.T), 1e-6)[:, None]
    half = across * (width / 2)[:, None]
    return np.concatenate([line + half, (line - half)[::-1]])


def broken(line: np.ndarray, rng: np.random.Generator, size: tuple[int, int] = PIECE) -> list[np.ndarray]:
    """A long line as the short ones a hand draws, a little apart and not quite in line."""
    out, a = [], 0
    while len(line) - a >= 4:
        b = a + int(rng.integers(*size))
        if len(line) - b < 5:
            b = len(line)
        out.append(line[a:b] + rng.normal(0, 0.15, 2))
        a = b + 2
    return out


@cache
def disc(radius: float) -> np.ndarray:
    k = math.ceil(radius)
    a, b = np.mgrid[-k : k + 1, -k : k + 1]
    return np.hypot(a, b) <= radius


class Page:
    """Where there is ink already. Every stroke claims its room, so none ever crosses or touches another: `begin` is where
    no new one may start, `grow` where one that is being drawn must stop."""

    def __init__(self, room: np.ndarray):
        self.begin, self.grow = ~room, ~room

    def __copy__(self) -> Page:
        other = Page(~self.begin)
        other.grow = self.grow.copy()
        return other

    def claim(self, line: np.ndarray, begin: np.ndarray, grow: np.ndarray) -> None:
        """Room around a line: so many cells to where the next may start, and to where one must stop."""
        for page, radii in ((self.begin, begin), (self.grow, grow)):
            for (r, c), radius in zip(line.astype(int).tolist(), (np.round(radii * 4) / 4).tolist(), strict=True):
                d = disc(radius)
                k = d.shape[0] // 2
                if k <= r < page.shape[0] - k and k <= c < page.shape[1] - k:
                    page[r - k : r + k + 1, c - k : c + k + 1] |= d


def evenly(area: np.ndarray, way: tuple[np.ndarray, np.ndarray], gap: np.ndarray, page: Page, least: int, most: int):
    """Evenly spaced lines that follow a direction, each begun beside its neighbour (Jobard and Lefer; 5.3.1)."""
    dr, dc = way
    n, m = area.shape
    open_ = area & ~page.begin
    far = ndi.distance_transform_edt(open_)
    seeds = np.argwhere(open_)
    seeds = seeds[np.argsort(-far[seeds[:, 0], seeds[:, 1]], kind="stable")]
    out: list[np.ndarray] = []

    def grown(r: float, c: float) -> np.ndarray | None:
        ends = []
        for sign in (1, -1):
            a, b, path = r, c, []
            va, vb = sign * dr[int(r), int(c)], sign * dc[int(r), int(c)]
            for _ in range(most // 2):
                i, j = int(a), int(b)
                wa, wb = dr[i, j], dc[i, j]
                turn = va * wa + vb * wb
                if abs(turn) < 0.7:  # a sharp bend: over a ridge or into a gully
                    break
                va, vb = (wa, wb) if turn > 0 else (-wa, -wb)
                a, b = a + va, b + vb
                i, j = int(a), int(b)
                if not (0 <= i < n and 0 <= j < m) or not area[i, j] or page.grow[i, j]:
                    break
                path.append((a, b))
            ends.append(path)
        line = [*ends[1][::-1], (r, c), *ends[0]]
        return np.array(line, "f4") if len(line) >= least else None

    for sr, sc in seeds.tolist():
        queue = deque([(sr + 0.5, sc + 0.5)])
        while queue:
            r, c = queue.popleft()
            i, j = int(r), int(c)
            if not (0 <= i < n and 0 <= j < m) or not area[i, j] or page.begin[i, j]:
                continue
            line = grown(r, c)
            if line is None:
                continue
            at = line.astype(int)
            room = gap[at[:, 0], at[:, 1]]
            page.claim(line, room * 0.95, room * 0.8)
            out.append(line)
            for k in (len(line) // 2, len(line) // 5, -1 - len(line) // 5):  # the next ones, on both sides
                i, j = at[k]
                d = float(room[k])
                queue += [(line[k][0] - s * d * dc[i, j], line[k][1] + s * d * dr[i, j]) for s in (1, -1)]
    return out


def elements(face: np.ndarray, down: tuple[np.ndarray, np.ndarray], dark: np.ndarray, steep: np.ndarray) -> np.ndarray:
    """The rock as a patchwork of small faces, each of ground that lies the same way, is as dark and as steep (numbered from
    1). A mapmaker fills such a face with strokes of one kind."""
    looks = np.dstack([down[0], down[1], dark * 1.2, np.clip(steep, -1, 1) * 0.6]).astype("f8")
    looks = ndi.gaussian_filter(looks, (1.5, 1.5, 0))
    many = max(1, round(face.sum() / ELEMENT))
    return slic(looks, many, compactness=0.12, mask=face, channel_axis=-1, start_label=1, convert2lab=False)


def upper_edges(face: np.ndarray, down: tuple[np.ndarray, np.ndarray]) -> list[np.ndarray]:
    """The lines where the ground breaks off into a face."""
    soft = ndi.gaussian_filter(face.astype("f4"), 2)
    inr, inc = np.gradient(soft)
    top = (inr * down[0] + inc * down[1]) > 0.6 * np.hypot(inr, inc)
    out = []
    for line in find_contours(soft, 0.5):
        at = line.round().astype(int)
        for run in ndi.find_objects(ndi.label(top[at[:, 0], at[:, 1]])[0]):
            out.append(line[run[0]] + 0.5)
    return out


def contour_lines(z: np.ndarray, face: np.ndarray) -> list[np.ndarray]:
    """The contour lines over the rock, every CONTOUR metres."""
    soft = ndi.gaussian_filter(z, 1.5)
    out = []
    for level in range(math.ceil(soft.min() / CONTOUR) * CONTOUR, math.floor(soft.max()) + 1, CONTOUR):
        for line in find_contours(soft, level):
            if len(line) < 8:
                continue
            at = line.astype(int)
            for run in ndi.find_objects(ndi.label(face[at[:, 0], at[:, 1]])[0]):
                out.append(line[run[0]] + 0.5)
    return out


def drawing(z: np.ndarray, raw: np.ndarray, solid: np.ndarray, cell: int, rng: np.random.Generator):
    """A sheet's strokes at one scale, as outlines, and its rock."""
    _, _, slope = downhill(ndi.gaussian_filter(raw, 1.4), cell)
    face = faces(slope) & solid
    if not face.any():
        return [], face
    tone, paths, both, steps = toned(z, ndi.binary_dilation(face, iterations=4), cell)
    dark = np.clip((0.78 - tone) / 0.55, 0, 1)
    dr, dc, _ = downhill(ndi.gaussian_filter(z, 3.0))
    meets = np.gradient(dr, axis=0) + np.gradient(dc, axis=1) < 0  # the ground runs together: a gully, not a ridge
    rim = np.zeros(face.shape, bool)
    rim[8:-8, 8:-8] = True
    page = Page(rim)
    out: list[np.ndarray] = []
    last = np.array(face.shape) - 1

    def of(values: np.ndarray, line: np.ndarray) -> np.ndarray:
        at = line.astype(int).clip(0, last)
        return values[at[:, 0], at[:, 1]]

    def ink(line: np.ndarray, width: Callable[[np.ndarray], np.ndarray], shake: float = 0.25) -> None:
        """`width` by how far along the stroke, 0 to 1."""
        line = angular(line, rng, shake)
        far = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(line, axis=0).T))])
        out.append(shaped(line, width(far / far[-1])))

    def free(line: np.ndarray, least: int) -> list[np.ndarray]:
        """The parts of a line with room for it."""
        runs = ndi.find_objects(ndi.label(~of(page.grow, line))[0])
        return [line[r[0]] for r in runs if r[0].stop - r[0].start >= least]

    # The skeleton: gullies as thick strokes ("shape strokes"), ridges as thin ones ("contour strokes").
    for p, (left, right), step in sorted(zip(paths, both, steps, strict=True), key=lambda q: -abs(q[2]) * len(q[0])):
        force = min(1.0, abs(step) / 0.35)
        if len(p) < SKELETON or force < CLEAR or of(face, p).mean() < 0.7:
            continue
        gully = of(meets, p).mean() > 0.5
        shade = (right if step > 0 else left) - p
        aside = shade / np.maximum(np.hypot(*shade.T), 1e-6)[:, None]
        line = ndi.uniform_filter1d(p.astype("f4"), 7, axis=0, mode="nearest") + 0.5 + aside * 0.5
        for part in free(line, SKELETON):
            most = 1.3 + 1.7 * force if gully else 1.1 + 0.8 * force
            ink(part, lambda t, most=most: most * (0.35 + 0.65 * np.sin(np.pi * t) ** 0.7))
            page.claim(part, np.full(len(part), most / 2 + 1.9), np.full(len(part), most / 2 + 1.0))
    # Where the ground breaks off.
    for line in upper_edges(face, (dr, dc)):
        for part in free(line, 8):
            for piece in broken(part, rng, LEDGE):
                most = 1.6 + 1.2 * of(dark, piece).mean()
                ink(piece, lambda t, most=most: most * (0.5 + 0.5 * np.sin(np.pi * t) ** 0.6))
            page.claim(part, np.full(len(part), 2.4), np.full(len(part), 1.7))
    # The contour lines, as ink among the strokes, with a little white around them. Drawn as measured: never shaken.
    contours = contour_lines(raw, face)
    for line in contours:
        line = np.column_stack([ndi.uniform_filter1d(q, 5, mode="nearest") for q in line.T])
        if len(line) >= 8:
            out.append(shaped(line, 1.5 + 0.7 * of(dark, line)))
        page.claim(line, np.full(len(line), 2.6), np.full(len(line), 1.8))

    soft = ndi.gaussian_filter(slope, 2.5)
    steep = ndi.gaussian_filter((soft - WALL) / 10 + (soft - ndi.gaussian_filter(slope, STEP)) / 12, 2)
    element = elements(face, (dr, dc), dark, steep)
    n = element.max() + 1
    size = np.maximum(np.bincount(element.ravel(), minlength=n), 1)

    def mean(values: np.ndarray) -> np.ndarray:
        return (np.bincount(element.ravel(), values.ravel(), n) / size)[element]

    # One direction and one tone to an element: mostly its own, a little of the place's.
    way = np.stack([0.75 * mean(dr) + 0.25 * dr, 0.75 * mean(dc) + 0.25 * dc])
    way /= np.maximum(np.hypot(*way), 1e-6)
    shade = 0.7 * mean(dark) + 0.3 * dark
    gap = GAP_LIGHT + (GAP_DARK - GAP_LIGHT) * shade
    wall = (mean(steep) > 0) & face
    seam = ndi.maximum_filter(element, 2) != ndi.minimum_filter(element, 2)  # a little white between elements
    along = (-way[1], way[0])

    def wedge(line: np.ndarray, most: float, turned: bool) -> None:
        """Blunt where it begins and pointed where it ends, or turned round."""
        ink(line, lambda t: most * np.interp(1 - t if turned else t, [0, 0.15, 0.6, 1], [0.8, 1.15, 1.05, 0.45]))

    def hang(line: np.ndarray, off: int) -> None:
        """Strokes down the slope from a line, begun so many cells under it, that end short of the next ink."""
        k = float(rng.uniform(1, 3))
        aslant = rng.normal(0, 0.12, 2)  # a row's strokes lean the same way
        while k < len(line) - 1:
            start = line[int(k)]
            space = float(of(gap, start[None])[0])
            k += space * rng.uniform(0.85, 1.3) * (2.2 if rng.random() < 0.1 else 1)  # now and then one is left out
            if not of(wall, start[None])[0]:
                continue
            fall = np.array([of(dr, start[None])[0], of(dc, start[None])[0]])
            most = ROW * rng.uniform(0.5, 1.0) + 1
            path = start + (fall + aslant) * np.arange(off, off + most)[:, None]
            stop = of(page.grow, path) | ~of(face, path)
            stop[: 1 if off else 5] = False  # the room of the line it hangs from
            n = int(stop.argmax()) if stop.any() else len(path)
            if n < 5:
                continue
            path = path[:n]
            page.claim(path, np.full(n, space * 0.8), np.full(n, space * 0.5))
            d = of(shade, path).mean()
            if d > 0.2 or rng.random() < 0.8:
                wedge(path, LEAN + (FAT - LEAN) * d, False)

    # Steep faces: short lines along the slope, a row apart. Strokes hang from them and from the contour lines.
    rows = evenly(wall, (-dc, dr), np.full(face.shape, ROW), copy(page), LEDGE[0], LEDGE[1])
    for line in rows:
        page.claim(line, np.full(len(line), 3.3), np.full(len(line), 2.5))
    for line in contours:
        hang(line, 3)
    for line in rows:
        d = of(shade, line).mean()
        ink(line, lambda t, d=d: (1.6 + 1.1 * d) * (0.6 + 0.4 * np.sin(np.pi * t) ** 0.5))
        if rng.random() >= PLAIN:
            hang(line, 0)
    # All other faces: strokes along the slope.
    for line in evenly(face & ~seam, along, gap, page, 5, 60):
        for part in broken(line, rng):
            wedge(part, LEAN + (FAT - LEAN) * of(shade, part).mean(), rng.random() < 0.5)
    return out, face


def sheet(heights: Path, folder: Path, crs: int, at: tuple[int, int]) -> dict[int, float]:
    """Draws a sheet at every zoom and keeps its ink as polygons, in Web Mercator. Its km² of rock, by zoom."""
    to = Transformer.from_crs(crs, 3857, always_xy=True)
    got: dict[str, np.ndarray] = {}
    km2 = {}
    for zoom, cell in CELL.items():
        lines, km2[zoom] = strokes(heights, at, zoom)
        parts = inked(lines, at, cell)
        if not len(parts):
            continue
        parts = shapely.transform(parts, lambda c: np.column_stack(to.transform(c[:, 0], c[:, 1])))
        _, points, (rings, shapes) = shapely.to_ragged_array(parts)
        got |= {f"points{zoom}": points, f"rings{zoom}": rings, f"shapes{zoom}": shapes}
    out = folder / f"{at[0]}_{at[1]}.npz"
    part = out.with_suffix(".part.npz")
    np.savez(part, **got)
    part.rename(out)
    return km2


def inked(lines: list[np.ndarray], at: tuple[int, int], cell: int) -> np.ndarray:
    """A sheet's strokes as polygons on the ground. Those that touch are one, and all are cut at the sheet's edge: the
    next one draws on from there."""
    outlines = [
        shapely.Polygon(np.column_stack([(q[:, 1] - MARGIN) * cell, SHEET - (q[:, 0] - MARGIN) * cell]) + at)
        for q in lines
    ]
    ink = shapely.union_all(shapely.make_valid(np.array(outlines, object)))
    ink = shapely.simplify(shapely.clip_by_rect(ink, at[0], at[1], at[0] + SHEET, at[1] + SHEET), SMOOTH * cell)
    parts = shapely.get_parts(ink)
    return parts[shapely.get_type_id(parts) == shapely.GeometryType.POLYGON]


def strokes(heights: Path, at: tuple[int, int], zoom: int) -> tuple[list[np.ndarray], float]:
    """A sheet's strokes at one zoom, as outlines in cells, and its km² of rock."""
    cell = CELL[zoom]
    raw = with_margin(heights, at, cell)
    here = np.isfinite(raw)
    lo, hi = MARGIN, MARGIN + SHEET // cell
    if not here[lo:hi, lo:hi].any() or downhill(np.nan_to_num(raw), cell)[2].max() < FACE_CORE:
        return [], 0.0
    if not here.all():  # past the data: level with the nearest height, and nothing drawn
        raw = raw[tuple(ndi.distance_transform_edt(~here, return_distances=False, return_indices=True))]
    solid = ndi.binary_erosion(here, iterations=3, border_value=1)
    lines, face = drawing(along_fall_line(raw), raw, solid, cell, np.random.default_rng([zoom, *at]))
    return lines, float(face[lo:hi, lo:hi].sum()) * cell**2 / 1e6


def cut(
    folder: Path, sheets: dict[tuple[int, int], tuple[float, ...]], may: shapely.Geometry | None, over: mercantile.Tile
) -> list[tuple[int, bytes]]:
    """The tiles under a coarser one, as (id, gzipped tile): its ink as one shape."""
    b = mercantile.xy_bounds(over)
    pad = 200
    near_by = [
        at
        for at, q in sheets.items()
        if q[0] < b.right + pad and q[2] > b.left - pad and q[1] < b.top + pad and q[3] > b.bottom - pad
    ]
    if may is not None:
        may = shapely.clip_by_rect(may, b.left - pad, b.bottom - pad, b.right + pad, b.top + pad)
        if may.is_empty:
            return []
        shapely.prepare(may)
    out = []
    files = [np.load(folder / f"{x}_{y}.npz") for x, y in near_by]
    for zoom in CELL:
        mine = [f for f in files if f"points{zoom}" in f]
        if not mine:
            continue
        ink = np.concatenate(
            [
                shapely.from_ragged_array(
                    shapely.GeometryType.POLYGON, f[f"points{zoom}"], (f[f"rings{zoom}"], f[f"shapes{zoom}"])
                )
                for f in mine
            ]
        )
        ink = shapely.make_valid(ink)  # moved to another grid, a sliver may cross itself
        if may is not None:
            # Whole inside or outside is quick to tell. Only the few that cross an edge are cut, which is slow.
            inside, touches = shapely.contains(may, ink), shapely.intersects(may, ink)
            crosses = touches & ~inside
            ink[crosses] = shapely.intersection(ink[crosses], may)
            ink = ink[touches]
        tree = shapely.STRtree(ink)
        for t in mercantile.children(over, zoom=zoom):
            q = mercantile.xy_bounds(t)
            unit = 2 * MERC / 2**zoom / GRID
            box = (q.left - EDGE * unit, q.bottom - EDGE * unit, q.right + EDGE * unit, q.top + EDGE * unit)
            hits = np.sort(tree.query(shapely.box(*box)))
            parts = shapely.get_parts(shapely.clip_by_rect(ink[hits], *box))
            parts = parts[shapely.area(parts) > (SPECK * unit) ** 2]
            if not len(parts):
                continue
            parts = shapely.simplify(parts, BEND * unit)
            parts = shapely.transform(parts, lambda c, q=q, u=unit: (c - [q.left, q.bottom]) / u)
            parts = shapely.get_parts(shapely.set_precision(parts, 1))
            parts = parts[shapely.get_type_id(parts) == shapely.GeometryType.POLYGON]
            if len(parts):
                shape = {"geometry": shapely.multipolygons(parts), "properties": {}}
                data = mapbox_vector_tile.encode(
                    {"name": "hachure", "features": [shape]}, default_options={"extents": GRID}
                )
                out.append((zxy_to_tileid(t.z, t.x, t.y), zopfli.gzip.compress(data)))
    return out


def worth_drawing(source: Heights, outline: shapely.Geometry) -> list[tuple[int, int]]:
    """The sheets that touch an outline and have steep ground in them, by a coarse look at the same heights."""
    west, south, east, north = outline.bounds
    of, n = SHEET // LOOK, 10  # cells along a sheet, sheets along a request
    corners = [
        (x, y)
        for x in range(int(west // SHEET) * SHEET, math.ceil(east), n * SHEET)
        for y in range(int(south // SHEET) * SHEET, math.ceil(north), n * SHEET)
    ]

    def look(corner: tuple[int, int]) -> list[tuple[int, int]]:
        x, y = corner
        z = look_up(source, (x, y, x + n * SHEET, y + n * SHEET), n * of)[::-1]
        gy, gx = np.gradient(z, LOOK)
        steep = np.hypot(gx, gy) > math.tan(math.radians(LOOK_STEEP))
        many = steep.reshape(n, of, n, of).sum((1, 3)) >= LOOK_LEAST
        return [(x + int(i) * SHEET, y + int(j) * SHEET) for j, i in np.argwhere(many)]

    with ThreadPoolExecutor(3) as pool:
        found = sorted(at for part in pool.map(look, corners) for at in part)
    shapely.prepare(outline)
    return [(x, y) for x, y in found if outline.intersects(shapely.box(x, y, x + SHEET, y + SHEET))]


def main() -> None:
    p = argparse.ArgumentParser(description="Drawn rock from LiDAR terrain")
    p.add_argument("area", choices=AREAS)
    p.add_argument("--tidy", action="store_true", help="delete the heights once drawn")
    p.add_argument("--again", action="store_true", help="draw sheets again that are drawn already")
    args = p.parse_args()
    region, box = AREAS[args.area]
    source = heights(region)
    kept, folder = CACHE / f"heights-{source.crs}", CACHE / "ink" / args.area
    for f in (kept, folder):
        f.mkdir(parents=True, exist_ok=True)
    to = Transformer.from_crs(4326, source.crs, always_xy=True)
    whole = box is None
    if box is None:
        shape = areas(Feature.OUTLINE, region, 4326)
        if shape is None:
            raise SystemExit(f"No source has the outline of {region}: give it a box in AREAS")
        box = shapely.bounds(shape)
        sheets = worth_drawing(source, shapely.transform(shape, lambda c: np.column_stack(to.transform(*c.T))))
    else:
        west, south, east, north = to.transform_bounds(*box)
        sheets = [
            (x, y)
            for x in range(int(west // SHEET) * SHEET, math.ceil(east), SHEET)
            for y in range(int(south // SHEET) * SHEET, math.ceil(north), SHEET)
        ]
    left = [at for at in sheets if args.again or not (folder / f"{at[0]}_{at[1]}.npz").exists()]
    print(f"{len(sheets)} sheets of {SHEET / 1000:.0f} x {SHEET / 1000:.0f} km, {len(left)} to draw", flush=True)

    # Column by column from the west: a sheet needs its neighbours' heights, and those behind can go.
    columns = sorted({x for x, _ in left})
    rows = {x: {y for q, y in left if q == x} for x in columns}
    known = set(sheets)

    def needed(x: int) -> list[tuple[int, int]]:
        around = {(x + i * SHEET, y + j * SHEET) for y in rows[x] for i in (-1, 0, 1) for j in (-1, 0, 1)}
        return sorted(around & known)

    t, drawn, rock = time.time(), 0, dict.fromkeys(CELL, 0.0)
    # Half the cores: a sheet takes up to 1 GB. The heights come in meanwhile, three columns ahead.
    with ThreadPoolExecutor(3) as web, ProcessPoolExecutor(max(1, min(6, (os.cpu_count() or 2) // 2))) as pool:
        coming: dict[tuple[int, int], Future] = {}
        for i, x in enumerate(columns):
            for ahead in columns[i : i + 4]:
                for at in needed(ahead):
                    if at not in coming:
                        coming[at] = web.submit(fetch, source, kept, at)
            for at in needed(x):
                coming[at].result()
            for km2 in pool.map(partial(sheet, kept, folder, source.crs), [(x, y) for y in sorted(rows[x])]):
                drawn += 1
                for z, k in km2.items():
                    rock[z] += k
            if args.tidy:
                after = columns[i + 1] if i + 1 < len(columns) else math.inf
                for at in [q for q in coming if q[0] < after - SHEET and coming[q].done()]:
                    (kept / f"{at[0]}_{at[1]}.npy").unlink(missing_ok=True)
            print(f"  {drawn} of {len(left)} sheets, {time.time() - t:.0f} s", flush=True)
        if left:
            print("steep: " + ", ".join(f"zoom {z} {k:.0f} km²" for z, k in rock.items()))

        t = time.time()
        may = where_rock_may_lie(region, source.crs, box)
        back = Transformer.from_crs(source.crs, 3857, always_xy=True)
        bounds = {(x, y): back.transform_bounds(x, y, x + SHEET, y + SHEET) for x, y in sheets}
        over = list(mercantile.tiles(*box, [LOW - 1]))
        tiles = [q for part in pool.map(partial(cut, folder, bounds, may), over) for q in part]
    if not whole:  # a box ends where it says, not with its last sheet
        inside = {zxy_to_tileid(q.z, q.x, q.y) for q in mercantile.tiles(*box, list(CELL))}
        tiles = [q for q in tiles if q[0] in inside]
    tiles.sort(key=lambda q: q[0])
    by_zoom: dict[int, list[int]] = {z: [] for z in CELL}
    for i, d in tiles:
        by_zoom[tileid_to_zxy(i)[0]].append(len(d))
    for z, sizes in by_zoom.items():
        sizes.sort()
        if sizes:
            print(
                f"zoom {z}: {len(sizes)} tiles, {sum(sizes) / 1e6:.1f} MB, middle {sizes[len(sizes) // 2] / 1e3:.0f} kB, "
                f"largest {sizes[-1] / 1e3:.0f} kB"
            )
    out = HERE / "cache" / f"rock-{args.area}.pmtiles"
    write(out, tiles, tuple(map(float, box)), About(out.stem, source.credit, source.licence, ["hachure"]), LOW, HIGH)
    print(f"{out}: {out.stat().st_size / 1e6:.1f} MB, cut in {time.time() - t:.0f} s")


if __name__ == "__main__":
    main()
