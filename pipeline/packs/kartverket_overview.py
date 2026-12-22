"""The coarser zooms of Norway's topo map (build_kartverket_map.py), all of Norway, from the data Kartverket makes for
those scales (docs/PLAN-norway-map.md): N1000 for zooms 4 to 6, N500 for 7 and 8, N250 for 9 and 10. CC BY 4.0, together
0.4 GB, from nedlasting.geonorge.no into cache/kartverket/overview/.

Usage:
  uv run kartverket_overview.py   # cache/kartverket/overview.pmtiles, which build_kartverket_map.py puts into its own
"""

from __future__ import annotations

import multiprocessing
import time
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import mercantile
import numpy as np
import pyogrio
import shapely
from pyproj import Transformer

from build_kartverket_map import (
    ABOUT,
    CACHE,
    HEIGHT,
    JOINED,
    MERCATOR,
    OVERVIEW,
    PLACE,
    SITE,
    TY,
    UNITED,
    UTM33,
    WATER,
    names,
    only,
    over,
    to_mercator,
    whole,
)
from regions import download, read
from vector_tiles import Features, Layer, clip, cut, joined, write

BUILT = {"Tettbebyggelse", "BymessigBebyggelse", "Industriområde"}
# From which letter height a type's names show at which zoom, the largest first, in each data set.
Sizes = dict[str, list[tuple[float, int]]]
HIGHLANDS = ("landskapsområde", "fjellområde", "vidde", "dalføre")
ISLANDS = ("øyISjø", "øygruppeISjø", "halvøyISjø")


def alike(kinds: tuple[str, ...], sizes: list[tuple[float, int]]) -> Sizes:
    return dict.fromkeys(kinds, sizes)


def layers(n: str, zoom: int, roads: dict[str, int], streams: dict[int, int], parks: int, rail: int) -> list[Layer]:
    """What every one of the data sets has. `roads`: the zoom each kind starts at, `F` the counties' larger ones (up to
    three figures), `f` their small ones. `streams`: by the class of their width."""
    ground = f"{n}_Arealdekke_omrade"
    traffic = f"{n}_Samferdsel_senterlinje"
    near = zoom >= 9  # the drawing shows tunnels only from there: further out they are roads as others

    def road(ty: str, category: str, number: float, built: str, medium: str):
        kind = "f" if category == "F" and not number < 1000 else category
        if ty != "enkelBilveg" or kind not in roads:
            return None
        said = {"ref": f"{'E' if category == 'E' else ''}{int(number)}"} if near and kind != "f" and number > 0 else {}
        kind_of = "motorway" if built == "motorveg" else "main"
        return roads[kind], {"kind": kind_of} | said | (tunnel(medium) if near else {})

    def tunnel(medium: str) -> dict:
        return {k: v for k, v in over(medium).items() if k == "tunnel"}

    return [
        Layer("land", f"{n}_AdministrativeOmråder_omrade", TY, lambda _: (zoom, {})),
        Layer("wood", ground, TY, only({"Skog"}, zoom, {"kind": "conifer"}), min_area=20),
        Layer("ground", ground, TY, only({"DyrketMark"}, zoom, {"kind": "farm"}), min_area=20),
        Layer("ground", ground, TY, only(BUILT, zoom, {"kind": "built"}), min_area=12),
        Layer("ice", ground, TY, only({"SnøIsbre"}, zoom, {"kind": "glacier"}), min_area=12),
        Layer("water", ground, TY, only(WATER, zoom, {}), min_area=12),
        Layer(
            "stream",
            f"{n}_Arealdekke_senterlinje",
            ["objtype", "vannbredde"],
            lambda t, w: (streams[w], {}) if t == "ElvBekk" and w in streams else None,
        ),
        Layer("park", f"{n}_Restriksjonsområder_grense", TY, only({"Naturverngrense"}, parks, {})),
        Layer("road", traffic, ["typeveg", "vegkategori", "vegnummer", "motorvegtype", "medium"], road),
        Layer(
            "rail",
            traffic,
            ["objtype", "medium"],
            lambda t, m: (rail, tunnel(m) if near else {}) if t == "Bane" else None,
        ),
    ]


