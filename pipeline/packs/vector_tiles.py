"""What our vector tile sets are built with (build_igmi_map.py, build_lantmateriet_map.py, build_bev_topo.py): shapes
simplified for each zoom, cut into tiles, written as PMTiles, and parts built on their own joined into one file."""

from __future__ import annotations

import gzip
import heapq
from collections import Counter
from collections.abc import Callable, Iterable
from dataclasses import dataclass, field
from itertools import groupby
from pathlib import Path

import mapbox_vector_tile
import mercantile
import numpy as np
import shapely
from mapbox_vector_tile.Mapbox import vector_tile_pb2
from pmtiles.reader import MmapSource, Reader, all_tiles
from pmtiles.tile import Compression, TileType, tileid_to_zxy, zxy_to_tileid
from pmtiles.writer import Writer

MIN_ZOOM, MAX_ZOOM = 8, 14
EXTENT = 4096
BUFFER = 64  # tile units kept past the edge, so lines join between tiles
MERC = 20037508.342789244


@dataclass
class About:
    """What a tile set's file says of itself."""

    name: str
    attribution: str
    license: str
    layers: list[str]


@dataclass
class Layer:
    """One table of the source as one kind of thing in our tiles."""

    name: str  # the tiles' layer
    table: str
    columns: list[str]
    # A row's (first zoom it shows at, its properties), or None to leave it out.
    pick: Callable[..., tuple[int, dict] | None]
    point: bool = False  # areas drawn as a label at a point inside
    min_area: float = 0  # in tile units², leaves out specks


@dataclass
class Features:
    """One layer's shapes in Web Mercator, with what each says and the zoom it starts at."""

    layer: Layer
    geoms: np.ndarray
    props: list[dict]
    zooms: np.ndarray
    # Per zoom: the shapes simplified for it, with an index to find a tile's.
    levels: dict[int, tuple[np.ndarray, np.ndarray, shapely.STRtree]] = field(default_factory=dict)

    def level(self, z: int):
        if z not in self.levels:
            unit = 2 * MERC / 2**z / EXTENT
            keep = np.flatnonzero(self.zooms <= z)
            g = self.geoms[keep]
            if self.layer.min_area:
                big = shapely.area(g) >= self.layer.min_area * unit * unit
                keep, g = keep[big], g[big]
            # At the last zoom a unit is about 0.6 m on the ground: MapLibre draws it up to four times larger.
            g = shapely.simplify(g, unit * (2 if z == MAX_ZOOM else 4), preserve_topology=False)
            full = ~shapely.is_empty(g)
            keep, g = keep[full], g[full]
            self.levels[z] = (keep, g, shapely.STRtree(g))
        return self.levels[z]


def joined(f: Features) -> Features:
    """The lines that say the same, end to end as one."""
    groups: dict[tuple, list[int]] = {}
    for i, p in enumerate(f.props):
        groups.setdefault((f.zooms[i], *sorted(p.items())), []).append(i)
    geoms, props, zooms = [], [], []
    for (zoom, *_), at in groups.items():
        lines = shapely.get_parts(shapely.line_merge(shapely.multilinestrings(shapely.get_parts(f.geoms[at]))))
        geoms.append(lines)
        props += [f.props[at[0]]] * len(lines)
        zooms += [zoom] * len(lines)
    return Features(f.layer, np.concatenate(geoms), props, np.array(zooms))


def clip(geoms: np.ndarray, box: tuple[float, float, float, float]) -> np.ndarray:
    """The shapes' parts inside the box. The quick way fails on a rare shape that simplifying left broken: that one is
    repaired and cut the slow way."""
    try:
        cut = shapely.clip_by_rect(geoms, *box)
    except shapely.errors.GEOSException:
        if len(geoms) == 1:
            cut = shapely.intersection(shapely.make_valid(geoms), shapely.box(*box))
        else:
            half = len(geoms) // 2
            return np.concatenate([clip(geoms[:half], box), clip(geoms[half:], box)])
    # A cut or repaired area can come with stray lines and points: only the areas are kept, of a line the lines.
    for i in np.flatnonzero(shapely.get_type_id(cut) == shapely.GeometryType.GEOMETRYCOLLECTION):
        parts = shapely.get_parts(cut[i : i + 1])
        while any(p.geom_type == "GeometryCollection" for p in parts):
            parts = shapely.get_parts(parts)
        size = shapely.get_dimensions(geoms[i])
        parts = shapely.get_parts([p for p in parts if shapely.get_dimensions(p) == size])
        whole = {0: shapely.multipoints, 1: shapely.multilinestrings, 2: shapely.multipolygons}[size]
        cut[i] = whole(parts)
    return cut


