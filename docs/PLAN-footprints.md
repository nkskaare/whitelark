# Plan: footprints, not countries

Before France and Italy (`docs/PLAN-france.md`, `docs/PLAN-italy.md`). Today a **region is a country**, and each
country lists its sources per port (`packages/core/src/sources.ts`, `REGIONS`, `prefer`). That fits maps, which are
national, but not weather models or avalanche forecasts. ICON-CH covers the Alps as one block, and EAWS's
micro-regions are one set across Europe, published by many services. With France and Italy the country frame starts to
cost: each country repeats the same weather list, the build area is pieced together from country boxes, and the
Euregio's bulletin (Tirol, South Tyrol, Trentino) has to be split between two countries' adapters.

The idea: **each source has its own footprint, and a place takes whatever covers it.** Countries stay, but only for
what really is national: the topo map, place names, and credits.

## Status

- 2026-12-20: drafted, from a read of how regions drive the builder and the app. Decisions proposed, **not
  confirmed**. France and Italy wait for this.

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

## The idea: three kinds of shapes

All of them are named polygons in `packages/core` (`outlines.ts` grows into a small shape library), tested the same
way (`inShape`, `kmToShape`, `boxAgainstShape`, as `inRegion` and its siblings today).

1. **Countries** (and provinces where a map is a province's, as South Tyrol's): Natural Earth's outlines, as today.
   For: a national map's `area` and `fills`, place-name sources, credits. Nothing else.
2. **Footprints**: where a source has data. Each catalog entry's `coverage` becomes a footprint: `'world'`, boxes as
   today, or a named shape. For a weather model, its domain (ICON-CH's rotated grid, AROME's box, MET Nordic's). For
   an avalanche service, the union of its micro-regions (comes with its data, so in the catalog only roughly). For a
   station network or a daily product, its own area (seNorge's grid is Norway, SNOWGRID's Austria).
3. **Build areas**: where our builder makes things ahead, because people go there. `nordic` (Norway and Sweden, as
   today), `alps` (from Nice to Vienna and Ljubljana), later `pyrenees`, `apennines`, `tatras`. A build area is the
   one knob for cost: the builder builds each source over its footprint ∩ the build areas. Self-hosters pick theirs
   (`BUILD_AREAS`, as `BUILD_REGIONS` today).

A place then gets, per port: the **first source in that port's one global list** whose footprint covers it and that
is available. No per-country lists.

| Port                | Global order (proposed)                                                                                      | Footprint                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------- |
| Weather             | `met-nordic, icon-ch, arome, icon-2i, icon, ecmwf, gfs` (finest first; the second-tier models stay pickable) | each model's domain         |
| Wind aloft          | `icon, ecmwf, gfs`, except **Nordic: `ecmwf` first** (today's Norway and Sweden)                             | each model's domain         |
| Avalanche           | every service; footprints don't overlap (EAWS's micro-regions), so order doesn't matter                      | the service's micro-regions |
| Observations        | `regobs` (later others)                                                                                      | Regobs: Norway and Sweden   |
| Stations            | all networks that cover the place, merged as today (`mergeStations`)                                         | each network's area         |
| Daily, snowpack, UV | `senorge`, `snowgrid`, `met-nordic-daily`, `uv-daily`                                                        | their grids                 |
| Map                 | unchanged: national maps by country, stacked (`basemaps.ts`)                                                 | countries (and provinces)   |

Where one area needs another order (aloft in the Nordic area), the **build area** carries the override, not a
country. That is the only per-place preference left, and the plan expects few.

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
- **New countries**: a country is a map, place names and credits. Weather and avalanche come for free wherever a
  footprint and a build area already cover them: Bavaria and Slovenia would get ICON-CH and their forecasts by adding
  two EAWS ids and growing `alps` a little (`docs/RESEARCH-germany-slovenia.md`).

## Decisions (proposed, to confirm)

- A. **Three kinds of shapes** (countries, footprints, build areas) in `packages/core`, one shape library, one set
  of tests. `Region.prefer` goes; `REGIONS` stays as the country list for maps and names.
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
  the four and checks that the model, aloft source, avalanche service, stations and daily products picked are the
  same before and after.
- H. **Offline packs are a box the user draws, plus a forecast length.** The user picks a box on the map and how far
  ahead the weather should reach (say 2 or 5 days). Only the tiles inside the box are downloaded, as packs do today
  (Davos's): a country decides which map, never how much of it. From the box we work out the rest, by shape:
  - **the map**: the national maps whose country shapes meet the box, stacked as online (Auto), with the open map
    under them; the pack builder's `--country` goes;
  - **the terrain**: the finest open terrain model whose shape covers the box, else the global one;
  - **the weather**: the model Auto picks over the box (the first in the global list whose footprint covers it), its
    tiles for the box and the chosen hours, bundled with the map, plus the avalanche parts and stations in the box.
    **Border boxes are noted for later rework**: a box across two national maps, or across two models' footprints
    (ICON-CH's edge, MET Nordic's), needs a rule (both maps, each clipped to its country; one model for the whole box,
    or each side its own). The first version takes the model at the box's centre and every map that meets the box.
- I. **Self-hosters**: `BUILD_AREAS` replaces `BUILD_REGIONS`; old values map over (`no`, `se` → `nordic`; `ch`, `at`
  → `alps`), with a release note's `infra` mark.

## Steps

1. **Shapes and the picker (A, D, G).** The shape library; footprints on the catalog; build areas `nordic` and `alps`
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

1. **The `alps` shape**: our own polygon (proposed), or an existing perimeter such as the Alpine Convention's (to
   check its licence)? Ours can include the plains we want (Swiss Plateau) and leave out the ones we don't.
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
