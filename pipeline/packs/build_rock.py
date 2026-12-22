"""Drawn rock from LiDAR terrain, as a vector layer of its own (`rock-<area>`), to lie over a topo map: docs/PLAN-rock.md.

A trial. It is our reading of the measured terrain, not a mapping agency's drawing: a stroke says "steep here, lying
this way", not "a mapmaker saw rock here".

How: the method of Roman Geisthövel's thesis, "Automatic Swiss style rock depiction" (ETH Zürich 2017,
https://doi.org/10.3929/ethz-b-000201368), our own code from its text; numbers in brackets are its sections. Each zoom
is a drawing of its own, on a grid of its own (a stroke's distance is four cells), so further out is simpler.

1. Generalise (5.1): heights smoothed along the fall line, which straightens faces and sharpens ridges and gullies.
2. Skeleton (5.2.1): the edges between light and shade, in one hillshade from the north-west and one from the side.
3. Tones (5.2.2): each skeleton line gets a light and a dark side; the faces between are filled in smoothly from them.
4. Strokes (5.3): evenly spaced lines ACROSS the slope, thick in the shade and thin in the light, that stop at gullies.
   Steep walls are ledges with short strokes down between them. A gully is one broad stroke on its dark side with a
   blank strip on its lit side; a ridge is a thin line.

The thesis is given a rock mask. We have none, so rock is steep ground here: steep grass and woods are drawn too.

Usage:
  uv run build_rock.py aravis            # heights to cache/rock/aravis/ (kept), tiles to cache/rock-aravis.pmtiles
"""

from __future__ import annotations

import argparse
import math
import os
import time
from collections import deque
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from dataclasses import dataclass
from functools import partial
from itertools import pairwise
from pathlib import Path

import mercantile
import numpy as np
import requests
import shapely
from pyproj import Transformer
from scipy import ndimage as ndi
from scipy.fft import dctn, idctn
from scipy.spatial import Delaunay
from skimage import morphology
from skimage.feature import canny

from vector_tiles import About, Features, Layer, cut, write

HERE = Path(__file__).parent
CACHE = HERE / "cache" / "rock"
SHEET = 2000  # metres (and pixels) along a side: one request, one part of the work
# A zoom's drawing, by metres a cell: strokes lie GAP cells apart, about 3 to 4 screen pixels at every zoom.
CELL = {13: 8, 14: 4, 15: 2, 16: 1}
LOW, HIGH = min(CELL), max(CELL)
GAP = 3.0
MARGIN = 64  # cells around a sheet, so what is drawn at its edge knows what lies past it
REACH = 12  # cells each way along the fall line: how strongly the terrain is generalised
FACE, FACE_CORE = 42, 52  # degrees: a face is ground over FACE that holds some over FACE_CORE
FACE_AREA = 100  # cells: smaller ones are left out
WALL = 58  # degrees: from here on strokes run down between ledges
LIGHT = math.radians(315)  # where the light comes from, 45° up
CONTRAST = 0.12  # the least step in tone over a skeleton line


@dataclass(frozen=True)
class Source:
    """An agency's height service: raw 32-bit floats, north first."""

    crs: int
    url: str
    credit: str
    licence: str


IGN = Source(
    2154,
    "https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&STYLES=&CRS=EPSG:2154"
    "&LAYERS=IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93&FORMAT=image/x-bil;bits=32"
    "&BBOX={0},{1},{2},{3}&WIDTH={size}&HEIGHT={size}",
    "Rock drawn from LiDAR HD © IGN",
    "Licence Ouverte 2.0",
)
KARTVERKET = Source(
    25833,
    "https://hoydedata.no/arcgis/rest/services/NHM_DTM_25833/ImageServer/exportImage?f=image&format=bsq"
    "&pixelType=F32&noData=-9999&interpolation=RSP_BilinearInterpolation&bboxSR=25833&imageSR=25833"
    "&bbox={0},{1},{2},{3}&size={size},{size}",
    "Rock drawn from NHM DTM 1 m © Kartverket",
    "CC BY 4.0",
)
# west, south, east, north
AREAS = {"aravis": (IGN, (6.505, 45.905, 6.605, 45.995))}


