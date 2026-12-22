"""A country's map built block by block (build_lantmateriet_map.py, build_bev_topo.py, build_kartverket_map.py), where the
data comes whole: a block is one tile with all the tiles under it, made in a process of its own and kept as a file, to be
joined into one (vector_tiles.py, `join`). Where the data comes in regions: regions.py.

A run that stopped goes on where it was. A block that fails doesn't stop the rest; it is named, and nothing is joined."""

from __future__ import annotations

import multiprocessing
import time
from collections import Counter
from collections.abc import Callable, Iterable
from concurrent.futures import ProcessPoolExecutor, as_completed
from functools import partial
from pathlib import Path

import mercantile

from vector_tiles import About, write

# A block's tiles as `cut` gives them: (id, gzipped tile, each layer's size).
Tiles = list[tuple[int, bytes, dict[str, int]]]


def reach(block: mercantile.Tile) -> tuple[float, float, float, float]:
    """A block and a little round it, in Web Mercator: what its shapes are read from."""
    b = mercantile.xy_bounds(block)
    pad = (b.right - b.left) / 50  # a tile's own buffer is a sixty-fourth of it at most
    return b.left - pad, b.bottom - pad, b.right + pad, b.top + pad


def tiles_under(block: mercantile.Tile, zoom: int) -> list[mercantile.Tile]:
    return [block] if zoom == block.z else mercantile.children(block, zoom=zoom)


def each[T](
    todo: list[T], work: Callable[[T], str], at_once: int, per_process: int, name: Callable[[T], str]
) -> list[T]:
    """The work done for each, with a line about it. Gives back those that failed, which don't stop the rest. A process
    takes so many and ends, so its memory is given back."""
    start, failed = time.time(), []
    fresh = multiprocessing.get_context("spawn")
    with ProcessPoolExecutor(at_once, fresh, max_tasks_per_child=per_process) as pool:
        jobs = {pool.submit(work, t): t for t in todo}
        for n, job in enumerate(as_completed(jobs), 1):
            if job.exception():
                failed.append(jobs[job])
            said = f"FAILED, {job.exception()!r}" if job.exception() else job.result()
            print(f"{n}/{len(todo)} {name(jobs[job])}: {said}, {(time.time() - start) / 60:.1f} min in", flush=True)
    return failed


def name_of(block: mercantile.Tile) -> str:
    return f"{block.x}-{block.y}"


def make(
    build: Callable[[mercantile.Tile], Tiles], folder: Path, about: About, zooms: range, block: mercantile.Tile
) -> str:
    """One block's file, whole or not there, and a line about it."""
    start = time.time()
    out = folder / f"{name_of(block)}.pmtiles"
    done = sorted(build(block), key=lambda t: t[0])
    if not done:  # sea, or the neighbour's: kept too, as an empty file, so a run doesn't try it again
        out.write_bytes(b"")
        return "nothing here"
    bounds = tuple(mercantile.bounds(block))
    write(out, ((tid, data) for tid, data, _ in done), bounds, about, zooms[0], zooms[-1])
    sizes: Counter[str] = Counter()
    for *_, layers in done:
        sizes.update(layers)
    heavy = ", ".join(f"{n} {s / 1e6:.0f}" for n, s in sizes.most_common(4))
    return (
        f"{len(done)} tiles, {out.stat().st_size / 1e6:.1f} MB, the largest {max(len(t[1]) for t in done) / 1e3:.0f} kB, "
        f"in {time.time() - start:.0f} s (MB unzipped: {heavy})"
    )


def build_blocks(
    blocks: Iterable[mercantile.Tile],
    build: Callable[[mercantile.Tile], Tiles],
    folder: Path,
    about: About,
    zooms: range,
    at_once: int,
    per_process: int = 1,
    again: bool = False,
) -> list[Path]:
    """The files of the blocks that have anything in them, made where they weren't there yet (`again`: all of them). Stops
    the script, after the rest, when one failed. A block is always made whole, also for a try of a small box: it is kept,
    and the next run takes it as it is."""
    folder.mkdir(parents=True, exist_ok=True)
    files = {b: folder / f"{name_of(b)}.pmtiles" for b in blocks}
    todo = [b for b, file in files.items() if again or not file.exists()]
    print(f"{len(todo)} of {len(files)} blocks to build", flush=True)
    failed = each(todo, partial(make, build, folder, about, zooms), at_once, per_process, name_of)
    if failed:
        names = " ".join(name_of(b) for b in failed)
        raise SystemExit(f"Not joined: {len(failed)} blocks failed: {names}. Run it again to go on with those.")
    return [file for file in files.values() if file.stat().st_size]
