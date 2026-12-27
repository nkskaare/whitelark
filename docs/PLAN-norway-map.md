# Plan: our own topo map of Norway, from Kartverket's data

Norway's map is Kartverket's own tiles (`packages/core/src/maps/norway/kartverket.ts`). They are good, but they are
pictures: soft between zooms, with fixed colours and names. Kartverket's map has no drawn rock or scree, so, unlike in
the Alps, a drawing of our own from its open data need not lack anything its paper map has (the user, 2026-12-22).

## Status

- 2026-12-22: sources checked; the user asked for a trial.
- 2026-12-22: **the trial of Jotunheimen is built** and in the app as a map of its own, only in the local bucket.
- 2026-12-22: the user asked for a plan for **all of Norway** ("All of Norway", below). Measured, and the
  user said yes to 25 GB. They asked about 1, 4 or 8 m terrain, so it was tested against the 1 m: 4 m, which makes it 84 GB.
  The user chose 4 m, in batches.
- 2026-12-22: the user said to **build all of Norway**. **It is built and checked** (steps 4 to 6): 4.72 GB, 611,658
  tiles, the largest 131 kB, seen in the app at the places of step 7. Not in Auto: that waits for the
  user (decision G).
- 2026-12-22: **in the live bucket** (the user said yes). The live Worker serves it once a version that knows the map is deployed.
- 2026-12-27: **in Auto: the map of Norway in the app** (G). whitelark.app shows it once its Worker is deployed: until then it answers
  404 for the set, and Kartverket's tiles show.

## The sources

All from Kartverket, no account needed. Checked 2026-12-22 on the real data of Lom.

| Source                              | What we take                                                                                                          | Size                                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| **N50 Kartdata** (1:50,000, weekly) | glaciers, forest, bogs, water, roads, paths marked or not, huts, buildings, park borders, heights, names where placed | Norway 4.1 GB, a municipality 6–28 MB                                                   |
| **DTM1** (1 m terrain model, grid)  | contour lines of our own, up close                                                                                    | 2,033 squares of 15 km, 1.64 TB; its 4 m copies about 79 GB, its 8 m copies about 20 GB |
| **Tur- og friluftsruter**           | marked winter routes and ski tracks                                                                                   | Norway 59 MB                                                                            |
| **N250, N500, N1000**               | zoomed out                                                                                                            | N250: 305 MB                                                                            |

- **Licence:** CC BY 4.0 on each catalogue page. DTM1's own feed names NLOD instead: both allow this, with credit.
- **Contour lines:** N50 has them every 20 m. The finer ones (FKB, N5, N20) are not open ("Norge digitalt begrenset"),
  so we make ours from DTM1, which is made from laser scans.
- **Rock and scree:** in none of them. NGU's soil maps have bare rock and landslide deposits, but around Galdhøpiggen
  only in the regional set, made for 1:250,000: too coarse. Left out, as on Kartverket's map.
- **Kartverket's own vector tiles** (a pilot on GitHub, `kartverket.vectortiles`): its addresses answer 404 now.

## The trial

As it was; the builder makes all of Norway now (step 4). `pipeline/packs/build_kartverket_map.py` makes `kartverket-n50.pmtiles`: Jotunheimen around Galdhøpiggen, on six squares
of terrain (45 by 30 km), zooms 11–14. The app draws it as Italy's (`apps/app/src/map/vector/topo.ts`) in Kartverket's
colours (`papers.ts`). It is a map of its own in the picker, **not in Auto**; Kartverket's tiles lie under it, so they
show around it.

- Contour lines: N50's to zoom 12; from 13 ours, every 20 m, then 10 m and 5 m.
- Zoomed out, higher ground is browner, as on Kartverket's map.

### What it showed

- **Size and time:** 510 tiles, 7.7 MB for about 28 by 19 km, the largest 66 kB. 0.34 GB downloaded; built in under a minute.
- **It fits Kartverket's map:** at the trial's edge roads, lakes and the park border run straight on into its tiles.
- **The terrain fits N50** (Lom): half of the trigonometric points lie within 1.1 m of it, half of N50's contour lines
  within 2.0 m on land and 3.4 m on glaciers (measured in different years, and glaciers shrink).
