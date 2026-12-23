"""A country's map built region by region (build_igmi_map.py, build_ign_map.py): each is downloaded, read and made into
a file of tiles of its own, to be joined into one (vector_tiles.py, `join`)."""

from __future__ import annotations

import multiprocessing
import time
from collections import Counter
from collections.abc import Callable
from concurrent.futures import Future, ProcessPoolExecutor, ThreadPoolExecutor, as_completed, wait
from functools import partial
from pathlib import Path

import mercantile
import numpy as np
import shapely
from pyproj import Transformer

from vector_tiles import MAX_ZOOM, MIN_ZOOM, About, Features, cut, write


def pieces(areas: np.ndarray, corners: int = 200) -> np.ndarray:
    """The same areas in pieces of at most so many corners, halved until they are: quick to measure lines against."""
    done, areas = [], shapely.get_parts(shapely.make_valid(areas))
    areas = areas[shapely.area(areas) > 0]
    while len(areas):
        small = shapely.get_num_coordinates(areas) <= corners
        done.append(areas[small])
        areas = areas[~small]
        x0, y0, x1, y1 = shapely.bounds(areas).T
        wide = x1 - x0 > y1 - y0
        xm, ym = np.where(wide, (x0 + x1) / 2, x1), np.where(wide, y1, (y0 + y1) / 2)
        halves = [
            shapely.intersection(areas, shapely.box(x0, y0, xm, ym)),
            shapely.intersection(areas, shapely.box(np.where(wide, xm, x0), np.where(wide, y0, ym), x1, y1)),
        ]
        areas = shapely.get_parts(np.concatenate(halves))
        areas = areas[shapely.area(areas) > 0]
    return np.concatenate(done) if done else areas


def mark(contours: Features, areas: np.ndarray, name: str) -> Features:
    """Contour lines cut where they cross onto ice or rock, and those parts marked: drawn blue on ice, with
    rock ticks on rock."""
    areas = pieces(areas)
    tree = shapely.STRtree(areas)
    line, area = tree.query(contours.geoms, predicate="intersects")
    if not len(line):  # flat country: none of them meet
        return contours
    order = np.argsort(line, kind="stable")
    line, area = line[order], area[order]
    starts = np.flatnonzero(np.r_[True, line[1:] != line[:-1]])
    touched = {line[s]: area[s:e] for s, e in zip(starts, [*starts[1:], len(line)], strict=True)}
    geoms, props, zooms = [], [], []
    for i, g in enumerate(contours.geoms):
        parts = [(g, {})]
        if i in touched:
            # On a 1 cm grid: without one, GEOS now and then puts a part of a line on the wrong side.
            over = shapely.union_all(areas[touched[i]], grid_size=0.01)
            on = shapely.intersection(g, over, grid_size=0.01)
            off = shapely.difference(g, over, grid_size=0.01)
            if abs(on.length + off.length - g.length) > 1 + g.length / 1000:
                raise RuntimeError(f"a contour line of {g.length:.0f} m lost a part where it was cut")
            parts = [(off, {}), (on, {name: 1})]
        for part, more in parts:
            lines = [p for p in shapely.get_parts(part) if p.geom_type == "LineString" and not p.is_empty]
            if lines:
                geoms.append(shapely.MultiLineString(lines))
                props.append(contours.props[i] | more)
                zooms.append(contours.zooms[i])
    return Features(contours.layer, np.array(geoms, dtype=object), props, np.array(zooms))


def one_each(huts: list[Features]) -> Features:
    """One sign for each hut: the data has a hut's houses one by one, and its name again among the places. Of those
    within about 100 m the first with a name stays. So with other signs of one kind; two kinds stand side by side."""
    geoms = np.concatenate([f.geoms for f in huts])
    props = [p for f in huts for p in f.props]
    zooms = np.concatenate([f.zooms for f in huts])
    order = sorted(range(len(props)), key=lambda i: "name" not in props[i])
    kinds = ["hut" if p["kind"] == "shelter" else p["kind"] for p in props]
    tree, gone, keep = shapely.STRtree(geoms), set(), []
    for i in order:
        if i not in gone:
            keep.append(i)
            near = tree.query(geoms[i], predicate="dwithin", distance=140)  # 100 m at 45° N
            gone.update(int(j) for j in near if kinds[j] == kinds[i])
    return Features(huts[0].layer, geoms[keep], [props[i] for i in keep], zooms[keep])


