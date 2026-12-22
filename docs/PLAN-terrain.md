# Plan: terrain from more than one source

The heights behind the 3D terrain, the hillshade, the slope, aspect, sun and danger layers, routes and offline packs
came from one worldwide set (AWS's Terrarium tiles, 2017). Its quality differs: national 10 m data in Norway and
Austria, but the 25 m EU-DEM in Italy, Switzerland, France and Slovenia. EU-DEM rounds off ridges and walls, so contour
lines didn't fit the 3D terrain, and slopes read gentler than they are.

## Status

- 2026-12-21: **built**: a registry of terrain sources with areas, Mapterhorn in Italy, Switzerland and France, faded
  into the worldwide set along the other borders. Online and in packs made on the device.
- 2026-12-21: **Sweden too**, with its own topo map (`docs/PLAN-sweden-map.md`).
- 2026-12-21: **Austria too**, after comparing (below).
- 2026-12-22: **Norway too**, after comparing: `docs/PLAN-lidar.md`.

## What was measured (2026-12-21)

Half of IGMI's contour points (25 m lines) lie within this many metres of each terrain:

| Area            | EU-DEM (AWS) | Mapterhorn | TINITALY 10 m |
| --------------- | ------------ | ---------- | ------------- |
| Monte Rosa      | 13           | 1          | 4             |
| Bernina (Italy) | 12           | 1          | 5             |
| Civetta         | 20           | 3          | 3             |
| Marmolada       | 18           | 2          | 5             |
| Ortler          | 13           | 1          | 7             |
| Etna            | 6            | 1          | 2             |
| Gran Sasso      | 14           | 8          | 8             |
| Apuan Alps      | 17           | 24         | 24            |

Neither the contours nor any terrain is shifted sideways. In four z13 tiles (Civetta, Zermatt, Chamonix, Bernina) the
ground steeper than 30° went from 30–55 % to 35–62 %.

In Sweden, against Lantmäteriet's 5 m contour lines:

| Area                                       | EU-DEM (AWS) | Mapterhorn |
| ------------------------------------------ | ------------ | ---------- |
| Kebnekaise                                 | 16.1         | 2.1        |
| A false step in EU-DEM, east of Kebnekaise | 16.6         | 0.3        |
| Tjäktja                                    | 8.9          | 0.2        |
| Nallo                                      | 4.2          | 0.3        |
| Abisko                                     | 1.6          | 0.2        |

In Austria, against 160 of BEV's surveyed summits above 1500 m (landscape model, picked at random), the terrain's highest
point within 25 m, at zoom 14:

| Terrain    | Typically (median) | Nine in ten within |
| ---------- | ------------------ | ------------------ |
| AWS (10 m) | 1.6 m too low      | 4.3 m              |
| Mapterhorn | 0.4 m too low      | 2.5 m              |

Along the Finnish border EU-DEM also stands some 20–27 m too high (Haparanda, Muonio).

## How it works

- **One file per source** in `packages/core/src/terrains/` (as the base maps have): who makes it, its terms, its tiles,
  and the outlines it is used in. `index.ts` lists them, finest first; the last covers the world. `terrainParts(z, x, y)`
  says which make a tile. To give a country another terrain: add its outline to a source, or a source of its own.
- **Our tiles stay 256 px** Terrarium pictures, whatever a source's are. `apps/app/src/map/terrainFetch.ts` cuts a
  quarter out of a 512 px tile, enlarges a coarser one where the finest is missing, and blends.
- **Borders:** a source is used alone to 1 km outside its outlines, then fades out until 4 km. Two terrains never agree
  exactly, and a hard change would show in the slope layer as a steep line that isn't there.
- **A source that can't be reached** is left out and the next one stands in.

## Decisions

- A. Mapterhorn for **Italy, Switzerland, France**, **Sweden** and **Austria** (the user, 2026-12-21), and **Norway**
  (the user, 2026-12-22).
- B. **Mapterhorn's own server**, not a copy of ours: free, no key, no rate limit, offline use allowed (their FAQ). If
  that changes, their PMTiles files can be cut to our areas and hosted as a tile set.

## Not done

- **Sweden's outline** is coarse (1.5 km, no small skerries): right at the border, and on islands far out, some of the
  old terrain can be mixed in.
- **Central and southern Italy** have only TINITALY's 10 m behind Mapterhorn: poor in the Apuan Alps and at Gran Sasso,
  where seams between its map sheets show as thin lines in the slope layer.
  At Corno Grande's rock walls neither side is right: at 63 surveyed heights where the terrain and IGMI's contours are
  more than 40 m apart, both are off by 50–60 m (half of them more). No better open data was found there.
- **Slovenia** still has EU-DEM; Mapterhorn has fine terrain there. It needs an outline.
- **The wind model** (`services/wind`) still reads AWS's tiles: it needs a WebP decoder in Node, and its cells are
  coarser than the difference matters for.
- **Packs** keep terrain to zoom 12 (about 26 m a pixel in the Alps), chosen when the terrain was 30 m. Zoom 13 would
  hold more of Mapterhorn's detail at about four times the terrain's size.
