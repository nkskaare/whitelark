"""An agency's data on its way in: a file downloaded once, and a table of it read as one of our layers. Shared by the map
builders and sources/."""

from __future__ import annotations

import time
from pathlib import Path

import numpy as np
import pyogrio
import requests
import shapely
from pyproj import Transformer

from vector_tiles import Features, Layer

UA = {"User-Agent": "whitelark/0.1 (+https://whitelark.app)"}


def download(url: str, out: Path, headers: dict[str, str] | None = None) -> Path:
    """A file, downloaded once; a download that broke off goes on where it was."""
    if out.exists():
        return out
    out.parent.mkdir(parents=True, exist_ok=True)
    part = out.with_name(out.name + ".part")
    for attempt in range(8):
        have = part.stat().st_size if part.exists() else 0
        try:
            with requests.get(url, headers=(headers or {}) | {"Range": f"bytes={have}-"}, stream=True, timeout=60) as r:
                if r.status_code != 416:  # 416: all of it is here already
                    r.raise_for_status()
                    size = have * (r.status_code == 206) + int(r.headers.get("Content-Length", 0))
                    with part.open("ab" if r.status_code == 206 else "wb") as f:
                        for block in r.iter_content(1 << 20):
                            f.write(block)
                    if part.stat().st_size < size:
                        raise OSError(f"{out.name}: broke off")
            part.rename(out)
            return out
        except (requests.RequestException, OSError) as e:
            print(f"  {out.name}: {e}; again", flush=True)
            time.sleep(5 * (attempt + 1))
    raise RuntimeError(f"{out.name} could not be downloaded")


def rows(
    source: Path | str, layer: Layer, box: tuple[float, ...] | None = None, table: str | None = None
) -> tuple[np.ndarray, list[tuple[int, dict]]]:
    """The shapes a layer picks from a table, in the source's own coordinates, and of each what `pick` says of it. Only
    those that touch the box (same coordinates), if given. `table`: its name in the file, where the layer calls it otherwise.
    """
    table = table or layer.table
    meta, _, wkb, values = pyogrio.raw.read(source, layer=table, columns=layer.columns, force_2d=True, bbox=box)
    order = {n: i for i, n in enumerate(meta["fields"])}
    picked = [layer.pick(*row) for row in zip(*(values[order[c]].tolist() for c in layer.columns), strict=True)]
    keep = np.array([i for i, p in enumerate(picked) if p and wkb[i] is not None], dtype=int)
    geoms = shapely.from_wkb(wkb[keep], on_invalid="ignore")  # such as a line of a single point: nothing to draw
    if len(broken := np.flatnonzero(shapely.is_missing(geoms))):
        print(
            f"  {Path(source).name}, {table}: {len(broken)} of {len(geoms)} shapes can't be read, left out", flush=True
        )
        keep, geoms = np.delete(keep, broken), np.delete(geoms, broken)
    return geoms, [picked[i] for i in keep]


def mercator(geoms: np.ndarray, crs: int) -> np.ndarray:
    to_merc = Transformer.from_crs(crs, 3857, always_xy=True)
    return shapely.transform(geoms, lambda c: np.column_stack(to_merc.transform(c[:, 0], c[:, 1])))


def as_features(layer: Layer, geoms: np.ndarray, picked: list[tuple[int, dict]]) -> Features | None:
    """What `rows` gave, in Web Mercator by now, as a layer's shapes."""
    if not len(geoms):
        return None
    if layer.point:
        geoms = shapely.point_on_surface(geoms)
    return Features(layer, geoms, [p for _, p in picked], np.array([z for z, _ in picked]))


def read(
    source: Path | str, layer: Layer, crs: int, box: tuple[float, ...] | None = None, table: str | None = None
) -> Features | None:
    """A table's shapes, those its layer picks (see `rows`). A builder with something to do to them on the way, such as a
    cut at the border before a label's place is chosen, takes the three steps itself."""
    geoms, picked = rows(source, layer, box, table)
    return as_features(layer, mercator(geoms, crs), picked)