def rank_peaks(places: Features, heights: list[Features]) -> None:
    """Which summit's name goes first where there is no room for all: by the highest of the contour lines and spot
    heights within about 200 m (many summits have no spot height of their own)."""
    peaks = [i for i, p in enumerate(places.props) if p["kind"] == "peak"]
    if not peaks:
        return
    for f in heights:
        a, b = shapely.STRtree(f.geoms).query(places.geoms[peaks], predicate="dwithin", distance=300)  # 210 m at 46° N
        for i, j in zip(a, b, strict=True):
            p = places.props[peaks[i]]
            p["rank"] = max(p.get("rank", 0), f.props[j]["ele"])


def make_part(features: list[Features], out: Path, about: About) -> str:
    """A region's tiles from its shapes, zooms 8 to 14, and a line about them. One of the layers is `land`."""
    start = time.time()
    if huts := [f for f in features if f.layer.name == "stop"]:
        features = [f for f in features if f.layer.name != "stop"] + [one_each(huts)]
    ice = [g for f in features if f.layer.name == "ice" for g in f.geoms]
    rock = [
        g
        for f in features
        if f.layer.name == "ground"
        for g, p in zip(f.geoms, f.props, strict=True)
        if p.get("kind") == "rock"
    ]
    for i, f in enumerate(features):
        if f.layer.name == "contour":
            for name, areas in (("ice", ice), ("rock", rock)):
                if areas:
                    features[i] = mark(features[i], np.array(areas), name)
        elif f.layer.name == "place":
            rank_peaks(f, [h for h in features if h.layer.name in ("contour", "spot")])
    land = np.concatenate([f.geoms for f in features if f.layer.name == "land"])
    bounds = Transformer.from_crs(3857, 4326, always_xy=True).transform_bounds(*shapely.total_bounds(land))
    done = []
    for z in range(MIN_ZOOM, MAX_ZOOM + 1):
        done += cut(features, mercantile.tiles(*bounds, zooms=[z]))
        for f in features:
            f.levels.pop(z, None)
    done.sort(key=lambda d: d[0])
    write(out, ((tid, data) for tid, data, _ in done), bounds, about)
    counts = Counter()
    for f in features:
        counts[f.layer.name] += len(f.geoms)
    few = ", ".join(f"{n} {counts[n]}" for n in ("contour", "spot", "path", "place", "stop"))
    return (
        f"{len(done)} tiles, {out.stat().st_size / 1e6:.0f} MB in {time.time() - start:.0f} s ({few}; rock {len(rock)})"
    )


def build_all(
    codes: list[str],
    fetch: Callable[[str], object],
    build: Callable[[str], str],
    downloads_at_once: int,
    builds_at_once: int,
) -> None:
    """Every region downloaded and built. Stops the script, after the rest, when one failed."""
    # Built as they come in, each in a fresh process, so its memory is given back. One that fails doesn't stop the rest.
    start = time.time()
    failed: list[str] = []
    fresh = multiprocessing.get_context("spawn")
    with (
        ProcessPoolExecutor(builds_at_once, fresh, max_tasks_per_child=1) as pool,
        ThreadPoolExecutor(downloads_at_once) as net,
    ):

        def make(code: str) -> Future[str]:
            fetch(code)
            return pool.submit(build, code)

        def report(code: str, f: Future[str]) -> None:
            if f.exception():
                failed.append(code)
            what = f"FAILED, {f.exception()!r}" if f.exception() else f.result()
            print(f"{code}: {what}, {(time.time() - start) / 60:.0f} min in", flush=True)

        downloads = {net.submit(make, c): c for c in codes}
        builds = []
        for d in as_completed(downloads):
            code = downloads[d]
            if d.exception():
                report(code, d)
            else:
                d.result().add_done_callback(partial(report, code))
                builds.append(d.result())
        wait(builds)
    if failed:
        raise SystemExit(f"Not joined: {' '.join(failed)} failed. Run it again to go on with those.")