def contour(ty: str, height: float, medium: str):
    if ty != "Høydekurve" or height % 100:
        return None
    return 10, {"ele": int(height), "index": 1} | ({"ice": 1} if medium == "I" else {})


# Each data set: its zooms, its layers, its names, and how its letter heights become the 10 to 30 of our drawing
# (the smallest height, points for each step above it).
SETS: dict[str, tuple[range, list[Layer], Sizes, tuple[float, float]]] = {
    "N1000": (
        range(4, 7),
        layers("N1000", 4, {"E": 5, "R": 6}, {5: 5, 4: 6}, 8, 6),
        {
            "by": [(9, 4), (7.5, 5), (6.7, 6)],
            **alike(HIGHLANDS, [(8, 6)]),
            "øyISjø": [(7, 6)],
            "havområde": [(9, 5)],
            "fjord": [(6.5, 6)],
            "innsjø": [(6.5, 6)],
            "isbre": [(6.5, 6)],
        },
        (5, 3),
    ),
    "N500": (
        range(7, 9),
        layers("N500", 7, {"E": 7, "R": 7, "F": 8}, {5: 7, 4: 7, 3: 8}, 8, 7),
        {
            "by": [(7, 7), (6, 8)],
            "tettsted": [(6.5, 8)],
            **alike(HIGHLANDS, [(8, 7), (7.5, 8)]),
            **alike(ISLANDS, [(8, 7), (7.5, 8)]),
            "havområde": [(10, 7), (7, 8)],
            "fjord": [(7, 7), (6.5, 8)],
            "innsjø": [(6.5, 7)],
            "isbre": [(6.5, 7)],
            "elv": [(6.5, 8)],
        },
        (5, 3),
    ),
    "N250": (
        range(9, 11),
        [
            *layers("N250", 9, {"E": 9, "R": 9, "F": 9, "f": 10}, {4: 9, 3: 10}, 9, 9),
            Layer("contour", "N250_Høyde_senterlinje", ["objtype", "hoyde", "medium"], contour),
            Layer(
                "path",
                "N250_Samferdsel_senterlinje",
                ["typeveg"],
                lambda t: (10, {"kind": "boat"}) if t in ("bilferje", "passasjerferje") else None,
            ),
        ],
        {
            "by": [(8, 9)],
            "tettsted": [(8, 9), (6.5, 10)],
            **alike(HIGHLANDS, [(9.5, 9), (8, 10)]),
            **alike(ISLANDS, [(9.5, 9), (8, 10)]),
            "havområde": [(9, 9)],
            "fjord": [(9, 9), (7.4, 10)],
            "innsjø": [(8, 9), (7.4, 10)],
            "isbre": [(9, 9), (6.4, 10)],
            "elv": [(8, 9), (7.4, 10)],
            "dal": [(8, 10)],
            "fjell": [(9, 9), (7.4, 10)],
        },
        (6, 2.5),
    ),
}


def fetch(n: str) -> Path:
    """A data set's geodatabase for all of Norway, unpacked."""
    folder = CACHE / "overview" / n
    if not any(folder.glob("*.gdb")):
        file = f"Basisdata_0000_Norge_25833_{n}Kartdata_FGDB.zip"
        got = download(f"{SITE}/geonorge/Basisdata/{n}Kartdata/FGDB/{file}", folder.with_suffix(".zip"))
        with zipfile.ZipFile(got) as z:
            z.extractall(folder)
        got.unlink()
    return next(folder.glob("*.gdb"))


