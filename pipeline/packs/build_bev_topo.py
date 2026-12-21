"""Austria's topo map for the zooms where the picture map's text is too small to read (`bev-topo`, docs/PLAN-austria.md):
vector tiles for zooms 4 to 12, drawn by the app as Italy's and Sweden's. From zoom 12 or so the app shows BEV's own
1:50 000 (`bev-oek`, build_bev_map.py).

BEV (Bundesamt für Eich- und Vermessungswesen) publishes the data behind its coarser maps as free data under CC BY 4.0
(credit: BEV), each one zip of shapefiles in EPSG:3416:

  KM500-V   the 1:500 000, 59 MB: zooms 4 to 8
  KM250-V   the 1:250 000, 241 MB: zooms 9 to 12

Both reach past Austria; everything is cut at its border, where the neighbours' own maps go on. The zips are downloaded
once to cache/bev-topo/ and the map goes to cache/bev-topo.pmtiles. When BEV publishes a new edition (data.bev.gv.at,
search for "KM250-V"), change EDITION, and the names below if they changed.

Usage:
  uv run build_bev_topo.py                                  # all of Austria: a minute or two
  uv run build_bev_topo.py --bbox 11.2 47.15 11.6 47.35     # a try: around Innsbruck
"""

from __future__ import annotations

import argparse
import multiprocessing
import re
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import mercantile
import numpy as np
import pyogrio
import shapely
from pyproj import Transformer

from build_bev_map import download
from vector_tiles import About, Features, Layer, cut, write

HERE = Path(__file__).parent
CACHE = HERE / "cache" / "bev-topo"
OUT = HERE / "cache" / "bev-topo.pmtiles"
EDITION = "20260723"
AUSTRIA = (9.5, 46.3, 17.2, 49.1)
LAMBERT, MERCATOR = 3416, 3857
SAME_PLACE = 15_000  # metres: two areas of one name nearer than this are one thing
TY = ["OBJEKTART"]
# Austria's outline, in the 1:250 000: the ground under it all, and what everything is cut to.
LAND = Layer("land", "VERWALTUNGSGRENZEN_F", TY, lambda _: (4, {}))
ABOUT = About(
    "Austria's topo map, zoomed out",
    "© BEV (CC BY 4.0)",
    "CC BY 4.0, https://creativecommons.org/licenses/by/4.0/",
    ["land", "wood", "ground", "ice", "water", "stream", "contour", "road", "rail", "path", "lift", "stop", "place"],
)


def plain(name: str | None) -> str:
    """A name as it is said, not as it is set on the paper map ("Tuxer- -Ferner", "Lindauer Htt.", "BRUCK an der Mur")."""
    name = re.sub(r"-\s+-", " ", name or "")
    name = name.replace("Htt.", "Hütte").replace("htt.", "hütte")
    name = re.sub(r"(?<=[a-zäöüß])h\.$", "haus", name)
    name = re.sub(r"[^\W\d_]{3,}", lambda w: w[0].capitalize() if w[0].isupper() else w[0], name)
    return " ".join(name.split())


def only(kinds: dict[str, tuple[int, dict]]):
    """By the kind of thing: the zoom it starts at and what is said of it."""
    return lambda t, *_: kinds.get(t)


def not_in_tunnel(pick):
    """Roads and railways under the ground are left out."""
    return lambda t, where: None if where and "unnel" in where else pick(t)


def town(name: str, status: str, people: float):
    """Places by their size, and the towns in bold (BEV leaves out how many live in most of the smallest ones)."""
    name = plain(name)
    if not name or status == "Stadtteil":
        return None
    for zoom, least in ((4, 1_000_000), (5, 130_000), (6, 50_000), (7, 12_000), (8, 6_000), (9, 5_000)):
        if people >= least:
            return zoom, {"kind": "town", "name": name, "size": round(people / 1000)}
    kind = "town" if status == "Stadt" else "village"
    zoom = 9 if status == "Stadt" else 10 if people >= 1500 else 11 if people >= 300 or status == "Markt" else 12
    return zoom, {"kind": kind, "name": name, "size": round(max(people, 0) / 1000, 1)}


def region(zooms: dict[str, tuple[int, int]]):
    """Mountain ranges, valleys and lands, by how long they are: (the first zoom, the size of the letters)."""

    def pick(ty: str, name: str, length: str):
        zoom, size = zooms.get((length or "").removeprefix("Länge "), (0, 0))
        return (zoom, {"kind": "terrain", "name": plain(name), "size": size}) if zoom and name else None

    return pick


