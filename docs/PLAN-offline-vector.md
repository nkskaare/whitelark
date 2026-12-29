# Plan: our own vector maps in offline packs

A pack (`docs/PLAN-packs.md`) holds the map as pictures. The maps we draw ourselves are vector tiles, so they are left
out. Goal: a pack shows the same map offline as online, also where that map is ours.

## Status

- 2026-12-28: drafted, from a read of the code and sizes measured on whitelark.app.
- 2026-12-28: **all decisions confirmed** by the user as drafted, and **steps 1–5 built**. What differs from the draft:
  - In Auto, Austria's drawing is kept to zoom 12, not 14 (C): BEV's pictures take over at 12.3, so finer tiles would never
    show. Picked by name, it is kept to 14.
  - Our drawings are kept from zoom 7, pictures from 8: a vector tile is twice as wide on the map.
  - basemap.at's tiles are left out under BEV's pictures too: they only show online if BEV's fail to load.
  - Along a border, a picture under our drawing is stored with our country cut out: small.
  - Kartverket's server answers with empty tiles far into Sweden. A pack no longer fetches or counts them.
  - A pack writes down each tile set's name, not its build date: our API doesn't say it.
  - Planning a pack is faster than before (Jotunheimen at Standard 1.2 s → 0.1 s): it runs while the box is dragged.