def cut(features: list[Features], tiles: Iterable[mercantile.Tile]) -> list[tuple[int, bytes, dict[str, int]]]:
    """The tiles as (id, gzipped tile, each layer's size), those with nothing in them left out."""
    out = []
    for t in tiles:
        b = mercantile.xy_bounds(t)
        unit = (b.right - b.left) / EXTENT
        pad = BUFFER * unit
        box = (b.left - pad, b.bottom - pad, b.right + pad, b.top + pad)
        layers: dict[str, list[dict]] = {}
        for f in features:
            keep, geoms, tree = f.level(t.z)
            hits = np.sort(tree.query(shapely.box(*box)))
            if not len(hits):
                continue
            clipped = clip(geoms[hits], box)
            clipped = shapely.transform(clipped, lambda c, b=b, u=unit: np.round((c - [b.left, b.bottom]) / u))
            for g, i in zip(clipped, keep[hits], strict=True):
                if g.is_empty:
                    continue
                if g.geom_type in ("Polygon", "MultiPolygon") and not g.is_valid:
                    # Repaired, a shape can come with stray lines and points beside its areas: only the areas are kept.
                    parts = shapely.get_parts(shapely.make_valid(g, method="structure", keep_collapsed=False))
                    parts = [p for q in parts for p in shapely.get_parts(q) if p.geom_type == "Polygon" and p.area]
                    if not parts:
                        continue
                    g = shapely.MultiPolygon(parts)
                layers.setdefault(f.layer.name, []).append({"geometry": g, "properties": f.props[i]})
        if not layers:
            continue
        # A tile is its layers one after another, so each is encoded on its own and its size known.
        packed = {
            n: mapbox_vector_tile.encode({"name": n, "features": fs}, default_options={"extents": EXTENT})
            for n, fs in layers.items()
        }
        data = gzip.compress(b"".join(packed.values()), 9)
        out.append((zxy_to_tileid(t.z, t.x, t.y), data, {n: len(d) for n, d in packed.items()}))
    return out


def write(
    out: Path,
    tiles: Iterable[tuple[int, bytes]],
    bounds: tuple[float, ...],
    about: About,
    low: int = MIN_ZOOM,
    high: int = MAX_ZOOM,
) -> None:
    """A PMTiles file, whole or not there: written beside its place first."""
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_suffix(".part")
    with part.open("wb") as fh:
        w = Writer(fh)
        for tid, data in tiles:
            w.write_tile(tid, data)
        e7 = [round(v * 1e7) for v in bounds]
        w.finalize(
            {
                "tile_type": TileType.MVT,
                "tile_compression": Compression.GZIP,
                "min_zoom": low,
                "max_zoom": high,
                "min_lon_e7": e7[0],
                "min_lat_e7": e7[1],
                "max_lon_e7": e7[2],
                "max_lat_e7": e7[3],
                "center_zoom": 8,
                "center_lon_e7": (e7[0] + e7[2]) // 2,
                "center_lat_e7": (e7[1] + e7[3]) // 2,
            },
            {
                "name": about.name,
                "attribution": about.attribution,
                "license": about.license,
                "vector_layers": [{"id": n, "fields": {}} for n in about.layers],
            },
        )
    part.rename(out)


def merge(tiles: list[bytes]) -> bytes:
    """One tile of several parts' tiles: a layer may be in a tile once, so their features go into one, each
    feature's properties pointed at that layer's own lists of names and values."""
    out = vector_tile_pb2.tile()
    layers: dict[str, tuple] = {}
    for data in tiles:
        tile = vector_tile_pb2.tile()
        tile.ParseFromString(gzip.decompress(data))
        for layer in tile.layers:
            if layer.name not in layers:
                new = out.layers.add(name=layer.name, version=layer.version, extent=layer.extent)
                layers[layer.name] = (new, {}, {})
            new, keys, values = layers[layer.name]
            for k in layer.keys:
                if k not in keys:
                    keys[k] = len(keys)
                    new.keys.append(k)
            for v in layer.values:
                if (raw := v.SerializeToString()) not in values:
                    values[raw] = len(values)
                    new.values.add().CopyFrom(v)
            key_at = [keys[k] for k in layer.keys]
            value_at = [values[v.SerializeToString()] for v in layer.values]
            for feature in layer.features:
                f = new.features.add()
                f.CopyFrom(feature)
                f.tags[:] = [(value_at if i % 2 else key_at)[t] for i, t in enumerate(feature.tags)]
    return gzip.compress(out.SerializeToString(), 9)


def join(parts: list[Path], out: Path, about: About, overview: Iterable[tuple[int, bytes]] = ()) -> None:
    """The parts' files as one, read side by side in the order of the tiles. `overview`: the tiles of the coarser zooms,
    in order; the parts' own of those zooms are left out."""
    coarse = list(overview)
    low, own = (tileid_to_zxy(coarse[0][0])[0], tileid_to_zxy(coarse[-1][0])[0] + 1) if coarse else (MIN_ZOOM, 0)
    files = [p.open("rb") for p in parts]
    headers = [Reader(MmapSource(f)).header() for f in files]
    lows = [min(h[k] for h in headers) / 1e7 for k in ("min_lon_e7", "min_lat_e7")]
    highs = [max(h[k] for h in headers) / 1e7 for k in ("max_lon_e7", "max_lat_e7")]
    biggest: Counter[int] = Counter()
    count = shared = 0

    def tiles():
        nonlocal count, shared
        for tid, data in coarse:
            z = tileid_to_zxy(tid)[0]
            biggest[z] = max(biggest[z], len(data))
            count += 1
            yield tid, data
        readers = [((zxy_to_tileid(*zxy), data) for zxy, data in all_tiles(MmapSource(f))) for f in files]
        for tid, group in groupby(heapq.merge(*readers, key=lambda t: t[0]), key=lambda t: t[0]):
            if tileid_to_zxy(tid)[0] < own:
                continue
            same = [data for _, data in group]
            data = merge(same) if len(same) > 1 else same[0]
            z = tileid_to_zxy(tid)[0]
            biggest[z] = max(biggest[z], len(data))
            count, shared = count + 1, shared + (len(same) > 1)
            yield tid, data

    write(out, tiles(), (*lows, *highs), about, low)
    for f in files:
        f.close()
    print(f"{out}: {count} tiles, {shared} of them shared by parts, {out.stat().st_size / 1e9:.2f} GB")
    print("biggest tile by zoom, kB: " + ", ".join(f"{z}: {n / 1e3:.0f}" for z, n in sorted(biggest.items())))