def lake(steps: tuple[tuple[float, int], ...], kinds: set[str]):
    """Lakes' names, the largest first (`steps`: square kilometres and the zoom)."""

    def pick(ty: str, name: str, area: float):
        zoom = next((z for least, z in steps if area >= least), None)
        return (zoom, {"kind": "lake", "name": plain(name), "size": 12}) if zoom and name and ty in kinds else None

    return pick


def top(ty: str, name: str, height: int, rank: str):
    """Summits and passes: the highest of each range first."""
    if not name or height < 0 or ty not in ("Kotenkreuz", "Kotenpunkt Pass", "Kotenpunkt fiktiv"):
        return None
    kind = "pass" if "Pass" in ty else "peak"
    zoom = 9 if rank == "höchste Gebirgshöhe" else 10 if rank == "Berg Pass groß" else 11
    return zoom, {"kind": kind, "name": plain(name), "ele": height, "rank": height}


def contour(ty: str, height: int):
    """Every 100 m, the 500 m ones heavier; the 50 m ones, which only the low hills have, are left out."""
    if ty.startswith("Zwischen"):
        return None
    main = ty.startswith("Haupt")
    return (10 if main else 11), {"ele": height} | ({"index": 1} if main else {}) | (
        {"ice": 1} if ty.endswith("blau") else {}
    )


def stream(zooms: dict[str, int], named: tuple[str, ...] = ()):
    def pick(width: str, name: str, length: str):
        zoom = next((z for w, z in zooms.items() if w in width), None)
        return (zoom, {"name": plain(name)} if name and length in named else {}) if zoom else None

    return pick


ROCK, BUILT = {"kind": "rock"}, {"kind": "built"}
MOTORWAY, MAIN, ROAD = {"kind": "motorway"}, {"kind": "main"}, {"kind": "road"}