def ask(url: str) -> bytes:
    for attempt in range(5):
        try:
            r = requests.get(url, timeout=30)
            r.raise_for_status()
            return r.content
        except requests.RequestException:
            if attempt == 4:
                raise
            time.sleep(2 * 2**attempt)
    raise AssertionError


def keep(out: Path, values: np.ndarray) -> None:
    part = out.with_suffix(".part.npy")
    np.save(part, values.astype("f4"))
    part.rename(out)


def fetch(source: Source, folder: Path, at: tuple[int, int]) -> None:
    """A sheet's heights, by its south-west corner; kept."""
    x, y = at
    out = folder / f"{x}_{y}.npy"
    if not out.exists():
        data = ask(source.url.format(x, y, x + SHEET, y + SHEET, size=SHEET))
        if len(data) < SHEET * SHEET * 4:
            raise RuntimeError(f"no heights for {at}: {data[:200]!r}")
        z = np.frombuffer(data, "<f4", SHEET * SHEET).reshape(SHEET, SHEET)
        keep(out, np.where(z < -500, np.nan, z))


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


def widths(tone: np.ndarray) -> np.ndarray:
    """A stroke's thickness, 1 (light) to 6 (dark)."""
    return 1 + 5 * np.clip((0.78 - tone) / 0.55, 0, 1)


def pieces(line: np.ndarray, width: np.ndarray) -> list[tuple[int, np.ndarray]]:
    """A stroke that swells and thins, as pieces of one thickness each: MapLibre can't draw it as one line."""
    w = np.clip(np.round(ndi.uniform_filter1d(width, 3, mode="nearest")), 1, 8).astype(int)
    w = w[:-1]  # by stretch
    cuts = [0, *(np.flatnonzero(np.diff(w)) + 1).tolist(), len(w)]
    return [(int(w[a]), line[a : b + 1]) for a, b in pairwise(cuts)]


def jittered(line: np.ndarray, rng: np.random.Generator, size: float = 0.3) -> np.ndarray:
    """As from an unsteady pen (5.3.1): a wave and some noise across the line, its ends kept."""
    if len(line) < 3:
        return line
    way = np.gradient(line, axis=0)
    across = np.column_stack([-way[:, 1], way[:, 0]]) / np.maximum(np.hypot(*way.T), 1e-6)[:, None]
    t = np.arange(len(line))
    off = size * np.sin(t * 1.1 + rng.uniform(0, 6.3)) + rng.normal(0, size / 2, len(line))
    off[[0, -1]] = 0
    return line + across * off[:, None]


def disc(radius: float) -> np.ndarray:
    k = math.ceil(radius)
    a, b = np.mgrid[-k : k + 1, -k : k + 1]
    return np.hypot(a, b) <= radius


class Page:
    """Where strokes lie already: how near a new one may begin, and how near one may come as it grows."""

    def __init__(self, shape: tuple[int, int]):
        self.begin, self.grow = np.zeros(shape, bool), np.zeros(shape, bool)
        self.discs = [(disc(GAP * k * 0.85), disc(GAP * k * 0.5)) for k in (1.0, 2.2)]

    def add(self, line: np.ndarray, wall: np.ndarray) -> None:
        for r, c in line.astype(int).tolist():
            for page, d in zip((self.begin, self.grow), self.discs[int(wall[r, c])], strict=True):
                k = d.shape[0] // 2
                if k <= r < page.shape[0] - k and k <= c < page.shape[1] - k:
                    page[r - k : r + k + 1, c - k : c + k + 1] |= d