- **Better than Kartverket's tiles:** close in they stop showing the Storjuvbrean and Styggebrean glaciers as ice, and their names
  become very small. Ours keeps both.
- **Zoomed out** Kartverket tints the ground by height; in the app that is gone from about zoom 11.3, so ours fades there
  too, and the trial (from zoom 11) hardly shows it.
- **Faint light lines** along tile edges are the app's hill shading, not this map: they go when the shading is off.
- **Not in ours:** road numbers and names, bridges, lake heights (N50 has numbers, bridges and heights), fences and property
  borders (N50 has only reindeer fences).
- **Contour lines put right after the trial** (2026-12-22): they lay 1.5 m too far south and east (the files' coarse copies
  take one of the 1 m heights for each cell, not their mean), and were smoothed so much that cliffs smeared out.
- **Glacier edges** are N50's, the contour lines DTM1's, so close in a line can turn blue a little off the ice's true edge.

## Decisions

- A. **Contour lines from the terrain model** (the user, 2026-12-22). Not the same as cliffs worked out from terrain,
  which we dropped: a contour line is only what the model measures.
- B. **Kartverket's look** (the user, 2026-12-22).
- C. **All of Norway** is planned (the user, 2026-12-22). Built the same day.
- D. **Offline packs** hold pictures, so they keep Kartverket's tiles either way.
- E. **Contour lines from the 4 m copies, lightly smoothed** (the user, 2026-12-22): between detailed and smooth. 2 m was
  looked at too: a little sharper on cliffs, tiles 8 to 16 % heavier, nearly four times the download.
- H. **In batches, so that little disk is needed** (the user, 2026-12-22): the terrain is never on disk (step 4).
- I. **The 3D terrain is not this plan's.** Norway moves to Mapterhorn, which has Kartverket's 1 m laser scans, in a change of
  its own (`docs/PLAN-lidar.md`), on `main` and under this branch since 2026-12-22.
- F. **N250, N500 and N1000 zoomed out** (the user, 2026-12-22), as Sweden's, so that the map is ours at every zoom.
- G. **In Auto, above Kartverket's map** (the user, 2026-12-27). Kartverket's own map shows on Svalbard and Jan Mayen, where our tile
  set is missing, and in offline packs.

## All of Norway

### What it takes

| What                | How much                                                                      | From                                               |
| ------------------- | ----------------------------------------------------------------------------- | -------------------------------------------------- |
| Download            | **about 84 GB**: terrain 79, N50 4.1, N250/N500/N1000 0.4, winter routes 0.06 | the servers' lists; terrain from 36 files' headers |
| Disk while building | about 6 GB of contour lines, N50 unpacked (perhaps 10 GB) and the map         | 3 MB a square; N50 is a guess                      |
| Time                | about 4 to 5 hours: 1 to 2 to download, 3 to build with six at a time         | five samples and the trial; the least certain      |
| The file            | **3.5 to 5.5 GB**, about 420,000 tiles (Sweden: 3.32 GB, France: 4.61 GB)     | the samples' weight per km²                        |
| Storage             | 5 to 8 cents a month                                                          | R2's $0.015 per GB                                 |

What it took: 3.2 GB of contour lines kept, 10 GB for N50 while building, a file of 4.72 GB with 611,658 tiles, 2.4 hours
to read the terrain and 72 minutes to make the map from the lines with four at a time, beside other work.

The samples, one zoom 11 tile each (zooms 11–14):

| Landscape                  | kB per km² | Seconds to build |
| -------------------------- | ---------- | ---------------- |
| Farmland (Ringsaker)       | 4          | 8                |
| Forest (Nordmarka)         | 6          | 12               |
| Plateau (Kautokeino)       | 8          | 7                |
| High mountains (the trial) | 14         | about 25         |
| Fjord valleys (Voss)       | 17         | 34               |
| Coast mountains (Kvaløya)  | 20         | 13               |

**Which terrain:** contour lines against those of the 1 m heights (themselves smoothed by 2 m), on 2 by 2 km in three places.
Smoothed only as much as each needs. "Steep" is over 45°.