# Each data set: its zooms and its layers, with the zoom each thing starts at.
SETS: dict[str, tuple[range, list[Layer]]] = {
    "KM500": (
        range(4, 9),
        [
            Layer("wood", "BODENBEDECKUNG", TY, only({"Wald": (4, {"kind": "conifer"})}), min_area=20),
            Layer("ground", "BODENBEDECKUNG", TY, only({"Fels": (7, ROCK)}), min_area=12),
            Layer("ground", "SIEDLUNGSFLAECHEN", TY, only({"Siedlungsfläche": (6, BUILT)}), min_area=12),
            Layer("ice", "GEWAESSERFLAECHEN", TY, only({"Gletscher": (4, {"kind": "glacier"})}), min_area=8),
            Layer("water", "GEWAESSERFLAECHEN", TY, only({k: (4, {}) for k in ("See", "Fluss", "Kanal")}), min_area=8),
            Layer(
                "stream",
                "GEWAESSERLINIEN",
                ["BREITE"],
                only({"0,3 mm": (4, {}), "0,2 mm": (6, {}), "0,15 mm": (7, {}), "0,1 mm": (8, {})}),
            ),
            Layer(
                "rail",
                "BAHN",
                ["OBJEKTART", "LAGE"],
                not_in_tunnel(only({"Bahn mehrgleisig": (7, {}), "Bahn eingleisig": (8, {})})),
            ),
            Layer(
                "road",
                "STRASSEN",
                ["OBJEKTART", "LAGE"],
                not_in_tunnel(
                    only(
                        {
                            "Autobahn": (5, MOTORWAY),
                            "Schnellstraße": (5, MOTORWAY),
                            "Straße 1": (7, MAIN),
                            "Ortsstraße 1": (8, MAIN),
                        }
                    )
                ),
            ),
            Layer(
                "place",
                "GEWAESSERFLAECHEN",
                ["OBJEKTART", "NAME", "FLAECHE"],
                lake(((40, 7), (9, 8)), {"See"}),
                point=True,
            ),
            Layer(
                "place",
                "RAUMGLIEDERUNG",
                ["OBJEKTART", "NAME", "AUSDEHNUNG"],
                region({"> 75 km": (7, 14), "50-80 km": (8, 12)}),
                point=True,
            ),
            Layer("place", "SIEDLUNGSFLAECHEN", ["NAME", "STATUT", "EINWOHNER"], town, point=True),
            Layer("place", "SIEDLUNGSPUNKTE", ["NAME", "STATUT", "EINWOHNER"], town),
        ],
    ),
    "KM250": (
        range(9, 13),
        [
            Layer("wood", "BODENBEDECKUNG_F", TY, only({"Wald": (9, {"kind": "conifer"})}), min_area=20),
            Layer("ground", "BODENBEDECKUNG_F", TY, only({"Fels": (9, ROCK)}), min_area=12),
            Layer(
                "ground",
                "SIEDLUNG_F",
                TY,
                only({"Siedlungsflaeche": (9, BUILT), "Industrieflaeche": (9, BUILT)}),
                min_area=12,
            ),
            Layer("ice", "BODENBEDECKUNG_F", TY, only({"Gletscher": (9, {"kind": "glacier"})}), min_area=8),
            Layer("water", "WASSER_F", TY, only({"Wasserflaeche": (9, {})}), min_area=8),
            Layer(
                "stream",
                "WASSER_L",
                ["OBJEKTART", "NAME", "LAENGE"],
                stream(
                    {"0,35 mm": 9, "0,20 mm": 9, "0,15 mm": 10, "0,10 mm": 11}, ("30-75 km", "75-300 km", "> 300 km")
                ),
            ),
            Layer("contour", "HOEHENLINIEN_L", ["OBJEKTART", "HOEHE"], contour),
            Layer(
                "path",
                "WEG_L",
                TY,
                only(
                    {
                        "Fahrweg": (12, {"kind": "track"}),
                        "Traktorweg": (12, {"kind": "track"}),
                        "Fußweg": (12, {"kind": "path"}),
                    }
                ),
            ),
            Layer(
                "road",
                "STRASSE_L",
                ["OBJEKTART", "LAGE"],
                not_in_tunnel(
                    only(
                        {
                            "Autobahn": (9, MOTORWAY),
                            "Autostraße": (9, MOTORWAY),
                            "Autobahn/Autostraße Rampe": (12, MOTORWAY),
                            "Straße 1. Ordnung": (9, MAIN),
                            "Straße 2. Ordnung": (10, ROAD),
                            "Straße 3. Ordnung": (11, ROAD),
                        }
                    )
                ),
            ),
            Layer(
                "rail",
                "BAHN_L",
                ["OBJEKTART", "LAGE"],
                not_in_tunnel(only({"Bahn mehrgleisig": (9, {}), "Bahn eingleisig": (9, {}), "Bahn schmal": (9, {})})),
            ),
            Layer(
                "lift",
                "LIFT_L",
                TY,
                only({k: (11, {"kind": "people"}) for k in ("Personenseilbahn", "Sessellift", "Schrägaufzug")}),
            ),
            Layer(
                "stop",
                "EINZELSIGNATUREN_P",
                ["OBJEKTART", "NAME_OEK"],
                lambda ty, name: (11, {"kind": "hut", "name": plain(name)}) if ty == "Schutzhaus" else None,
            ),
            Layer(
                "place",
                "WASSER_F",
                ["OBJEKTART", "NAME", "FLAECHE"],
                lake(((3, 9), (0.8, 10), (0.3, 11), (0.1, 12)), {"Wasserflaeche"}),
                point=True,
            ),
            Layer(
                "place",
                "BODENBEDECKUNG_F",
                ["OBJEKTART", "NAME"],
                lambda ty, name: (
                    (11, {"kind": "ice", "name": plain(name), "size": 10}) if ty == "Gletscher" and name else None
                ),
                point=True,
            ),
            Layer(
                "place",
                "LANDSCHAFT_F",
                ["OBJEKTART", "NAME", "AUSDEHNUNG"],
                region(
                    {
                        "> 50 km": (9, 16),
                        "25-50 km": (9, 13),
                        "15-30 km": (10, 12),
                        "8-20 km": (10, 11),
                        "5-15 km": (11, 10),
                    }
                ),
                point=True,
            ),
            Layer("place", "HOEHENPUNKTE_P", ["OBJEKTART", "NAME", "HOEHE", "LAGE"], top),
            Layer("place", "SIEDLUNG_F", ["NAME", "STATUT", "EINWOHNER"], town, point=True),
            Layer("place", "SIEDLUNG_P", ["NAME", "STATUT", "EINWOHNER"], town),
        ],
    ),
}


def fetch(name: str) -> None:
    """A data set's shapefiles, side by side in a folder (the zip's own folders have names in another encoding)."""
    folder = CACHE / name
    if folder.exists():
        return
    url = f"https://data.bev.gv.at/download/KM_V/{name}/{EDITION}/{name}-V-SHAPE_{EDITION}.zip"
    part = CACHE / f"{name}.part"
    part.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(download(url, CACHE / url.rsplit("/", 1)[1])) as z:
        for member in z.infolist():
            file = Path(member.filename).name.removeprefix(f"{name}_")
            if file.rsplit(".", 1)[-1] in ("shp", "shx", "dbf", "prj", "cpg"):
                (part / file).write_bytes(z.read(member))
    part.rename(folder)


