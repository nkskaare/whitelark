# Plan: footprints, not countries (for every source, maps too)

Before France and Italy (`docs/PLAN-france.md`, `docs/PLAN-italy.md`). Today a **region is a country**, and each
country lists its sources per port (`packages/core/src/sources.ts`, `REGIONS`, `prefer`). That fits maps, which are
national, but not weather models or avalanche forecasts. ICON-CH covers the Alps as one block, and EAWS's
micro-regions are one set across Europe, published by many services. With France and Italy the country frame starts to
cost: each country repeats the same weather list, the build area is pieced together from country boxes, and the
Euregio's bulletin (Tirol, South Tyrol, Trentino) has to be split between two countries' adapters.

The idea: **each source has its own footprint, and a place takes whatever covers it.** That holds for every kind of
source: a weather model, an avalanche service, a station network, and a map too. A national map's footprint is its
country's border, a model's is its domain, and South Tyrol's avalanche regions' is their own outlines. Countries are
no longer a concept of their own, only shapes that some footprints are made of.

## Status

- 2026-12-20: drafted, from a read of how regions drive the builder and the app. Decisions proposed, **not
  confirmed**. France and Italy wait for this.
- 2026-12-20: maps and search sources get footprints too; words settled (footprint, build area, mask, shape).
  Decisions A–I **confirmed**. Next: step 1.
- 2026-12-20: step 1 done: `shapes.ts` (the country outlines as shapes; `inShape`, `boxAgainstShape`,
  `countryAt`), footprints on the catalog, `ORDER` per port and `BUILD_AREAS` with their overrides, `ranked`/`pick`
  from them; maps' `area` is now `footprint` on a shape. `footprints.test.ts` compares the picks with a frozen copy
  of the old country lists over some 18 000 places: the same everywhere. `REGIONS` and `prefer` stay for the builder
  until step 2. Next: step 2.