| Terrain                                 | Download | Lines move, 9 of 10 within | Height on steep ground, 9 of 10 within |
| --------------------------------------- | -------- | -------------------------- | -------------------------------------- |
| 1 m                                     | 1.64 TB  | (what we compare with)     |                                        |
| 2 m                                     | 300 GB   | 0.2–0.5 m                  | 0.4–0.8 m                              |
| **4 m**                                 | 79 GB    | 0.7–1.5 m                  | 1.2–2.7 m                              |
| 8 m                                     | 20 GB    | 1.7–3.1 m                  | 2.0–6.0 m                              |
| 8 m, as smoothed as the trial first was | 20 GB    | 2.2–4.7 m                  | 2.5–8.6 m                              |

At 8 m cliffs and gullies visibly smear out; at 4 m they look as at 1 m, but for the finest wrinkles. A pixel at zoom 16 is
about 0.6 m.

### The steps

1. **The trial's faults first, on the trial:** the contour lines and the map at phone size (both done).
2. **More from N50** (done 2026-12-22): railways, tunnels, bridges, dams, ferries, road numbers, lake heights, ski tracks, town
   names as towns, and signs for churches, stations, campsites, waterfalls, masts and airports. Tried on a second small
   trial, Voss, beside Kartverket's map: county roads are red and numbered there too, and so on ours. Not drawn: street
   names, house numbers, colours by a building's use. Added when the whole country showed they were missed: ski slopes, the
   closely built middle of cities, parks and sports grounds, industry and runways, quays and wind turbines.
3. **Zoomed out** (built 2026-12-22, `kartverket_overview.py`): N1000 for zooms 4–6, N500 for 7–8, N250 for 9–10, all of Norway,
   with height tints in the colours measured on Kartverket's tiles. Without what Kartverket also has there: the borders of
   the country and its counties, bogs, and the names of counties and parks.
4. **The builder for all of Norway.** (Written 2026-12-22, `build_kartverket_map.py`.) Each square is read into
   memory, made into lines (about 3 MB, kept) and dropped. It goes on where it stopped, and the map can be built again, with new N50
   data or new layers, without reading the terrain again. The tiles are made from the national N50 file, block by block (a
   zoom 10 tile), each block a file of its own, joined at the end.
5. **Build it**, check it, delete the downloads. (Done 2026-12-22.)
   - Every land tile is there; none over 500 kB.
   - Contour lines against N50's spot heights in every county, as in the trial.
6. **In the app** (done 2026-12-22): zooms 4–14, the outline from our own tiles (`border.py`), "(trial)" out of the name,
   release note.
7. **Compare with Kartverket's map**, side by side: Galdhøpiggen, Hemsedal, Lofoten, Lyngen, Hardangervidda, Oslo, Finnmarksvidda.
   Then decision G. (Uploaded to the live bucket 2026-12-22.)

### What building all of it showed

- **The terrain model lacks some small islands** far out, mostly off Helgeland and Salten, and a bit at Grense Jakobselv: it
  says 0 m there, or has no file. 680 of N50's 193,874 heights had no contour line near them. N50's own lines, every 20 m,
  are used there.
- **It goes on a little past the border**, so our lines and tints are cut at N50's border.
- **Heights:** against N50's contour lines in six squares from Voss to Finnmark the median difference is 0. Of 14,269 of N50's
  heights spread over the country, 97 to 98% have a contour line within 10 m of their own height; those further off lie on cliffs.

- **Names first:** a summit's height took the place of its name, even Galdhøpiggen's. In Norway's style names are placed before
  heights (`namesFirst` in `papers.ts`).
- **Helipads** are airports in N50, 74 of 196: they have a sign of their own.

### To watch

- **Offline packs in Norway must not lose their map.** Packs hold pictures. In Sweden, where our drawing replaced the
  pictures, an area has no map offline. Before ours goes into Auto: a pack made in Norway must still hold Kartverket's tiles.
- **Glaciers and new laser scans** differ by some years; the blue lines follow N50's glacier edge.
- **Svalbard** is not in N50's list of files: outside this map.
- **Keeping it fresh:** N50 changes weekly, the terrain rarely. Building again about once a year needs only N50 if the contour
  lines are kept: worth storing them apart (step 4).