- Checked in the browser, against whitelark.app's tiles, online beside offline with the network off (no request, no error):

  | Box                          | Maps in the pack                                            | Map, estimate | Map, real |
  | ---------------------------- | ----------------------------------------------------------- | ------------- | --------- |
  | The Écrins                   | IGN's, slivers of Italy zoomed out                          | 4.0 MB        | 4.3 MB    |
  | Kebnekaise                   | Lantmäteriet's                                              | 2.3 MB        | 2.3 MB    |
  | The Ötztal, over the border  | BEV's (ours and pictures), IGMI's, basemap.at at the border | 6.2 MB        | 4.4 MB    |
  | The Rätikon, over the border | swisstopo's, BEV's (ours and pictures), basemap.at          | 6.9 MB        | 5.5 MB    |
  | Hemsedal                     | Kartverket's                                                | 1.8 MB        | 1.7 MB    |
  | Riksgränsen                  | Kartverket's and Lantmäteriet's                             | 3.4 MB        | 1.6 MB    |

  Also checked: the grey map; a tapped name's
  card; our API failing half way (the build stops, and goes on from its last batch); a missing set
  (`kartverket-n50`: Kartverket's pictures go in instead); a pack in the old form; the warning on an outdated pack.
- 2026-12-28, later: **merged with Vector or Paper, the looks and Switzerland's vector map** (`docs/PLAN-map-controls.md`), which
  came to `main` first. What that changed here:
  - A pack holds the kind of map picked, Vector or Paper, and takes the view's look (Winter, High contrast, Night).
  - **G is replaced:** our drawing is Norway's map in Auto now, so packs hold it too. Paper gives Kartverket's pictures.
  - In Austria our drawing is kept to zoom 14; only with Paper does it end at 12, with BEV's pictures from there.
  - **A very large area in Norway may no longer fit.** 110 × 110 km was about 157 MB as an Overview in pictures; our drawing is
    kept whole (C), about 300 MB by estimate, over the limit of 250. With Paper it fits as before.
  - `packKb` for Norway and Switzerland is worked out, not measured: from the build's weight per km², and from swisstopo's own tiles.
    Measure both once the sets are on the live bucket.
  - Checked again in the browser, online beside offline: Austria in Winter and on paper in Night, Sweden in Night, Davos without
    our set (swisstopo's pictures go in), satellite at Davos, a failed download that goes on, a pack in the old form.
- **Not checked:** the iOS simulator and Safari; `kartverket-n50` and `swisstopo-topo` themselves in a pack (neither is on the
  live bucket); relief stays softer offline than online, as packs hold terrain to zoom 12.

## Before

| Country     | Online (Auto)                                         | In a pack                                    |
| ----------- | ----------------------------------------------------- | -------------------------------------------- |
| France      | our drawing                                           | **blank**: no other map there may be kept    |
| Sweden      | our drawing                                           | **blank**, but for Kartverket's along Norway |
| Italy       | our drawing                                           | IGMI's own pictures, with its logo           |
| Austria     | our drawing to zoom 12.3, then BEV's pictures         | BEV's pictures at every zoom                 |
| Norway      | Kartverket's pictures (our drawing is picked by name) | Kartverket's pictures                        |
| Switzerland | swisstopo's pictures                                  | the same                                     |

Tapping a name or a sign finds nothing offline either: pictures have no names in them.

**Why:** `packBuild.ts` draws a tile's layers into one picture, and pack mode shows that as one layer (`topo-pack`).
Vector tiles don't fit in a picture. The maps are marked `packable: false` for that reason, not for their terms.

**What is already fine offline:** labels use the device's own fonts, and patterns and signs are drawn in the app
(`vector/patterns.ts`, `signs.ts`). So only the tiles are missing.

**The licences allow it:** CC BY 4.0 (Lantmäteriet, BEV, Kartverket), Etalab 2.0 (IGN), ODbL (IGMI), all with the credit,
which packs already show.

## Measured (2026-12-28)

One box of 24 × 24 km (576 km²) per country, zooms 8 to 14, tiles from whitelark.app, packed with gzip:

| Set                 | Where       | To zoom 12 | To 13  | To 14 (all) | MB per 100 km² |
| ------------------- | ----------- | ---------- | ------ | ----------- | -------------- |
| `bev-topo-14`       | Stubai Alps | 1.0 MB     | 3.1 MB | 6.2 MB      | 1.1            |
| `igmi-topo`         | Ortler      | 1.6 MB     | 3.7 MB | 7.7 MB      | 1.3            |
| `ign-topo`          | Mont Blanc  | 2.5 MB     | 4.4 MB | 10.2 MB     | 1.8            |
| `lantmateriet-topo` | Kebnekaise  | 0.9 MB     | 1.8 MB | 8.1 MB      | 1.4            |

- **Small:** everything the drawing has, sharp at any zoom, is about what an Overview's pictures take. For comparison, a
  picture pack in Norway, terrain included, is about 2.5 / 3.8 / 6 MB per 100 km² (Overview, Standard, Detailed).
- **gzip is worth it:** it takes 10 to 40 % off, and our API's tiles arrive unpacked in the app.
- One place per country, in high mountains. Valleys with towns may be heavier: not measured.
- `kartverket-n50` isn't on the live bucket (404), so Norway's isn't measured.

## Decisions (confirmed 2026-12-28)

- A. **A pack keeps each map of the stack by itself, and pack mode draws them with the online code.** Today's flattened
  picture goes. One archive per map in the box (`swisstopo`, `ign-topo`, …), and `applyBasemap` runs with a pack as it
  does online; only where a tile's bytes come from differs. So borders, the hand-over at 12.3 in Austria, hillshade,
  opacity, colours and tapping names work offline with nothing written twice. Pictures are still re-encoded.
  - _Instead:_ keep the flattened picture and lay vector archives over it. Less change to the builder, but a second set
    of drawing rules for packs, which must be kept in step with the online ones.
- B. **One interface for a map tile, whatever holds it:** online (`tileFetch.ts`) or the pack (OPFS). Nothing else knows
  the file format. Pack mode asks the pack only, never the network; a tile the pack lacks is blank.
- C. **Vector maps go in whole, to zoom 14, at every detail level.** By the sizes above a coarser choice saves a few MB and
  loses paths and contour lines. Where a box has only vector maps the three levels are the same, and the choice is hidden.
- D. **No pictures under our drawings,** by the rule online (`tileUnder`): Italy without IGMI's pictures, Austria's from
  where they take over. A self-hosted stack without a set gets the pictures as today.
- E. **A tile that fails stops the build,** which can continue later. Today a failure of our API leaves the tile out, and
  that would now be a hole in the map for as long as the pack is kept. Only a 404 means there is no tile.
- F. **Packs already on a device still open** as they are, through the old layer. To get the new map, make the area again.
- G. **Norway stays with Kartverket's pictures** in Auto. A pack made with our drawing picked by name holds it, so packs no
  longer stand in the way of putting it in Auto (`docs/PLAN-norway-map.md`, decision G).
- H. **Not in this plan:** drawn rock (a trial), and names over satellite pictures offline.

## Steps

1. **Core:** `packable` follows the terms for the five drawings. `planPack` counts vector tiles with sizes of their own
   (`packKb` per map) and leaves out what D says. Tests: boxes in France, Sweden, the Ötztal, the Rätikon, and at
   Riksgränsen on the border between Norway and Sweden.
2. **The builder:** an archive per map, vector tiles packed with gzip (core's `Compression`), failures as in E. A build
   stopped in the old form starts again.
3. **Pack mode:** tiles through one interface, `applyBasemap` with a pack, tapping names; old packs as in F.
4. **The panel:** sizes, credits, the detail choice hidden when it changes nothing, no "blank" for France and Sweden.
5. Docs (`docs/PLAN-packs.md` decision B, `apps/app/README.md`, `packages/core/src/maps/README.md`), release note.

Checked in the browser, each beside the online map and with the network off: Chamonix, Kebnekaise, the Ötztal, the
Rätikon, Hemsedal (as before), and an old pack. Then in the iOS simulator, as OPFS and memory differ there.

## To watch

- **Tile sets change, packs stay.** A pack may be a year old when the drawing code expects a new field, or a set gets a new
  name (`bev-topo` became `bev-topo-14`). So the pack writes down which set each archive is from, a changed
  tile schema gets a new set name, and a pack whose map the app no longer knows says "make this area again".
- **Requests to our Worker:** the boxes above are about 300 to 1100 tiles each, one request a tile. The most is near
  Sweden's: a 250 MB pack there could be about 20 000, a fifth of the free plan's day (100 000). If packs become common,
  the Worker could answer many tiles at once.
- **Places on the border** hold two maps' tiles where they held one picture: a little bigger.
