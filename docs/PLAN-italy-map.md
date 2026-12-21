# Plan: our own topo map of Italy, from IGMI's data

Today Italy's Topo map is IGMI's own tiles, passed on by our Worker (`packages/core/src/maps/italy/igmi.ts`). They carry
a dark IGM logo about once per tile, stop at zoom 16 and blur past it. IGMI also gives away the database that map is
drawn from. From it we can make our own vector tiles, with a style made for reading terrain.

## Status

- 2026-12-21: sources checked, a trial built for Aosta Valley. The user said yes to putting it in the app, and wants
  **the whole of Italy** in the end.
- 2026-12-21: **in the app** (steps 1 and 2): the vector tiles are a base map of their own, on top of IGMI's in Topo and
  Topo grey, for Aosta Valley and South Tyrol. Only in the local bucket: nothing is uploaded for whitelark.app.
- **Only what IGMI's data holds** (the user, 2026-12-21): cliffs worked out from the contour lines were tried and taken
  out again.

## The source

IGMI's DBSN (Database di Sintesi Nazionale):

- **Licence:** ODbL 1.0. We credit IGMI, and our tiles, being a database made from theirs, are under the ODbL too.
- **Form:** one zipped file geodatabase per province, no sign-up, all provinces, files of 2025-07-28. The Alpine
  regions are about 6.1 GB zipped.
- **Contents:** contour lines every 25 m, spot heights, paths, roads, lifts, glaciers, scree and moraine, scarps,
  woods, water, buildings, place names. Paths come from the regions or from OpenStreetMap and are uneven: a sample at
  the Presanella had four.
- **Not live.** The same data is a live service (WFS), but it can't feed a map: one small zoom 14 tile was 8.5 MB of
  XML, because contour lines come whole, and it sends no CORS header. IGMI publishes no vector tiles of it that we found.

## The map

`pipeline/packs/build_igmi_map.py AO BZ` makes `igmi-topo.pmtiles` (zooms 8–14). `apps/app/src/map/vector/` draws it.

- Aosta Valley and South Tyrol: 5,673 tiles, 131 MB, the biggest tile 215 kB, built in about 2 minutes. By area, the
  whole of Italy would be 3.5–4 GB (a rough guess).
- Better than IGMI's tiles: no logo, sharp at every zoom, readable heights and names, blue contours on glaciers.
- Not better: the terrain itself. Contours are the same 25 m lines, and IGMI's map draws them from a lower zoom.
- **Rock and scree** follow IGMI's own 1:25,000 sheets ("Serie 25 DBSN automatica"), which are drawn by a program from
  this same database: ticks down the slope on the contour lines inside its _rocce_ areas, dots on _morena_ and
  _pietraie e ghiaioni_. The sheets themselves are not used: they are sold, and we found no open licence for them.
- **Rock depends on the province.** Aosta Valley's data has no _rocce_ at all: its bare ground is all scree and moraine.
  South Tyrol has it.
- **Fonts:** none to host. Without `glyphs`, MapLibre draws labels with the device's own fonts, offline too. They look
  slightly different from device to device.
- **Summit names:** the highest first, by IGMI's highest contour line or spot height nearby.
- Still missing: ridges and borders, pasture green, abbreviations written out ("Pil.ne").

## Decisions

A, C and D are done as written. B, E and F wait for the user.

- A. **Our own vector tiles from the DBSN**, built ahead and hosted like BEV's (`docs/PLAN-tilesets.md`), replace IGMI's
  tiles in Topo. IGMI's own stay pickable by name.
- B. **The whole of Italy** (the user, 2026-12-21), the Alpine regions first; IGMI's tiles show where it isn't built yet.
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
3. All the Alpine regions built and uploaded; the borders to swisstopo, IGN and BEV checked.
4. Packs (E), release note, IGMI's row in the settings.