- 2026-12-20: step 2 done: the builder builds over `BUILD_AREAS` (`nordic`: Norway and Sweden; `alps`: Switzerland
  and Austria, each with its countries' boxes), not countries. Models per area (`areaModels`), daily products and
  station networks over the built countries their footprints take in (`countriesFor`), the land mask from the built
  countries (`countryAt`), core files still per country (step 3 changes that) from the first sources whose footprints
  take it in. `REGIONS`, `WORLD_REGION`, `regionAt` and `prefer` per country are gone. `BUILD_AREAS` replaces
  `BUILD_REGIONS`, which is still read (a country stands for its area). A test checks the plan against the old
  lists, and a scratch count of the 9 km cells each model, daily product and station network fetches is the same as
  on `main`. The `alps` polygon of decision E waits for France and Italy: today the area is Switzerland and Austria.
  Next: step 3.
- 2026-12-20: step 3 done: one EAWS adapter (`adapters/src/europe/eaws.ts`, still the catalog's `eaws-at`), each
  member a part (`parts`, `partOf` on the avalanche port); the builder writes a core file per part (`varsom`, `slf`,
  `AT-02` … `AT-08`, `IT-32-BZ`, `IT-32-TN`, `regobs`) with its box and source in the manifest, and drops the
  countries' files from before. `manifest.core` is Varsom's. The app loads the parts within 300 km of the map
  (`coresNear`); open question 2 (keep parts seen for offline) stays open. Checked with live data through a proxy:
  Jotunheimen loads Varsom and Regobs (225 observations), Innsbruck and Davos the Alpine parts within 300 km, Neusiedl
  the eastern ones; moving back and forth swaps them without a gap. Next: step 4 (packs), planned in
  `docs/PLAN-packs.md`.
- 2026-12-20: **decision E built**. The `alps` build area is Switzerland and Austria whole plus a shape we drew
  (`packages/core/src/drawn.ts`, 44 points, rounded to 0.05°): along the foot of the mountains from the Ligurian coast
  (Nice to Savona) to Ljubljana and the Pohorje, and back by the Bavarian Alps; the Po plain, the Rhône valley and
  Munich's plain left out. `BuildArea.shape`, `inBuildArea`, `buildBoxes`; `buildAreaAt` takes the shape (so the Alps'
  order, ICON first for aloft, holds in France's, Italy's, Germany's and Slovenia's Alps too, the one change the
  before-and-after test now allows); the land mask is "in a build area", not a set of countries; UV (world-wide) is
  built over the whole area, seNorge, SNOWGRID and the station networks still over their countries. Cost, measured
  with a real ICON-CH run on our own Open-Meteo: 53 s + 15 s, 3 640 tiles, 67 MB before; 94 s + 22 s, 5 920 tiles,
  111 MB after (about 1.6× the cells: 95 461 → 152 126 at 1 km). Norway and Sweden unchanged.

## What regions do today (read from the code, 2026-12-20)

| Where                                                   | What a region decides                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sources.ts`: `REGIONS`, `regionAt`, `ranked`, `pick`   | A place's region is the country whose outline it is in (or within 10 km of). Its `prefer` lists give each port's sources in order, then the world's list. **Weather is already nearly region-free**: the world's list (`met-nordic, icon-ch, ecmwf, icon, gfs`) with each model's `coverage` gives the same answer as Norway's, Switzerland's and Austria's lists. |
| `services/conditions/src/shared/config.ts`: `buildPlan` | One entry per country (`BUILD_REGIONS`): its box and its weather list. `boxesUsing(port, id)` gives each source the boxes of the countries that list it.                                                                                                                                                                                                           |
| `builder.ts`                                            | Builds each model **once** per run, over the boxes of the countries that list it (`ahead`); daily products the same way; a **core file per country** (`core/<region>/…`): its first avalanche service and observation source over its box.                                                                                                                         |
| `products/mask.ts`: `LandMask`                          | Where weather is fetched: inside the built countries' outlines (`regionAt`).                                                                                                                                                                                                                                                                                       |
| `context.ts`: `maskFor`                                 | A daily product's mask: the countries that list it (seNorge: Norway).                                                                                                                                                                                                                                                                                              |
| Station networks                                        | Fetched over the box around the countries that list them.                                                                                                                                                                                                                                                                                                          |
| `core.ts`                                               | Observations kept only if in the country (or in none): so Regobs's Swedish ones go to Sweden's file.                                                                                                                                                                                                                                                               |
| `austria/eaws.ts`                                       | Reads South Tyrol and Trentino along with Tirol: they land in Austria's core file and in "no region".                                                                                                                                                                                                                                                              |
| `basemaps.ts`: `area`, `fills`; `map/tileMask.ts`       | A national map is drawn inside its country's outline (grown or shrunk), and fills it. **This is right and stays.**                                                                                                                                                                                                                                                 |
| The app                                                 | Loads every core file in the manifest (`corePaths`); Auto picks the model with `pick('weather', mapAt)`; weather boxes from `builtAll`.                                                                                                                                                                                                                            |

So the builder already builds each model once. What ties it to countries is **where**: the area to build, the land
mask, which core file a forecast goes in, and which box a station network is fetched over all come from countries.

## The idea: footprints and build areas, from one shape library

**Words**, one meaning each, in the code and the docs:

- **footprint**: the shape that says where a source has data (a model's domain, a map's country, a service's
  micro-regions). What a source _is_.
- **build area**: where our builder makes things ahead.
- **mask**: a footprint _applied_: the builder's land mask (`LandMask`, the cells to fetch), a map cut at its border
  pixel by pixel (`map/tileMask.ts`). The masks keep their names; what they are made from becomes footprints and
  build areas.
- **shape**: any named polygon in the library (a country, a province, a domain, a build area), what footprints and
  build areas are made of.

The shapes are named polygons in `packages/core` (`outlines.ts` grows into a small shape library): countries and
provinces from Natural Earth (as today), models' domains, the build areas below. They are tested the same way
(`inShape`, `kmToShape`, `boxAgainstShape`, as `inRegion` and its siblings today), and a footprint may grow or shrink a
shape by some km (swisstopo's is Switzerland's outline grown 5 km, as `area` says today).

1. **Footprints**: where a source has data, for every source, maps included. Each catalog entry's `coverage`
   becomes a footprint: `'world'`, boxes as today, or a shape (grown or shrunk). A weather model: its domain
   (ICON-CH's rotated grid, AROME's box, MET Nordic's). An avalanche service: the union of its micro-regions (comes
   with its data, so in the catalog only roughly). A station network or a daily product: its own area (seNorge's grid
   is Norway, SNOWGRID's Austria). **A map: its country's border** (Kartverket: Norway; swisstopo: Switzerland grown
   5 km; BEV and basemap.at: Austria shrunk 1.5 km; South Tyrol's basemap: the province). A place-name source for
   search (PR #19, not merged yet): its country. Maps and weather tiles are both tiles: the footprint says which tiles to draw, fetch or pack where.
2. **Build areas**: where our builder makes things ahead, because people go there. `nordic` (Norway and Sweden, as
   today), `alps` (from Nice to Vienna and Ljubljana), later `pyrenees`, `apennines`, `tatras`. A build area is the
   one knob for cost: the builder builds each source over its footprint ∩ the build areas. Self-hosters pick theirs
   (`BUILD_AREAS`, as `BUILD_REGIONS` today).

A place then gets, per port: the **first source in that port's one global list** whose footprint covers it and that
is available. No per-country lists.

| Port                                                                    | Global order (proposed)                                                                                                          | Footprint                                                                     |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Weather                                                                 | `met-nordic, icon-ch, arome, icon-2i, icon, ecmwf, gfs` (finest first; the second-tier models stay pickable)                     | each model's domain                                                           |
| Wind aloft                                                              | `icon, ecmwf, gfs`, except **Nordic: `ecmwf` first** (today's Norway and Sweden)                                                 | each model's domain                                                           |
| Avalanche                                                               | every service; footprints don't overlap (EAWS's micro-regions), so order doesn't matter                                          | the service's micro-regions                                                   |
| Observations                                                            | `regobs` (later others)                                                                                                          | Regobs: Norway and Sweden                                                     |
| Stations                                                                | all networks that cover the place, merged as today (`mergeStations`)                                                             | each network's area                                                           |
| Daily, snowpack, UV                                                     | `senorge`, `snowgrid`, `met-nordic-daily`, `uv-daily`                                                                            | their grids                                                                   |
| Map (per kind: topo, grey, winter, satellite)                           | the stack's order, top first: `swisstopo, kartverket, bev, basemap-at, ign, …, opentopomap` (as `basemaps.ts` stacks them today) | each map's country or province, grown or shrunk                               |
| Place names (search: `docs/PLAN-search.md`, PR #19, **not merged yet**) | every name source that covers the place; the search plan's own ranking merges them                                               | each source's country (Kartverket's names: Norway; geo.admin.ch: Switzerland) |

Where one area needs another order (aloft in the Nordic area), the **build area** carries the override, not a
country. That is the only per-place preference left, and the plan expects few.

Maps differ in one way only: a map is clipped to its footprint per pixel at the edge (`map/tileMask.ts`, as now),
where a weather model is picked per place. The rule is the same: the first source in the order whose footprint
covers it. `area` and `fills` in `basemaps.ts` become the map's footprint and the fact that it fills it.

Search is not in `main` yet (PR #19). When it lands, its name sources get footprints the same way; nothing in this
plan waits for it.

## What it simplifies

- **The builder**: a model is built over `footprint ∩ build areas`, masked by the build areas' shapes. No country
  boxes, no country outlines in the mask. ICON-CH is built once over the Alps, wherever it covers, French and Italian
  sides included, with no seam at a border.
- **Avalanche forecasts**: **one EAWS adapter** (`global/eaws.ts`, over `common/caaml.ts`) reading a list of EAWS ids
  (`AT-02…08`, `IT-21…`, `IT-32-BZ`, `IT-32-TN`, `FR`, `DE-BY`, `SI`, …), each once. The Euregio problem goes away:
  each bulletin is read once and goes in its own part. `austria/eaws.ts` and the planned `france/bra.ts` and
  `italy/aineva.ts` become one file. SLF (`CH`) and Varsom (`NO`) are on EAWS too; they keep their own adapters for now
  (SLF's own API and Varsom's are richer), to check later whether the EAWS file says the same.
- **Core files per source part**, not per country: `core/<part>/…`, a part being one EAWS id (or Varsom, or Regobs).
  The manifest lists each part with its box; the app loads the parts whose box meets the map's view (or all: the Alps'
  shapes, simplified as Austria's, are a few hundred KB gzipped in all; decision B).
- **Stations**: each network fetched over its own area ∩ the build areas.
- **New countries**: a country is a shape that a map's, place names' and stations' footprints use. Weather and avalanche come for free wherever a
  footprint and a build area already cover them: Bavaria and Slovenia would get ICON-CH and their forecasts by adding
  two EAWS ids and growing `alps` a little (`docs/RESEARCH-germany-slovenia.md`).

## Decisions (confirmed 2026-12-20)

- A. **Footprints for every source, maps and place names included, and build areas**, all from one shape library
  in `packages/core` (countries and provinces are shapes in it), one set of tests. `Region` and its `prefer` lists
  go; `regionAt` remains only where something asks "which country" (credits, and the search plan's sources), as
  "which shapes is this place in".
- B. **Core files per part** (an EAWS id, Varsom, Regobs), each with its box in the manifest. The app loads the parts
  in view and around it (a margin of a few hundred km), not all of Europe. `manifest.core` stays Norway's for older
  apps, as now.
- C. **One EAWS adapter** for every EAWS member we read; SLF and Varsom keep theirs for now.
- D. **Global order per port**, with a build area allowed to reorder a port (Nordic aloft: ECMWF first). Nothing per
  country.
- E. **The `alps` build area** is a shape of our own: a simplified polygon drawn around the Alps (about 50–100
  points), from the Ligurian coast to Vienna and Ljubljana, **plus all of Switzerland and Austria** so nothing they
  get today is lost (the Swiss Plateau, Vienna). It is our work, in the repo, no licence question. Checked on the map
  against the mountains and the existing builds. A finer saving (only cells with relief, to skip the Po plain and the
  Rhône valley) is later.
- F. **The `nordic` build area** is Norway's and Sweden's outlines as today (with the 10 km coast margin), so
  Norway and Sweden build exactly the same cells as now.
- G. **No change anyone can see in Norway, Sweden, Switzerland and Austria.** A test walks a grid of places across
  the four and checks that the model, aloft source, avalanche service, stations, daily products and maps picked are
  the same before and after (the border test in `basemaps.test.ts` stays as it is).
- H. **Offline packs are a box the user draws, plus a forecast length.** The user picks a box on the map and how far
  ahead the weather should reach (say 2 or 5 days). Only the tiles inside the box are downloaded, as packs do today
  (Davos's): a country decides which map, never how much of it. From the box we work out the rest, by shape:
  - **the map**: the maps whose footprints meet the box, stacked as online (Auto), with the open map under them;
    the pack builder's `--country` goes;
  - **the terrain**: the finest open terrain model whose shape covers the box, else the global one;
  - **the weather**: the model Auto picks over the box (the first in the global list whose footprint covers it), its
    tiles for the box and the chosen hours, bundled with the map, plus the avalanche parts and stations in the box.
    **Border boxes are noted for later rework**: a box across two national maps, or across two models' footprints
    (ICON-CH's edge, MET Nordic's), needs a rule (both maps, each clipped to its country; one model for the whole box,
    or each side its own). The first version takes the model at the box's centre and every map that meets the box.
- I. **Self-hosters**: `BUILD_AREAS` replaces `BUILD_REGIONS`; old values map over (`no`, `se` → `nordic`; `ch`, `at`
  → `alps`), with a release note's `infra` mark.

## Steps

1. **Shapes and the picker (A, D, G).** The shape library; footprints on the catalog and on the maps (`area` and
   `fills` become footprints); build areas `nordic` and `alps`
   (Switzerland and Austria only, for now); `ranked` and `pick` from the global lists and footprints; the
   before-and-after test. No change in the app's behaviour.
2. **The builder (E, F, I).** Build areas instead of `buildPlan`'s countries: models, daily products and stations over
   `footprint ∩ build areas`; the land mask from build areas. On the local stack: the same tiles as before for Norway,
   Sweden, Switzerland and Austria (count the cells per model, compare the bucket's files).
3. **Avalanche parts (B, C).** One EAWS adapter; core files per part; the app loads parts by box; South Tyrol and
   Trentino in their own parts. Check in the browser: Tirol, South Tyrol, Trentino, Switzerland and Norway as before.
4. **Packs (H).** A box and a forecast length in, a pack out: maps and terrain by shape, the weather model by
   footprint, its tiles for the chosen hours. The app's pack flow becomes "draw a box, pick the days". A plan of its
   own when it starts (the weather in a pack is new: today the conditions bundle is stored apart from map packs).

Then France and Italy are mostly: grow `alps` (decision E), add EAWS ids, add their maps, stations and names.

Each step: tests, the browser at places in each country, `apps/app/README.md`, `packages/adapters/README.md`
("Adding a data source" says footprints, not countries), a release note where users notice (they shouldn't), this
status.

## Open questions

1. ~~**The `alps` shape**~~: our own polygon (built 2026-12-20, `drawn.ts`), with Switzerland and Austria whole.
2. **Core parts in view**: is "parts whose box meets the view plus a margin" enough, or should the app keep every
   part it has seen for offline use (a trip planned at home, opened in the valley)?
3. **ICON-CH over the whole `alps` area**: it covers it all, and it is the one model, so the build cost is the
   France and Italy plans' estimate (ICON-CH's runs from about 3 to 7–9 min on the box). AROME and ICON-2I over all of
   `alps` too (their footprints cover it), or only where pinned? Proposed: build second-tier models only where they
   are first-tier for nobody but useful (AROME over France's part, ICON-2I over Italy's): that is a per-model build
   area, `buildIn`, a small exception to keep the box's cost down.
4. **SLF and Varsom on EAWS**: the same content as their own APIs? If so, SLF's adapter could go too.
5. **Packs across borders** (decision H, for later rework): two maps clipped at the border, or one; one weather
   model for the whole box, or each side its own.