def across_slope(area: np.ndarray, stop: np.ndarray, wall: np.ndarray, z: np.ndarray) -> list[np.ndarray]:
    """Evenly spaced lines along the slope, each grown from its neighbour, ending at gullies (5.3.1)."""
    dr, dc, _ = downhill(ndi.gaussian_filter(z, 1.8))
    n, m = area.shape
    room = area & ~stop
    rim = math.ceil(GAP * 2.2)  # a stroke's room must fit on the page
    room[:rim] = room[-rim:] = room[:, :rim] = room[:, -rim:] = False
    page = Page(area.shape)
    far = ndi.distance_transform_edt(~stop)
    seeds = np.argwhere(room)
    seeds = seeds[np.argsort(-far[seeds[:, 0], seeds[:, 1]], kind="stable")]
    out: list[np.ndarray] = []

    def grown(r: float, c: float) -> np.ndarray | None:
        ends = []
        been: dict[tuple[int, int], int] = {}
        for way in (1, -1):
            a, b, path = r, c, []
            for k in range(300):
                i, j = int(a), int(b)
                a, b = a - way * dc[i, j], b + way * dr[i, j]
                i, j = int(a), int(b)
                if not (0 <= i < n and 0 <= j < m) or not room[i, j] or page.grow[i, j]:
                    break
                # Back where it has been (round a top): enough.
                if abs(been.setdefault((i // 3, j // 3), way * k) - way * k) > 12:
                    break
                path.append((a, b))
            ends.append(path)
        line = [*ends[1][::-1], (r, c), *ends[0]]
        return np.array(line, "f4") if len(line) >= 4 else None

    for sr, sc in seeds.tolist():
        queue = deque([(sr + 0.5, sc + 0.5)])
        while queue:
            r, c = queue.popleft()
            i, j = int(r), int(c)
            if not (0 <= i < n and 0 <= j < m) or not room[i, j] or page.begin[i, j]:
                continue
            line = grown(r, c)
            if line is None:
                continue
            page.add(line, wall)
            out.append(line)
            # The next ones, above and below its middle.
            mid = line[len(line) // 2]
            i, j = int(mid[0]), int(mid[1])
            d = GAP * (2.2 if wall[i, j] else 1.0)
            queue += [(mid[0] + k * d * dr[i, j], mid[1] + k * d * dc[i, j]) for k in (1, -1)]
    return out


def drawing(z: np.ndarray, raw: np.ndarray, solid: np.ndarray, cell: int, rng: np.random.Generator):
    """A sheet's strokes at one scale: (thickness 1–8, line), and its rock."""
    _, _, slope = downhill(ndi.gaussian_filter(raw, 0.7), cell)
    face = faces(slope) & solid
    if not face.any():
        return [], face
    tone, paths, both, steps = toned(z, ndi.binary_dilation(face, iterations=4), cell)
    wall = ndi.gaussian_filter((slope > WALL).astype("f4"), 1.5) > 0.5
    dr, dc, _ = downhill(ndi.gaussian_filter(z, 2.0))
    meets = np.gradient(dr, axis=0) + np.gradient(dc, axis=1) < 0  # the ground runs together: a gully, not a ridge
    stop = np.zeros(face.shape, bool)
    out: list[tuple[int, np.ndarray]] = []
    for p, (left, right), step in zip(paths, both, steps, strict=True):
        inside = face[p[:, 0], p[:, 1]]
        if inside.mean() < 0.5:
            continue
        line = ndi.uniform_filter1d(p.astype("f4"), 5, axis=0, mode="nearest") + 0.5
        way = np.gradient(line, axis=0)
        down = np.abs((way * np.column_stack([dr[p[:, 0], p[:, 1]], dc[p[:, 0], p[:, 1]]])).sum(1)).sum()
        down /= np.hypot(*way.T).sum()
        gully = meets[p[:, 0], p[:, 1]].mean() > 0.5
        dark = right if step > 0 else left
        toward_dark = (dark - p).astype("f4")
        toward_dark /= np.maximum(np.hypot(*toward_dark.T), 1e-6)[:, None]
        t = np.linspace(0, 1, len(p))
        force = min(1.0, abs(step) / 0.35)
        if gully and down > 0.6:
            # A broad stroke on the dark side, and a blank strip on the lit one (5.3.2).
            lit = left if step > 0 else right
            for q in (p, lit, (p + dark) // 2):
                stop[q[:, 0], q[:, 1]] = True
            if t.size > 7:
                w = 2 + 6 * (0.35 + 0.65 * force) * np.sin(np.pi * t**0.8) ** 0.7
                out += pieces(jittered(line + toward_dark * 0.6, rng, 0.2)[::2], w[::2])
        elif not gully and force > 0.35:
            out += pieces(jittered(line + toward_dark * 0.4, rng, 0.2)[::2], (1 + 2.5 * force * np.sin(np.pi * t))[::2])
    lines = across_slope(face, ndi.binary_dilation(stop, np.ones((2, 2))), wall, z)
    owner = np.full(face.shape, -1, "i4")
    for i, line in enumerate(lines):
        owner[line[:, 0].astype(int), line[:, 1].astype(int)] = i
    fr, fc, _ = downhill(ndi.gaussian_filter(z, 1.0))
    hit = ndi.maximum_filter(owner, 2)
    for i, line in enumerate(lines):
        at = line.astype(int)
        light = tone[at[:, 0], at[:, 1]]
        steep = wall[at[:, 0], at[:, 1]]
        drawn = jittered(line, rng)
        w = widths(light)
        # Thin at both ends, as a pen lifts.
        w = np.minimum(w, 1 + 2.0 * np.minimum(np.arange(len(w)), np.arange(len(w))[::-1]))
        if steep.mean() < 0.3:
            out += pieces(drawn[::2] if len(drawn) > 6 else drawn, w[::2] if len(drawn) > 6 else w)
            continue
        # A ledge: broken where it is lit, whole in the shade; strokes hang from it.
        for a in range(0, len(line) - 1, 3):
            b = min(a + 3, len(line) - 1)
            if not steep[a] or rng.random() < (0.92 if light[a] < 0.5 else 0.6):
                out.append((int(np.clip(round(w[a]), 1, 5)), drawn[a : b + 1]))
            if not steep[a]:
                continue
            r, c = line[a]
            path = [(r, c)]
            for k in range(int(GAP * 3)):
                q = int(r), int(c)
                r, c = r + fr[q], c + fc[q]
                q = int(r), int(c)
                if not (0 <= q[0] < face.shape[0] and 0 <= q[1] < face.shape[1]) or not face[q] or stop[q]:
                    break
                path.append((r, c))
                if k > 1 and hit[q] not in (-1, i):
                    break
            if len(path) < 4:
                continue
            down = jittered(np.array(path, "f4"), rng, 0.15)
            t = np.linspace(0, 1, len(down))
            most = widths(light[a : a + 1])[0]
            # Tapers to the top in the light, to the foot in the shade.
            out += pieces(down, 1 + most * 0.85 * (1 - t if light[a] < 0.5 else t))
    return out, face


def sheet(folder: Path, crs: int, job: tuple[int, tuple[int, int]]):
    """A sheet's strokes at one zoom, as (zoom, thickness, shape in Web Mercator), and its km² of rock."""
    zoom, at = job
    cell = CELL[zoom]
    raw = with_margin(folder, at, cell)
    here = np.isfinite(raw)
    lo, hi = MARGIN, MARGIN + SHEET // cell
    if not here[lo:hi, lo:hi].any() or downhill(np.nan_to_num(raw), cell)[2].max() < FACE_CORE:
        return [], 0.0
    if not here.all():  # past the data: level with the nearest height, and nothing drawn
        raw = raw[tuple(ndi.distance_transform_edt(~here, return_distances=False, return_indices=True))]
    solid = ndi.binary_erosion(here, iterations=3, border_value=1)
    lines, face = drawing(along_fall_line(raw), raw, solid, cell, np.random.default_rng([zoom, *at]))
    if not lines:
        return [], 0.0
    to = Transformer.from_crs(crs, 3857, always_xy=True)
    # Cut at the sheet's edge: the next one draws on from there.
    ends = np.cumsum([len(q) for _, q in lines])
    every = np.concatenate([q for _, q in lines])
    x, y = at[0] + (every[:, 1] - MARGIN) * cell, at[1] + SHEET - (every[:, 0] - MARGIN) * cell
    shapes = shapely.linestrings(
        np.column_stack([x, y]), indices=np.repeat(np.arange(len(lines)), np.diff(ends, prepend=0))
    )
    shapes = shapely.clip_by_rect(shapes, at[0], at[1], at[0] + SHEET, at[1] + SHEET)
    kept = ~shapely.is_empty(shapes)
    shapes = shapely.transform(shapes[kept], lambda q: np.column_stack(to.transform(q[:, 0], q[:, 1])))
    thick = np.array([w for w, _ in lines])[kept].tolist()
    return list(zip([zoom] * len(thick), thick, shapes, strict=True)), float(face[lo:hi, lo:hi].sum()) * cell**2 / 1e6


def bundled(rows: list, metres: float) -> Features:
    """Strokes of one thickness that lie near each other as one shape: a stroke costs a few bytes, not a feature."""
    groups: dict[tuple, list] = {}
    for zoom, thick, g in rows:
        for part in shapely.get_parts(g):
            x, y = part.coords[0]
            groups.setdefault((zoom, thick, int(x // metres), int(y // metres)), []).append(part)
    return Features(
        Layer("stroke", "", [], tuple),  # already picked: `pick` isn't asked
        np.array([shapely.multilinestrings(g) for g in groups.values()]),
        [{"w": k[1]} for k in groups],
        np.array([k[0] for k in groups]),
    )


def main() -> None:
    p = argparse.ArgumentParser(description="Drawn rock from LiDAR terrain")
    p.add_argument("area", choices=AREAS)
    area = p.parse_args().area
    source, box = AREAS[area]
    folder = CACHE / area
    folder.mkdir(parents=True, exist_ok=True)
    west, south, east, north = Transformer.from_crs(4326, source.crs, always_xy=True).transform_bounds(*box)
    sheets = [
        (x, y)
        for x in range(int(west // SHEET) * SHEET, math.ceil(east), SHEET)
        for y in range(int(south // SHEET) * SHEET, math.ceil(north), SHEET)
    ]
    t = time.time()
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(partial(fetch, source, folder), sheets))
    print(f"{len(sheets)} sheets of heights, {time.time() - t:.0f} s")
    t, tiles = time.time(), []
    # Half the cores: a sheet takes up to 1 GB. The finest first, they take longest.
    with ProcessPoolExecutor(max(1, min(6, (os.cpu_count() or 2) // 2))) as pool:
        jobs = [(z, at) for z in sorted(CELL, reverse=True) for at in sheets]
        done = list(pool.map(partial(sheet, folder, source.crs), jobs))
        km2 = len(sheets) * (SHEET / 1000) ** 2
        for z, cell in CELL.items():
            mine = [got for job, got in zip(jobs, done, strict=True) if job[0] == z]
            rows = [r for got, _ in mine for r in got]
            some = list(mercantile.tiles(*box, [z]))
            layers = [bundled(rows, 125.0 * cell)]
            cut_ones = [
                q for part in pool.map(partial(cut, layers), [some[i::6] for i in range(6) if some[i::6]]) for q in part
            ]
            sizes = sorted(len(d) for _, d, _ in cut_ones) or [0]
            print(
                f"zoom {z}: {len(rows)} strokes on {sum(k for _, k in mine):.1f} of {km2:.0f} km²; {len(sizes)} tiles, "
                f"middle {sizes[len(sizes) // 2] / 1e3:.0f} kB, largest {sizes[-1] / 1e3:.0f} kB"
            )
            tiles += cut_ones
    tiles.sort(key=lambda q: q[0])
    out = HERE / "cache" / f"rock-{area}.pmtiles"
    write(
        out,
        ((i, d) for i, d, _ in tiles),
        box,
        About(out.stem, source.credit, source.licence, ["stroke"]),
        LOW,
        HIGH,
    )
    print(f"{out}: {out.stat().st_size / 1e6:.1f} MB, drawn and cut in {time.time() - t:.0f} s")


if __name__ == "__main__":
    main()
