"""Are two tile sets the same map? For a change to a builder that should change nothing: build a small area with the old
code and with the new, then compare the files (docs/PLAN-map-pipeline.md).

First byte for byte. Where that fails, tile by tile and layer by layer: which tiles only one of them has, and which
features of which layer. Ends with 1 when the maps differ, 0 when they are the same, also when only packed otherwise.

Usage:
  uv run compare.py before.pmtiles after.pmtiles
"""

from __future__ import annotations

import argparse
import gzip
from collections import Counter
from pathlib import Path

from mapbox_vector_tile.Mapbox import vector_tile_pb2
from pmtiles.reader import MmapSource, Reader, all_tiles

SHOWN = 5  # examples of each kind of difference


def features(data: bytes) -> dict[str, list[tuple]]:
    """By layer, each feature as (kind of shape, its points as they are written, what it says), in the tile's order."""
    tile = vector_tile_pb2.tile()
    tile.ParseFromString(data)
    out: dict[str, list[tuple]] = {}
    for layer in tile.layers:
        values = [v.SerializeToString() for v in layer.values]
        out[f"{layer.name} (extent {layer.extent})"] = [
            (
                f.type,
                tuple(f.geometry),
                tuple(sorted((layer.keys[k], values[v]) for k, v in zip(f.tags[::2], f.tags[1::2], strict=True))),
            )
            for f in layer.features
        ]
    return out


def opened(file: Path) -> tuple[dict, dict, dict[tuple, bytes]]:
    """A file's header (without where things lie in it), its description and its tiles by (zoom, x, y)."""
    with file.open("rb") as fh:
        source = MmapSource(fh)
        reader = Reader(source)
        header = {k: v for k, v in reader.header().items() if not k.endswith(("_offset", "_length", "_count"))}
        return header, reader.metadata(), dict(all_tiles(source))


def compare(before: Path, after: Path) -> bool:
    if before.read_bytes() == after.read_bytes():
        print(f"the same, byte for byte ({before.stat().st_size / 1e6:.1f} MB)")
        return True
    same = True
    (head_a, meta_a, a), (head_b, meta_b, b) = opened(before), opened(after)
    for what, x, y in (("header", head_a, head_b), ("description", meta_a, meta_b)):
        for k in sorted(x.keys() | y.keys()):
            if x.get(k) != y.get(k):
                same = False
                print(f"{what}, {k}: {x.get(k)} before, {y.get(k)} after")
    for word, only in (("before", a.keys() - b.keys()), ("after", b.keys() - a.keys())):
        if only:
            same = False
            zooms = ", ".join(f"{z}: {n}" for z, n in sorted(Counter(t[0] for t in only).items()))
            print(f"{len(only)} tiles only {word} (by zoom {zooms}), such as {sorted(only)[:SHOWN]}")
    packed = order = 0
    gone, new, tiles, examples = Counter(), Counter(), Counter(), {}
    both = sorted(a.keys() & b.keys())
    for t in both:
        if a[t] == b[t]:
            continue
        x, y = gzip.decompress(a[t]), gzip.decompress(b[t])
        if x == y:
            packed += 1
            continue
        x, y = features(x), features(y)
        if x == y:
            packed += 1
            continue
        differs = False
        for layer in x.keys() | y.keys():
            fa, fb = Counter(x.get(layer, [])), Counter(y.get(layer, []))
            if fa != fb:
                differs = True
                tiles[layer] += 1
                gone[layer] += (fa - fb).total()
                new[layer] += (fb - fa).total()
                examples.setdefault(layer, []).append(t)
        order += not differs
        same &= differs is False
    print(f"{len(both)} tiles in both: {packed} packed otherwise, {order} with the same features in another order")
    for layer in sorted(tiles):
        some = examples[layer][:SHOWN]
        print(
            f"{layer}: differs in {tiles[layer]} tiles, {gone[layer]} features gone, {new[layer]} new, such as {some}"
        )
    print("the same map" if same else "NOT the same map")
    return same


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("before", type=Path)
    ap.add_argument("after", type=Path)
    args = ap.parse_args()
    raise SystemExit(0 if compare(args.before, args.after) else 1)


if __name__ == "__main__":
    main()