def one_each(geoms: np.ndarray, picked: list) -> list[int]:
    """Of areas with the same name near each other (a lake or a town in parts), the largest: its name is said once."""
    kept: dict[str, list[int]] = {}
    for i in np.argsort(-shapely.area(geoms)):
        same = kept.setdefault(picked[i][1]["name"], [])
        if all(shapely.distance(geoms[i], geoms[k]) > SAME_PLACE for k in same):
            same.append(int(i))
    return sorted(i for same in kept.values() for i in same)


def read(name: str, layer: Layer, border, rivers: set[str]) -> Features | None:
    meta, _, wkb, values = pyogrio.raw.read(CACHE / name / f"{layer.table}.shp", columns=layer.columns, force_2d=True)
    order = {n: i for i, n in enumerate(meta["fields"])}
    picked = [layer.pick(*row) for row in zip(*(values[order[c]].tolist() for c in layer.columns), strict=True)]
    # A wide river's water has its name too: that stands along its line. (Towns keep theirs: Wien, Enns and Steyr are
    # rivers as well.)
    keep = [
        i
        for i, p in enumerate(picked)
        if p and wkb[i] is not None and not (p[1].get("kind") == "lake" and p[1]["name"] in rivers)
    ]
    if not keep:
        return None
    geoms, picked = shapely.from_wkb(wkb[keep]), [picked[i] for i in keep]
    dims = shapely.get_dimensions(geoms)
    geoms = np.where(dims == 2, shapely.make_valid(geoms), geoms)
    if layer.point:  # a range or a land that is mostly abroad has its name there
        here = shapely.area(shapely.intersection(geoms, border)) > shapely.area(geoms) / 2
        geoms, picked, dims = geoms[here], [p for p, h in zip(picked, here, strict=True) if h], dims[here]
    # Cut to Austria: only what crosses the border needs the work.
    edge = ~shapely.contains_properly(border, geoms)
    geoms[edge] = shapely.intersection(geoms[edge], border)
    # What a cut leaves of an area can be stray lines and points: only what has its own dimension is kept.
    parts, of = shapely.get_parts(geoms, return_index=True)
    sub, at = shapely.get_parts(parts, return_index=True)
    of = of[at]
    ok = (shapely.get_dimensions(sub) == dims[of]) & ~shapely.is_empty(sub)
    geoms, picked = sub[ok], [picked[i] for i in of[ok]]
    if not len(geoms):
        return None
    if layer.point:
        kept = one_each(geoms, picked)
        geoms, picked = shapely.point_on_surface(geoms[kept]), [picked[i] for i in kept]
    to_merc = Transformer.from_crs(LAMBERT, MERCATOR, always_xy=True)
    geoms = shapely.transform(geoms, lambda c: np.column_stack(to_merc.transform(c[:, 0], c[:, 1])))
    return Features(layer, geoms, [p for _, p in picked], np.array([z for z, _ in picked]))


def make(name: str, zoom: int, bounds: tuple[float, ...]) -> list[tuple[int, bytes, dict[str, int]]]:
    """One zoom's tiles, in a process of its own."""
    border = shapely.from_wkb(pyogrio.raw.read(CACHE / "KM250" / f"{LAND.table}.shp", columns=[], force_2d=True)[2][0])
    shapely.prepare(border)
    lines = pyogrio.raw.read(CACHE / "KM250" / "WASSER_L.shp", columns=["NAME"], read_geometry=False)[3][0]
    rivers = {plain(n) for n in lines.tolist() if n}
    layers = [x for x in SETS[name][1]]
    features = [read("KM250", LAND, border, set()), *(read(name, x, border, rivers) for x in layers)]
    return cut([f for f in features if f], mercantile.tiles(*bounds, zooms=[zoom]))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--bbox", nargs=4, type=float, metavar=("WEST", "SOUTH", "EAST", "NORTH"), default=AUSTRIA)
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args()
    for name in SETS:
        fetch(name)
    tiles = []
    with ProcessPoolExecutor(4, multiprocessing.get_context("spawn")) as pool:
        jobs = {z: pool.submit(make, name, z, args.bbox) for name, (zooms, _) in SETS.items() for z in reversed(zooms)}
        for z, job in sorted(jobs.items()):
            made = job.result()
            tiles += [t[:2] for t in made]
            sizes = [len(t[1]) for t in made]
            print(f"zoom {z}: {len(made)} tiles, {sum(sizes) / 1e6:.1f} MB, the biggest {max(sizes) / 1e3:.0f} kB")
    zooms = [z for r, _ in SETS.values() for z in r]
    write(args.out, sorted(tiles, key=lambda t: t[0]), args.bbox, ABOUT, min(zooms), max(zooms))
    print(f"{args.out}: {len(tiles)} tiles, {args.out.stat().st_size / 1e6:.0f} MB")


if __name__ == "__main__":
    main()
