# Plan: our own topo map of Italy, from IGMI's data

Today Italy's Topo map is IGMI's own tiles, passed on by our Worker (`packages/core/src/maps/italy/igmi.ts`). They carry
a dark IGM logo about once per tile, stop at zoom 16 and blur past it. IGMI also gives away the database that map is
drawn from. From it we can make our own vector tiles, with a style made for reading terrain.

## Status

- 2026-12-21: sources checked, a trial built for Aosta Valley and looked at beside IGMI's tiles. The app is unchanged.
  Decisions A–F proposed, **not confirmed**.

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

## The trial

`pipeline/packs/build_igmi_map.py AO` makes `igmi-topo.pmtiles` (zooms 8–14); `compare_igmi.py` shows it beside IGMI's
tiles, with the trial style in `compare/igmi-style.js`.

- Aosta Valley: 1 728 tiles, 45.6 MB, the biggest tile 146 kB, built in under half a minute. By area, the Italian Alps
  would be somewhere under 1 GB (a rough guess: BEV's Austria is 4.6 GB).
- Better than today: no logo, sharp at every zoom, readable heights and names, blue contours on glaciers.
- Not better: the terrain itself. Contours are the same 25 m lines, and IGMI's map draws them from a lower zoom.
- **Fonts:** none to host. Without `glyphs`, MapLibre draws labels with the device's own fonts, offline too. They look
  slightly different from device to device.
- Still missing: which summits matter most (Gran Paradiso's name lost its place to lesser ones), ridges and borders,
  pasture green, abbreviations written out ("Pil.ne").

## Decisions (to confirm)

- A. **Our own vector tiles from the DBSN**, built ahead and hosted like BEV's (`docs/PLAN-tilesets.md`), replace IGMI's
  tiles in Topo. IGMI's own stay pickable by name.
- B. **The Italian Alps first** (Aosta Valley, Piedmont, Lombardy, Trentino-Alto Adige, Veneto, Friuli). IGMI's tiles
  show in the rest of Italy until it is built too.
- C. **Vector base maps in the app**: a new kind of map source with a style of its own. Today every base map is one
  raster layer. This is the largest piece: the footprint cut, the grey edition, packs and the pack size all assume
  pictures.
- D. **The style is ours**, shared by later countries whose data is open but whose map is not.
- E. **Offline packs** take the vector tiles, zooms 8–14, instead of IGMI's pictures to zoom 16.
- F. **Rebuilt by hand** when IGMI publishes new files.

## Steps

1. The style: summit ranking, the missing parts above, checked in a second region with other source data.
2. Vector base maps in the app (C), with Aosta Valley as the first.
3. All the Alpine regions built and uploaded; the borders to swisstopo, IGN and BEV checked.
4. Packs (E), release note, IGMI's row in the settings.
