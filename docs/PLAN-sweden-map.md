# Plan: our own topo map of Sweden, from Lantmäteriet's data

Lantmäteriet's free topo tiles (topowebb) close on 2026-12-31, and the live tiles that stay cost money. Its map data is
free, so we draw the map ourselves, as Italy's (`docs/PLAN-italy-map.md`).

## Status

- 2026-12-21: the user ordered and downloaded the data. **A trial is in the app**: Kebnekaise, Abisko and Riksgränsen
  (six blocks). Only in the local bucket.
- Next: all of Sweden, when the user says so. The release note comes with it.

## The source

Topografi 10 Nedladdning, vektor: the data of the 1:10,000 map.

- **Licence:** CC BY 4.0, credit Lantmäteriet. Free, ordered with a free Geotorget account, for the whole country as
  GeoPackage: 11 GB zipped, about 30 GB of it used unpacked. Not live: a new order brings newer data.
- **Contents:** contour lines every 5 m, already marked where they cross a glacier; glaciers, bogs, forest by kind;
  paths, marked summer and winter trails, roads, rail, lifts, power lines; buildings, rest cabins, shelters, emergency
  phones, fords; names with the size, corner and turn they have on Lantmäteriet's own map.
- **Not in it:** scree and rock, and what a terrain name names (summit, valley or slope): all are "terrain".
- **Left out by us:** reindeer herding trails and fences, military areas, nature reserves, benchmarks by the roads.

## The map

`pipeline/packs/build_lantmateriet_map.py` makes `lantmateriet-topo.pmtiles` (zooms 8–14), one block per zoom 8 tile.
The app draws it with the same drawing as Italy's (`apps/app/src/map/vector/topo.ts`).

- Contour lines: every 100 m from zoom 11, 25 m from 13, 5 m from 14.5. Blue on glaciers.
- Marked trails are red dashes; winter trails are purple with crosses, as they are marked on the ground.
- Names keep Lantmäteriet's own placing. Checked against its picture map at Kebnekaise.
- The trial: 25,493 tiles, 0.13 GB, 1.5 minutes. Blocks elsewhere: Stockholm 59 MB, Dalarna 44 MB, Skåne 22 MB. All of
  Sweden is then about 3 to 4 GB and an hour or so (an estimate).

## Terrain

Sweden's 3D terrain, relief and slope angles still come from AWS's tiles, which fit badly and have a visible fault, a
false wall up to 41 m high running north–south east of Kebnekaise. Mapterhorn (`docs/PLAN-terrain.md`), against
Lantmäteriet's contour lines (half of the points within, m): Kebnekaise 16.1 → 2.1, at the fault 16.6 → 0.3, Nallo
4.2 → 0.3, Tjäktja 8.9 → 0.2, Abisko 1.6 → 0.2. Adding Sweden to `packages/core/src/terrains/mapterhorn.ts` would do it.

## Decisions

- A. **From Topografi 10**, not the 1:50,000 (the user, 2026-12-21).
- B. **All of Sweden**: waits for the user.
- C. **Mapterhorn's terrain in Sweden**: waits for the user.
- D. **Offline packs** hold pictures, so our map can't be in them until they take vector tiles (Italy's decision E). Until
  then an area in Sweden has no map offline: OpenTopoMap may not be kept, and Kartverket's tiles are empty there. The
  app doesn't say so before the download, because it counts those empty tiles as a map. It was so before this map too.
