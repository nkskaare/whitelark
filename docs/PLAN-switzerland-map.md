# Plan: a vector map of Switzerland

The user, 2026-12-28: build vector maps for Switzerland too, use laser-scanned terrain, and take the paper map as the yardstick for how
much a vector map should show. Step 6 of `PLAN-map-controls.md`.

## Status

- 2026-12-28: sources looked at, the builder (`pipeline/packs/build_swisstopo_map.py`) and the drawing written, and **one area built and
  held against the paper map: Zermatt and the Matterhorn**, 14 × 14 km. On this computer only. The app takes the set where it is, and shows swisstopo's own
  map until then.
- 2026-12-28: **the whole country built** (the user), on this computer only: 21 minutes, 1.28 GB, 20,937 tiles, the largest 0.52 MB
  (zoom 11). Looked at in the browser at the Eiger, Bern, the Bernina and zoomed out. swisstopo's own map now goes under our maps of its
  neighbours, as its 2 km past the border lay over them.
- Next, **to confirm first:** the upload to the live bucket.

## What was looked at (2026-12-28)

All of it is swisstopo's open government data: free for any use, with the credit "© swisstopo".

| Data                            | Size              | What it has                                                                                                       |
| ------------------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Vector tiles, base** (used)   | 1.0 GB            | Everything but the rock: contour lines every 10 m, trails with their grade, names with their place and importance |
| **Vector tiles, relief** (used) | 1.5 GB            | **The national map's drawn rock, stroke by stroke**, and its scree in grades of density                           |
| swissTLM3D                      | 2.9 GB as FileGDB | The landscape model behind them; no contour lines and no drawing                                                  |
| National map, pictures          | from the server   | The paper map; stays as the choice under Paper, and in offline packs                                              |

The tiles go to zoom 14 and cover Switzerland and Liechtenstein, cut and simplified for each zoom by swisstopo. So the builder goes through them
tile by tile, renames things to what the app draws, and cuts them at the border.

## Rock and scree: does the data say more?

**Yes, and better than anywhere else we have looked.** The rock isn't only an area here: it is the drawing. Each stroke is a shape, black on
land and blue on ice, from zoom 9. The scree has areas in grades (`weight`), which the app dots more or less closely. Both could serve
our own rock drawing (`PLAN-rock.md`), as where rock is and as a model to be measured against. In Switzerland itself there is no
need for one: swisstopo's is there.

## Laser-scanned terrain

**The app has it already.** Its 3D terrain, slopes and shading come from Mapterhorn, which is made from swissALTI3D (swisstopo's
0.5 m model). Checked against swissALTI3D's own files at six places, half of the points are within:

| Place      | At zoom 14 | At zoom 15 |
| ---------- | ---------- | ---------- |
| Matterhorn | 0.91 m     | 0.47 m     |
| Eiger      | 0.92 m     | 0.45 m     |
| Säntis     | 0.63 m     | 0.34 m     |
| Chasseral  | 0.19 m     | 0.09 m     |
| Davos      | 0.07 m     | 0.03 m     |
| Lugano     | 0.02 m     | 0.02 m     |

The difference halves with each zoom on steep ground, so it is the size of the cells, not another source. swisstopo scans up to about 2000 m;
higher up its model is mostly from aerial photos.

## Beside the paper map

Held against it near Zermatt at zooms 12 to 15, by eye. **There:** the rock and scree, contour lines that turn from brown to dark on them and
blue on ice, names of fields and slopes, spot heights, lakes' heights, huts, lifts, barriers. **Otherwise on purpose:** marked trails are red dashes, as
on all our maps, and lifts are black. **Missing or different:**

- The letters: the paper map spaces and bends its names along the ground. Ours are straight.
- Lift lines have no masts, and power lines are thin.
- Weight: a zoom 11 or 12 tile with much rock is up to about 0.3 MB. The rock starts at zoom 11 for that reason.

## Decisions

- A. swisstopo's vector tiles are the source, not swissTLM3D: they have the rock drawing and the contour lines, and are the smaller download.
- B. The rock is swisstopo's, unchanged. Nothing is worked out from the terrain.
- C. The 2.5 GB download and the build of the whole country (the user, 2026-12-28).
