# Plan: our own topo map of Italy, from IGMI's data

Today Italy's Topo map is IGMI's own tiles, passed on by our Worker (`packages/core/src/maps/italy/igmi.ts`). They carry
a dark IGM logo about once per tile, stop at zoom 16 and blur past it. IGMI also gives away the database that map is
drawn from. From it we can make our own vector tiles, with a style made for reading terrain.

## Status

- 2026-12-21: sources checked, a trial built for Aosta Valley. The user said yes to putting it in the app, and wants
  **the whole of Italy** in the end.
- 2026-12-21: **in the app** (steps 1 and 2): the vector tiles are a base map of their own, on top of IGMI's in Topo and
  Topo grey, for Aosta Valley and South Tyrol first.
- 2026-12-21: **the whole of Italy built**, all 107 provinces. Only in the local bucket: nothing is uploaded for
  whitelark.app, which waits for the user.
- **Nothing guessed** (the user, 2026-12-21): cliffs worked out from the contour lines were tried and taken out again.
- 2026-12-21: **OpenStreetMap's cliffs and rock tried and taken out** (the user): some lay round flat ground by lakes. The map
  holds only what IGMI has. Added from IGMI: springs and waterfalls. All of Italy is built again with them; the live
  `igmi-topo` is without until it is uploaded.
- 2026-12-22, **Aosta Valley's _scarpata_ looked into** (the user asked why none showed there): its table holds 807,000
  lines, all of kind `93`, half of them 4 m long or less (Sondrio: 12,500, kinds 01 and 02). Drawn dark for a test,
  they lie thickest on low farmed slopes: road banks, the edges of terraces and fields, gully banks. Monte Emilius, all
  rock, has none. So they are slope edges like other provinces', mapped more finely from the region's 1:10,000 map,
  **not a drawing of rock**. They stay thin and grey.
- 2026-12-22, **where Aosta Valley's rock is:** in its ground table (`f_nter`) the region coded rock and scree together
  as `05` (913 km², with `06` 467 km²) and used no `01`. Monte Emilius, Grivola, the Matterhorn and the Grandes
  Jorasses all sit on `05`; in Sondrio such summits are `01` (204 km²) with `05` round them. So we draw Aosta's rock
  as scree dots. The data can't tell the two apart, and splitting them by slope would be guessing, so it stays so.
- 2026-12-22, **IGMI's legend for its automatic 1:25,000 sheets** (`legenda_dbsn_auto_25k.jpg` on IGMI's site; the
  sheets are drawn from the DBSN alone): _scarpata_ is a brown line with teeth on its low side, like an embankment;
  rock (`roccia`) is black hachures over an area; moraine black dots; sand finer dots; glacier blue contours. A copy
  is in [docs/maps/igmi-dbsn-25k-legend.jpg](maps/igmi-dbsn-25k-legend.jpg).
- 2026-12-22, **styled after that legend:** scarps brown (`papers.ts`, `scarp`), with teeth on the low side where the
  data says which side that is, and rock kept as our grey ticks down the slope on the rock's contour lines, which were easier on the eye than three tries nearer IGMI's hachures (black strokes along the lines, a picture of tapered strokes down the slope, three uneven rows of ticks: dashed-looking, hairy, messy on bendy lines). From zoom 14 the ticks grow as long as the space between the lines grows, so close in the rock is as filled as at zoom 14, with shorter dashes so each tick stays thin. Scree and moraine dots are bigger, as on IGMI's sheets. Which side is low: kind `93` lines run with it
  on their right (93 % of 2,100 sampled in Aosta Valley, 38 of 42 in Sondrio, judged by the contour lines 40 m to each
  side); kinds `01` and `02` point either way (Sondrio: 147 / 205 and 392 / 213), so they get no teeth rather than
  wrong ones. The builder marks kind `93` with `side` (`build_igmi_map.py`). The style works on the live tiles too,
  without the teeth; they come with the next build of `igmi-topo`.
- 2026-12-22: **an outline from our own tiles** (`ITALY_DRAWN`, `pipeline/packs/border.py`), in place of Natural Earth's, so
  OpenTopoMap no longer shows 3 km inside the border while ours loads. Measured along all of it, leaving out slits under
  120 m wide: at zoom 11 our ground never ends more than 610 m inside it, at zoom 7 651 m at worst, on the coast. IGMI's own map
  keeps Natural Earth's outline, so offline packs hold the same tiles.

## The source

IGMI's DBSN (Database di Sintesi Nazionale):

- **Licence:** ODbL 1.0. We credit IGMI, and our tiles, being a database made from theirs, are under the ODbL too.
- **Form:** one zipped file geodatabase per province, no sign-up, all provinces, files of 2025-07-28 (Lazio's of
  2025-09-02). All of Italy is 18 GB zipped.
