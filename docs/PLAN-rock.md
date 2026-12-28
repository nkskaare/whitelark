# Plan: drawn rock from LiDAR

Paper maps draw rock by hand: faces, ridges, gullies. Our own vector maps have none, because almost no agency gives that drawing
away (swisstopo does, and BEV for a few sheets). This tries to make one from laser-scanned terrain, in the Swiss manner, as a layer of its own over our topo maps.

## Status

- 2026-12-22: **a trial built** (the user): 8 × 10 km round Pointe Percée in the Aravis. On this computer only: the tile
  set is in the local bucket, not the live one. Off by default; the switch "Drawn rock (trial)" is under the base maps
  where there is some in view.
- 2026-12-22: **redrawn after the ETH thesis**. The first version had strokes down the slope, after Kyncl & Lysák (2024).
- 2026-12-22: **the switch shows on a development server only** (the user), until the tiles are on the live bucket.
- 2026-12-22: **half the size**, and the builder takes a whole department (the user).
- 2026-12-22: **Haute-Savoie built**, on this computer only, and rock kept to the agency's bare ground, off its glaciers.
- 2026-12-22: **two small areas in Jotunheimen**, over our own map of Norway (the user), on this computer only.

- 2026-12-28: **Austria can be drawn**: BEV's 1 m heights, on the bare ground of its Land Cover. Two small areas, Kalkkögel and Reißkofel, on this
  computer only (`PLAN-austria.md`, "Rock and scree"). In Switzerland swisstopo gives its own rock drawing away, so none is needed there
  (`PLAN-switzerland-map.md`).

- 2026-12-28: **measured against swisstopo's rock and redrawn after it** (the user): "Compared with swisstopo" below. The first
  redrawing had too many strokes down the slope, on top of each other (the user), so it was **drawn anew by swisstopo's own written rules**. The
  tiles hold shapes now, not lines: Kalkkögel and Reißkofel are redrawn, and **the French and Norwegian areas don't show until they
  are built again**.
- 2026-12-28: BEV's own rock lay under ours at the Reißkofel, two drawings at once. It gives way now where ours is on.

## How it works

`pipeline/packs/build_rock.py`: our own code from the text of Roman Geisthövel's thesis, "Automatic Swiss style rock
depiction" (ETH Zürich 2017, https://doi.org/10.3929/ethz-b-000201368).

1. **Generalise:** heights smoothed along the fall line, which straightens faces and sharpens ridges and gullies.
2. **Skeleton:** the edges between light and shade, in two hillshades, one from the north-west and one from the side. Of
   two edges that lie together, the straighter stays.
3. **Tones:** each skeleton line gets a light side and a dark side, agreed with its neighbours; the faces between are
   filled in smoothly from them.
4. **Skeleton strokes:** clear gullies thick, ridges thin, and a line where the ground breaks off into a face.
5. **Elements:** the rest is split into small faces of about 40 m, each with one direction, one tone and one kind of stroke.
6. **Fill:** strokes along the slope on most rock. Faces over about 47°, or steeper than around them, get short lines along the slope (20 to 56 m,
   in rows 26 m apart) with strokes that hang from them and end short of the next. Thicker and closer in the shade.
   The 100 m contour lines are drawn as ink among them, a rock stroke thick, with a little white around and strokes hanging from them.
7. **No stroke crosses another:** each claims the room around it, and later ones stop there.

