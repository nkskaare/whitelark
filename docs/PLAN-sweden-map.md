# Plan: our own topo map of Sweden, from Lantmäteriet's data

Lantmäteriet's free topo tiles (topowebb) close on 2026-12-31, and the live tiles that stay cost money. Its map data is
free, so we draw the map ourselves, as Italy's (`docs/PLAN-italy-map.md`).

## Status

- 2026-12-21: the user ordered and downloaded the data. A trial of six blocks at Kebnekaise came first.
- 2026-12-21: **all of Sweden is built and in the app**, from zoom 4, with a look of its own ("The look"). The file goes
  in the bucket (`docs/PLAN-tilesets.md`).
- 2026-12-22: **an outline from our own tiles** (`SWEDEN_DRAWN`, `pipeline/packs/border.py`), in place of Natural Earth's,
  so OpenTopoMap no longer shows 3 km inside the border while ours loads. Measured along all of it at zooms 7, 10 and 11: our
  ground never ends more than 610 m inside it. It takes in Sweden's sea as zooms 8 to 10 have it (Topografi 250); from
  zoom 11 our sea reaches up to 13 km further out, where OpenTopoMap lies under it.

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

`pipeline/packs/build_lantmateriet_map.py` makes `lantmateriet-topo.pmtiles` (zooms 4–14), one block per zoom 8 tile.
The app draws it with the same drawing as Italy's (`apps/app/src/map/vector/topo.ts`), in its own colours.

- Contour lines: every 100 m from zoom 11, 25 m from 12, 5 m from 14.5. Blue on glaciers.
- Marked trails are magenta dashes; winter trails are purple with crosses, as they are marked on the ground.
- Names keep Lantmäteriet's own placing. Checked against its picture map at Kebnekaise.
- All of Sweden: 577,212 tiles, 3.32 GB, 233 blocks, about 50 minutes.

## The look

After Lantmäteriet's own map (minkarta.lantmateriet.se), as the user asked (2026-12-21): cream ground, pale forest, clear
blue water, bogs as brown lines, red main roads, and names of terrain and water in italics. The colours are in
`apps/app/src/map/vector/papers.ts`, next to Italy's, and changing them needs no new tiles.

Their map also shows snowmobile trails, road numbers, and the borders of nature reserves and municipalities. Our tiles
don't have them: adding any of them means building Sweden again.

## Zoomed out

The coarser zooms come from the maps Lantmäteriet makes for them (the user, 2026-12-21), so Sweden has a map of its own
at every zoom, as Norway, Switzerland and France have. Both are free and CC0, as GeoPackage, ordered with the same
account:

- [Topografi 1M](https://geotorget.lantmateriet.se/geodataprodukter/topografi-1m-nedladdning-vektor), made for
  1:500,000 to 1:1,000,000: zooms 4–7.
- [Topografi 250](https://geotorget.lantmateriet.se/geodataprodukter/topografi-250-nedladdning-vektor), made for
  1:100,000 to 1:500,000: zooms 8–10, with contour lines every 100 m at zoom 10.

`pipeline/packs/lantmateriet_overview.py` makes them, in the same layers as the rest: 2,527 tiles, 28 MB, under a minute.
They are put in when the blocks are joined, in place of the blocks' own zooms 8–10. The 1:50,000 and 1:100,000 maps are
not needed: Topografi 10 takes over at zoom 11.

## Lantmäteriet's own map up close (looked into 2026-12-21, not built)

Asked by the user, after Austria got its paper map back up close. **The user said no to the 1:50 000 (2026-12-21): not the
map they are after.** Sweden keeps our own drawing. Lantmäteriet's own pages say:

- **[Karta 1:50 000 Nedladdning, raster](https://geotorget.lantmateriet.se/geodataprodukter/karta-150k-nedladdning-raster):**
  free, CC0, GeoTIFF or PNG, the whole country, new files every month, ordered with a Geotorget account. Made for print,
  5 m a pixel, so sharp to about zoom 13 or 14 and soft past it. Contour lines every 10 m in the mountains, trails, spot
  heights, bogs, and **bare rock and boulder ground**, which our map lacks.
- **Karta 1:10 000, raster:** 1 m a pixel, 92.5 GB: too much to host.
- **Fjällkartan** (the old mountain map) is no longer made.

Topografi 50 as vectors is the data behind the 1:50 000, so its rock and boulder ground could instead be added to our own map.
Not checked: how either looks in the mountains (no sample without an account), and the size of the files.

### The map on Min karta (the one the user meant)

**Decided 2026-12-21 (the user): no.** It is the same map as ours, drawn differently, so there is no point in hosting it.
Sweden keeps our own drawing. What was found:

[Topografisk webbkarta Nedladdning, raster](https://geotorget.lantmateriet.se/geodataprodukter/topografisk-webbkarta-nedladdning-raster-api):
the same map as Min karta, as pictures. The free live service closes, this download stays.

- **Licence:** CC BY 4.0, free ([its own terms](https://www.lantmateriet.se/globalassets/geodata/geodataprodukter/anvandningsvillkor-for-twk_nedladdning.pdf)).
  Copying, changing and spreading it is allowed. It may hold personal data (address points, only at the finest zoom), and whoever
  hosts it answers for that under GDPR: leave the finest zoom out.
- **Form:** one GeoPackage of PNG tiles for all of Sweden, in Web Mercator, zooms 5–17 (256 px): 156 GB, and the grey one 139 GB.
  New every three months. Needs a Geotorget order and login. Not tested: reading only the tiles we want out of it by byte range.
- **Against our map at Kebnekaise:** no rock, scree or shading in it either. It is drawn from the same data (Topografi 10 and 50).
  What makes it look different: contour lines every 10 m already at zoom 12.8 (ours every 25 m until 14.5), white glaciers with strong blue
  lines, hut names earlier, Sami names next to the Swedish, and no hillshade.

Two ways there, if it comes up again:

1. **Draw ours more like it**: colours and names in the app. Contour lines every 10 m are in our tiles from
   zoom 14, so zooms 12 and 13 must be built again for them.
2. **Host the pictures:** works in offline packs too, but a very large download, and more to store.

## Terrain

Sweden's 3D terrain, relief and slope angles come from Mapterhorn. AWS's tiles fitted the contour lines badly and had a
false wall up to 41 m high, running north–south east of Kebnekaise. The numbers are in `docs/PLAN-terrain.md`.

## Decisions

- A. **From Topografi 10**, not the 1:50,000 (the user, 2026-12-21).
- B. **All of Sweden** (the user, 2026-12-21).
- C. **Mapterhorn's terrain in Sweden** (the user, 2026-12-21), done.
- D. **Offline packs** hold pictures, so our map can't be in them until they take vector tiles (Italy's decision E). Until
  then an area in Sweden has no map offline: OpenTopoMap may not be kept, and Kartverket's tiles are empty there. The
  app doesn't say so before the download, because it counts those empty tiles as a map. It was so before this map too.