- **Contents:** contour lines every 25 m, spot heights, paths, roads, lifts, glaciers, scree and moraine, scarps,
  woods, water, buildings, place names. Paths come from the regions or from OpenStreetMap and are uneven: a sample at
  the Presanella had four.
- **Not live.** The same data is a live service (WFS), but it can't feed a map: one small zoom 14 tile was 8.5 MB of
  XML, because contour lines come whole, and it sends no CORS header. IGMI publishes no vector tiles of it that we found.

## The map

`pipeline/packs/build_igmi_map.py all` makes `igmi-topo.pmtiles` (zooms 4–14). `apps/app/src/map/vector/` draws it.

- The whole of Italy: 131,250 tiles, 2.67 GB, built in about 50 minutes with the download. Each province is built by
  itself, then joined; the 17,953 tiles on province borders hold the features of all their provinces.
- Weight: a zoom 8 tile is 71 kB at the median, the heaviest (Calabria) 631 kB, nearly all of it forest outlines. Leaving
  out the smallest woods saves only a fifth, so they stay. If phones struggle, coarser outlines at zooms 8–9 are next.
- Better than IGMI's tiles: no logo, sharp at every zoom, readable heights and names, blue contours on glaciers.
- Not better: the terrain itself. Contours are the same 25 m lines, and IGMI's map draws them from a lower zoom.
- **Rock and scree** follow IGMI's own 1:25,000 sheets ("Serie 25 DBSN automatica"), which are drawn by a program from
  this same database: ticks down the slope on the contour lines inside its _rocce_ areas, dots on _morena_ and
  _pietraie e ghiaioni_. The sheets themselves are not used: they are sold, and we found no open licence for them.
- **Rock depends on the province.** Aosta Valley's data has no _rocce_ at all: its bare ground is all scree and moraine.
  South Tyrol has it.
- **No cliffs in IGMI's data.** The nearest, _scarpata_, is any sudden change of slope, a road's bank too. In the
  north-west 0 to 3 % of OpenStreetMap's cliffs have one within 15 m. They stay as thin grey lines, close in. So the map has
  no cliffs. Avalanche barriers and summit crosses aren't in the data either.
- **Springs and waterfalls** from zoom 14, as far as there is room. A spring is named only where IGMI's name says spring:
  South Tyrol names many after the river they feed or their plot of land.
- **Fonts:** none to host. Without `glyphs`, MapLibre draws labels with the device's own fonts, offline too. They look
  slightly different from device to device.
- **Huts and bivouacs** have a sign and their name. IGMI codes 922 buildings as mountain huts (_rifugio montano_), 531 of
  them with a name; hundreds more only say so in their name ("Rifugio Bezzi"), on a building or as a place. Both are
  taken, one sign per hut. Names are only IGMI's own, so many huts in the Dolomites stand without one.
- **Zoomed out**, zooms 4–7 are made from our own zoom 8 (`overview.py`): forest joined into larger areas, the largest
  lakes and rivers, main roads, the capitals of the regions and then of the provinces. IGMI has no coarser data. Its own
  tiles, with the logo, no longer show there.
- **Summit names:** the highest first, by IGMI's highest contour line or spot height nearby.
- Still missing, though in the data: springs, waterfalls, churches, power lines, campsites, dams, borders and nature
  reserves, pasture and fields; names of ridges as such; abbreviations written out ("Pil.ne").

## Decisions

A to D are done as written. E and F wait for the user.

- A. **Our own vector tiles from the DBSN**, built ahead and hosted like BEV's (`docs/PLAN-tilesets.md`), replace IGMI's
  tiles in Topo. IGMI's own stay pickable by name.
- B. **The whole of Italy** (the user, 2026-12-21), done; IGMI's own tiles show where ours can't be reached.
- C. **Vector base maps in the app**: a new kind of map source with a style of its own. Today every base map is one
  raster layer. This is the largest piece: the footprint cut, the grey edition, packs and the pack size all assume
  pictures.
- D. **The style is ours**, shared by later countries whose data is open but whose map is not.
- E. **Offline packs** take the vector tiles, zooms 8–14, instead of IGMI's pictures to zoom 16. Until then packs keep
  IGMI's pictures (`packable: false` on ours).
- F. **Rebuilt by hand** when IGMI publishes new files.

## Steps

1. The style: summit ranking, the missing parts above, checked in a second region with other source data.
2. Vector base maps in the app (C), with Aosta Valley as the first.
3. The whole of Italy built (done) and uploaded (waits for the user).
4. Packs (E), release note, IGMI's row in the settings.