Steps 4 to 7 follow swisstopo's rules as its own cartographer wrote them down with ETH: Jenny, Gilgen, Geisthövel, Marston and Hurni,
"Design Principles for Swiss-style Rock Drawing" (The Cartographic Journal, 2014). What we took from it: strokes don't cross;
their direction says how steep it is (along the slope where one can walk, down it where one must climb); hanging strokes are joined to the line above;
7 strokes to 2 mm on the map, fewer in the light and more in the shade; rock is a patchwork of small faces. The thesis itself could not be opened again
on 2026-12-28 (ETH's archive turns automatic readers away), so steps 1 to 3 are as read on 22 December.

The app draws it (`apps/app/src/map/vector/rock.ts`) over the base map and under the relief shading; the areas are in
`packages/core/src/rock.ts`. Not in offline packs.

### Where it differs from the thesis

- **Rock mask:** the thesis is given one. Ours is steep ground (over 38° that holds some over 47°) that lies on **bare ground
  in the mapping agency's own data**: IGN's OCS GE (CS1.2.1, rock and scree in one, the light grey on our France map),
  widened by 10 m, less its glaciers. The masks are a list in `pipeline/packs/rock_masks.py`, used only when the tiles are
  cut: change one, run the builder again, and nothing is drawn anew. The list is the same for every country and names no
  agency: the areas come from `pipeline/packs/sources/`, a file per agency (decision G).
- **Lines with hanging strokes** are not wherever it is over 35° (nearly all of our mask is), but from about 47°, sooner where it
  is steeper than around it.
- **Even tones within a face** come from plain spreading that stops at skeleton lines, not from "rotational LIC".
- **Vectors:** zooms 13 and 14 each have a drawing of their own, kept as shapes, so that strokes can swell and taper. Closer in,
  zoom 14's grows with the ground, as swisstopo's does.

## Compared with swisstopo (2026-12-28)

swisstopo gives its map's rock away stroke by stroke (`PLAN-switzerland-map.md`), and the 0.5 m heights under it. So we can draw
the same ground and compare. `pipeline/packs/compare_rock.py` does it for six patches of 4 × 4 km (Salbitschijen, Säntis, Eiger,
Zermatt, Churfirsten, Engadin), in numbers and as pictures side by side. At zoom 14, means of the six:

| On rock, away from the 100 m contour lines | swisstopo  | Ours now   |
| ------------------------------------------ | ---------- | ---------- |
| Ink (share of the ground), by slope        | 32 to 37 % | 30 to 34 % |
| Ink in the shade, in the sun               | 43, 26 %   | 38, 24 %   |
| Metres between lines                       | 9 to 11    | 11 to 12   |
| Strokes that run downhill, by slope        | 36 to 51 % | 26 to 43 % |
| Lines along the slope in runs over 50 m    | 13 %       | 9 %        |
| Tangles (four strokes or more) a km        | 4.5        | 1.0        |

(swisstopo's tangles are strokes that join on purpose, at the corners of faces.)

- **What the averages hid:** the first redrawing came close in all of these but the last, which wasn't counted, and still looked wrong. Now strokes that meet four at a
  time are counted too, and the pictures lay ours over theirs.
- **Still different:** our strokes are further apart and more regular than a hand's. A mapmaker picks out what matters on a face, joins its lines and
  leaves white where the light falls; ours fills every face alike. swisstopo also draws gentle rock, boulders and karst that we leave
  out, and we draw some steep grass (no bare ground was used in this comparison).
- **File size** (measured before the contour lines were drawn; the Reißkofel's file is 6 % larger since), the rock alone at zoom 14, packed: ours is 536 kB where swisstopo's is 904 kB (11 tiles inside the six patches; swisstopo also
  draws gentle rock there). At the Reißkofel ours is 393 kB and BEV's 180 kB: a coarser drawing, for 1:50 000.
- **Its long lines are contour lines** (seen by the user, 2026-12-28): swisstopo's rock holds the 100 m contour lines as ink, merged with the strokes. Of
  its lines along the slope over 100 m long, 84 % lie within 10 m of height of one (chance: 20 %); of those of 10 to 25 m, 13 to 19 %.
  We had taken them for ledges and drew long lines at any height, which read as false contour lines. Now ours are short, and the comparison leaves out 7 m to each side of each contour line.
- **Dark contour lines on rock** (chosen by the user, 2026-12-28), as swisstopo's paper map has them. They lie in the rock's own tiles, from the same
  heights as the strokes, so no country's map is built again and they come and go with the rock. The map's own brown line stays under them: on steep
  rock in Austria it lies 4 m to the side in the middle, over 11 m for a tenth (BEV's are from its 1:50 000 map). It is faint beside the ink. If it
  disturbs somewhere, the other way is to mark rock in the country's own tiles, as Switzerland's are (`stone`).

**Where the rock is.** swisstopo's rock is the truth the plan below asked for:

- **Steepness finds two thirds of it.** 32 % of swisstopo's rock is flatter than 42°. Among its rock and scree (no grass), ground over
  42° is rock in 90 % of the cases and holds 66 % of the rock; over 38°, 86 and 74 %; over 34°, 77 and 81 %.
- **Roughness hardly helps.** Tried at four scales with how much the slope and its direction change, each patch judged by a rule
  learned on the other five. The overlap with swisstopo's rock was 41 to 71 %, against 42 to 67 % for "over 42°" alone. So
  step 2 of "Next" is not worth building: what tells rock from grass has to come from the agency's bare ground, or from photos.

## What was measured (2026-12-22)

- **Size:** 10.2 MB for the area, three quarters of it zoom 16 (7.5 MB; zoom 15 2.0, 14 0.6, 13 0.1). The largest tile is 78 kB (zoom 16), the typical one 10 to 13 kB. About 21 of the
  140 km² read are drawn.
- **Made smaller the same day: about 4.7 MB**, 54 % less (4.2 MB measured before the taper below came back, which four
  sheets put at 12 % more). Most of the bytes were strokes cut into tiny pieces, one for each change of thickness: 1.7
  million, of little over two points each. What was done, and what it cost to look at:
  - A thickness holds for at least 5 cells (about 6 pixels), and a tile's strokes of one thickness are one shape: about
    half the size. The thin ends of strokes are blunter close up. The strokes that hang down a wall lost their taper
    altogether, so they may change every 2 cells.
  - Positions to half a pixel, bends under 0.3 pixel and strokes under 2 pixels left out, strokes written in an order with
    short steps between them, and packed with zopfli: another fifth off, nothing to see at zoom 16 and hardly at 18.
  - A pixel's precision would save about 12 points more, but strokes straighten and kink when zoomed in: not done.
  - Leaving out zoom 16 would save three quarters, and the finest drawing with it: not done.
- **Time:** about 4 minutes to fetch the heights (0.5 GB, kept in `cache/rock/`), under 4 minutes to draw.
- **With steepness as the only mask, steep grass and woods were drawn as rock** (before "The masks" below). On six sheets round the summit about 15 % of
  the faces had plants on them (25 % between 42° and 47°, 5 % over 65°), by IGN's infrared photo; lower down, more.
- **Laid over the orthophoto** at Pointe Percée (by eye): gullies, ridges and cliff edges lie where the photo has them. The
  clearest fault is the flank below the ridge from Pointe Percée to Col des Verts, on its south-east side: steep grass drawn as densely as the walls.

### The masks (2026-12-22)

On the trial area, of the 20 km² that steepness alone calls rock:

| Steepness | On bare ground | In woods | Other, mostly grass |
| --------- | -------------- | -------- | ------------------- |
| 42–47°    | 32 %           | 38 %     | 29 %                |
| 47–52°    | 39 %           | 34 %     | 27 %                |
| 52–58°    | 46 %           | 31 %     | 23 %                |
| 58–65°    | 58 %           | 26 %     | 17 %                |
| over 65°  | 74 %           | 15 %     | 11 %                |

43 % in all, 54 % with the 10 m margin. Laid over the orthophoto in two places (by eye), what is left follows the rock one
sees, thin bands too; what goes is grass and woods, and a few thin bands. Ground over 58° that isn't bare is mostly trees:
taken in, it would add 1.7 km².

**Haute-Savoie:** 44 MB with the masks, 142 without (zoom 16 33 MB, 15 8.4, 14 2.2, 13 0.6; the largest tile 47 kB). Making the
tiles takes 5 minutes, from strokes that took about 1.5 hours to fetch and draw (956 sheets, 15 GB of heights, since deleted).

What the masks can't do: tell steep scree from rock, or show rock laid bare since IGN mapped the ice.

### Jotunheimen (2026-12-22)

Two boxes from Kartverket's 1 m heights, without N50's glaciers and forest.

| Area         | About     | Tiles  | Fetched and drawn in |
| ------------ | --------- | ------ | -------------------- |
| Galdhøpiggen | 11 × 8 km | 2.8 MB | under 4 minutes      |
| Hurrungane   | 10 × 8 km | 5.1 MB | under 4 minutes      |

- **Hurrungane suits it best:** ridges, gullies and walls read as on a drawn map, at zooms 13 to 15.
- **Galdhøpiggen is thinner:** its rock is in narrow bands along the ridges. Dark outcrops that aren't steep get nothing: rock is
  only looked for over 42°, and Norway has much rounded rock below that.
- **Ice stays clean**, and the rock between the glaciers is kept.
- **Forest is left out** (decision H, N50's `Skog`): it takes 3 % of the strokes round Galdhøpiggen and 2 % in Hurrungane, all on
  valley sides. Above the woods some strokes lie on heather and grass between crags. Lower mountains weren't tried.
- **Not used yet: NIBIO's AR50** (open, NLOD, the whole country, for 1:20 000 to 1:100 000) grades the open mountain by plant
  cover. Its barest class (`vegetasjonsdekke` 51) is bare rock and boulder fields together, so it can rule out green ground but not
  tell rock from boulders. It and the next class (52) hold 97 % of the strokes round Galdhøpiggen and 93 % in Hurrungane.
- NGU's map of loose ground (moraine, scree, bare rock) is only at 1:100 000 to 1:500 000 here: too coarse.
- N50's glaciers are read out of the county's archive on the server, without downloading all of it (half a GB): 20 seconds.

## What it is not

It says "steep here, lying this way". Nobody looked at the rock, and it is not a judgement of a slope. Overhangs are lost,
as in any height model.

## Decisions

- A. The rule in AGENTS.md is that nothing is traced from pictures or worked out from the terrain. This is a **trial of an
  exception** (the user, 2026-12-22): from measured 1 m heights, in a layer of its own, never mixed into an agency's map.
- B. **Only over the topo maps we draw ourselves** (the user, 2026-12-22), not over imagery or the agencies' own maps.
  On a development server it can be laid over imagery too, to check it against the photo.
- C. **LiDAR only for now**, no infrared photo (the user, 2026-12-22): follow the thesis first.
- D. **Kept as a trial, improved later** (the user, 2026-12-22): the thesis's method on LiDAR came first; infrared,
  satellite images or other ways may come in for the next round.
- E. **Only on the agency's bare ground, and not on its glaciers** (the user, 2026-12-22). Cliffs hidden among trees are lost;
  they matter less. A country without such data has steepness alone until we find some.
- F. To decide after that round: whether it goes live, and for which areas.
- G. **What an agency has mapped is asked for through one interface** (the user, 2026-12-22): a feature (outline, bare ground,
  glacier) and a region (`FR-74`) in, areas out, in `pipeline/packs/sources/`. In Python beside the builders, not in
  `packages/adapters`: the areas come as archives of GIS files that only a build reads, and the map builders read the same
  ones.
- H. **In Norway, on any steep ground that is not glacier or forest** (the user, 2026-12-22): above the woods that is mostly rock
  and heather, with little grass, and Kartverket's maps don't mark rock at all. Forest is a mask in every country whose source has it.

## Next: a better rock mask

The drawing works; the weak part is knowing where there is rock. Step 3 is done for France
and took out most of the fault; the others are neither built nor tested, except that infrared was used once to measure it. In this order, stopping when the result is good enough:

1. **Something to measure against:** done with swisstopo's rock, above. For France, the plan was: mark rock, grass, woods and loose ground by hand on IGN's orthophoto, on a few sheets:
   the summit walls, the grassy flank by Col des Verts, the bare ground above Lanchéron, and some woods lower down. For each
   step, count how much grass is drawn as rock and how much rock is lost. Losing a cliff is the worse fault.
2. **Roughness, from the same LiDAR:** tried 2026-12-28, hardly helps (above). The thought was: rock should be broken at a few metres where grass is smooth. Costs no new data and
   works wherever we have 1 m heights. May fail on smooth slabs and on tussocks or terraced grass.
3. **Rock areas the agency has mapped:** done for France, see "The masks". Other countries: look for the like in their data.
4. **Infrared aerial photos** (IGN's for France): plants stand out clearly. Takes out grass and woods, but not bare loose
   ground, and shade in steep faces misleads. Each country needs its own open source.
5. **Satellite images** (Sentinel-2: open, the same everywhere, 10 m cells): too coarse for a cliff's edge, but could tell
   a green flank from a bare one where there are no infrared photos. Pictures from several dates help with snow and shade.
6. **A trained model** on photo and heights together, only if the simple rules fall short: it needs marked examples, more
   computing and a check in each new country.

Photos would only decide where rock may be drawn. The strokes themselves stay measured from the heights.

## Later: a model that draws (the user's idea, 2026-12-28)

Rules bring us this far; the choices a mapmaker makes are hard to write down. swisstopo's open data is a rare training set for them: every
stroke of the national map's rock, and the 0.5 m heights under it, for the whole of Switzerland. Not started. To settle first:

- **What it would make (a proposal):** not the strokes themselves, but what our rules are weak at. From the heights (1 m, with slope and hillshade), for
  each place: is there rock, is there a skeleton line, which way do the strokes run, how dark is it, and do they hang or lie along the slope. Our code
  then draws the strokes from that, clean and never crossing. All five can be read out of swisstopo's shapes by code, so nothing is marked by hand.
- **Kind of model:** a U-Net (a network from picture to picture), small enough for one graphics card: some 10 to 30 million weights, squares of
  512 × 512 m, turned heights only together with the light (the light always comes from the north-west).
- **Only if that still looks mechanical:** a second network that draws the ink as a picture (a diffusion model steered by the first one's maps), traced to
  shapes afterwards. Closer to a hand, but it can invent, smudge and leave seams between squares, and is several times the work.
- **What to expect:** the first is ordinary work with known methods; the training pairs and the judging are most of it. The second is research.
- **Judging it:** on whole regions it has not seen, with `compare_rock.py`, and by eye.
- **Contour lines first out:** the 100 m ones are ink in swisstopo's rock. Left in, a model learns to draw them as rock.
- **Where the strokes and the ground don't match:** mapmakers move rock by up to 0.3 mm (7 m) and draw it as seen from the ground.
- **Licence:** swisstopo's data is free to use with its name on it. Check that this covers a model trained on it, and credit it.
- **Truth:** a drawn stroke must still say "steep here". A model can invent; the measured slope should have the last word.

## Later

- Italy (the user, 2026-12-22): `sources/igmi.py` answers bare ground and glaciers by province (`IT-SO`). Rock and scree are
  taken together, as Aosta Valley doesn't tell them apart. **Heights, looked for 2026-12-22:** no open 1 m model covers the
  Italian Alps, and no service gives one there by the box, as `Heights` wants. By province:

  | Where                      | Finest open heights in the mountains         | Licence                                  | How                                                      |
  | -------------------------- | -------------------------------------------- | ---------------------------------------- | -------------------------------------------------------- |
  | Trentino                   | **0.5 m**, 6,300 km² of sheets               | CC BY 4.0 (not seen on an official page) | A file per 500 m sheet, 8 MB as text                     |
  | South Tyrol                | 2.5 m, whole province; 0.5 m valleys only    | CC0                                      | By the box (WCS), as GeoTIFF                             |
  | Aosta Valley               | 2 m, whole region, scanned 2005 and 2008     | CC BY 4.0 (not seen on an official page) | Download page, not tried                                 |
  | Friuli Venezia Giulia      | 1 m, 2006 to 2010, coverage not checked      | IODL 2.0 (from others)                   | A zip per map sheet, not tried                           |
  | Piedmont, Lombardy, Veneto | 1 m from the state, rivers and slides mostly | CC BY 4.0 (from others)                  | On request; its box service (WCS) answered with an error |

  Tried ourselves: Trentino's sheets at Cima Tosa, Presanella and Marmolada are full; South Tyrol's 0.5 m model is empty at
  the Ortler and the Rosengarten, its 2.5 m one full. **So a first try fits Trentino best.** It needs `Heights` to take a
  source of files as well as a service, and its licence confirmed.
- Scree, which the Swiss maps draw as dots: also the right sign for the bare loose ground now drawn as rock.
- Norway: a lower limit than 42° where the ground is broken, for its rounded rock (roughness doesn't find it, see above). A try in lower, greener
  mountains.
- Before going live: build time and size for a whole massif, the upload to the live bucket, and offline packs.