def tints(source: Path, n: str, zoom: int) -> list[Features]:
    """The ground above each of the heights the data set has. Each holds the higher steps too, so that no gap shows
    between them."""
    _, _, wkb, values = pyogrio.raw.read(source, layer=f"{n}_Høyde_omrade", columns=["minhoyde"], force_2d=True)
    geoms, low = to_mercator(shapely.from_wkb(wkb)), values[0]
    layer = Layer(HEIGHT.name, "", [], HEIGHT.pick, min_area=20)
    steps = [(int(a), geoms[low >= a]) for a in sorted(set(low.tolist()) - {0})]
    return [Features(layer, g, [{"above": a}] * len(g), np.full(len(g), zoom)) for a, g in steps]


def places(source: Path, n: str, sizes: Sizes, letters: tuple[float, float]) -> Features:
    geoms, props, zooms = [], [], []
    for _, point, sort, kind, name, size, turn in names(source, None, n):
        zoom = next((z for least, z in sizes.get(sort, []) if size >= least), None)
        if zoom is None:
            continue
        geoms.append(point)
        said = {"kind": kind, "name": name, "size": round(min(30, 10 + (size - letters[0]) * letters[1]))}
        props.append(said | ({"turn": turn} if abs(turn) >= 5 else {}))
        zooms.append(zoom)
    return Features(PLACE, to_mercator(np.array(geoms)), props, np.array(zooms))


def shaped(source: Path, layer: Layer) -> Features | None:
    f = read(source, layer, UTM33)
    return joined(f) if f and layer.name in JOINED else f


def within(f: Features, block: mercantile.Tile) -> Features | None:
    """The shapes' parts in a block and a little round it. There the pieces that lakes, sea, forests and land come in are
    put together, so that no seams show: for all of Norway at once that takes many minutes."""
    b = mercantile.xy_bounds(block)
    pad = (b.right - b.left) / 50
    box = (b.left - pad, b.bottom - pad, b.right + pad, b.top + pad)
    at = np.flatnonzero(shapely.intersects(shapely.envelope(f.geoms), shapely.box(*box)))
    geoms = clip(f.geoms[at], box)
    full = ~shapely.is_empty(geoms)
    at = at[full]
    if not len(at):
        return None
    part = Features(f.layer, geoms[full], [f.props[i] for i in at], f.zooms[at])
    part = whole(part) if f.layer.name in UNITED | {HEIGHT.name} else part
    return part if len(part.geoms) else None


def make(n: str) -> tuple[list[tuple[int, bytes, dict]], tuple[float, ...], str]:
    """A data set's tiles, in a process of its own."""
    start = time.time()
    source, (zooms, wanted, sizes, letters) = fetch(n), SETS[n]
    features = [f for x in wanted if (f := shaped(source, x))]
    features += [*tints(source, n, zooms[0]), places(source, n, sizes, letters)]
    print(f"{n}: read in {time.time() - start:.0f} s", flush=True)
    land = next(f for f in features if f.layer.name == "land")
    box = Transformer.from_crs(MERCATOR, 4326, always_xy=True).transform_bounds(*shapely.total_bounds(land.geoms))
    done = []
    for block in mercantile.tiles(*box, zooms=[max(4, zooms[0] - 3)]):
        near = [f for x in features if (f := within(x, block))]
        for z in zooms:
            done += cut(near, [block] if z == block.z else mercantile.children(block, zoom=z))
    big = max(len(data) for _, data, _ in done) / 1e3
    said = f"{n}: {len(done)} tiles, the largest {big:.0f} kB, {time.time() - start:.0f} s"
    return done, box, said


def main() -> None:
    done = []
    with ProcessPoolExecutor(len(SETS), multiprocessing.get_context("spawn")) as pool:
        for tiles, box, said in pool.map(make, SETS):
            print(said, flush=True)
            done += tiles
    done.sort(key=lambda d: d[0])
    write(OVERVIEW, ((tid, data) for tid, data, _ in done), box, ABOUT, 4, 10)
    print(f"{OVERVIEW}: {len(done)} tiles, {OVERVIEW.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
