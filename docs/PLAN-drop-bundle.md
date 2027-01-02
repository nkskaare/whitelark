# Plan: drop the fixed area's bundle

From the user (2027-01-01): the app should be agnostic of place, yet Jotunheimen – Hemsedal still loads first. Find
what is left of the prebuilt weather and remove it. `docs/PLAN-packs.md` (decision G) kept this bundle as the offline
fallback "until a later plan drops it": this is that plan.

## Status

- 2027-01-01: drafted from a read of the code. Decisions A–F **confirmed** by the user, B without a fallback for older
  builders: this is pre-release, and things may break.
- 2027-01-01: **step 1 done.** Each model in the manifest has `vars` and `hours` (`RunContents` in core), read from the
  run's coarsest tiles, where only values count: a tile names every variable of its group, also those the model lacks
  (ICON-CH's cloud base). The hours include where the steps widen to 3 hours, which the time track needs. A model has
  them from its first run built by the new builder. A run with no
  values at all no longer replaces the last one. Tested through the builder with a stand-in source; a real build is still
  to be seen (Open-Meteo's public API was over its daily limit here).
- 2027-01-01: **steps 2 and 3 done**, checked in the browser with made-up weather, and real avalanche forecasts and
  stations. What differs from the plan below:
  - No `Conditions` type: `fieldAt` and `windAt` take the daily grids, `timeRange` and `hasLayer` the manifest. Nothing
    needed the whole.
  - Daily products say their first and last day (`from`, `to` in `ManifestDaily`), for where the time track starts.
  - `readableManifest` leaves out the weather of a manifest from before the new fields (the last copy on a device, an
    older pack), instead of failing on it.
  - The map told its camera only once all its tiles were in, and the weather waited for that (the bundle hid it). It now
    tells it at once.
  - Done ahead: the messages of decisions A and D (step 4), and from step 5 the app's `bundleStore.ts` and `DataPanel`,
    which nothing used any more, and the clearing of their cache and setting.
- 2027-01-01: **steps 4 and 5 done.** A new manifest from the service clears the tiles and core files it no longer names
  (`namedBy` in core, `dropOldFiles` in the app); the cells of places looked at stay, one answer a place. `services/ingest`
  and all that belonged to it is removed. Left: `grid()` and `daily()` of the weather adapters, and their ports, which
  only the ingest called. The rollout below is the maintainer's.

## Today

At every start, wherever the map is, `App.tsx` loads the bundle `jotunheimen-hemsedal`: avalanche forecasts,
observations, up to four weather models and daily history for one box of 1.2° × 1.7°. `pnpm ingest` makes it, and each
deploy of the web app ships a new one.

The live data has since taken over (weather and daily tiles, core files, the point card's cells), but the app still
stands on the bundle:

| What                                    | How it uses the bundle                                                                                         |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Starting                                | The loading screen stays until it is in. If it fails and no copy is saved: an error, even if the service works |
| The map's weather                       | Its grid is drawn while tiles load, and for a layer the tiles lack                                             |
| The time track                          | Start and end come from its days and hours until tiles are in, and always when no weather layer is on          |
| The model list, Auto                    | Adds its models to the service's. Whether a model has a layer is judged from its grids                         |
| "No forecast here has …"                | Judged from its models, also in the Alps                                                                       |
| Point card, graphs, station card, route | Its grid stands in until the cells around the point are in, also far outside its box                           |
| Forecasts and observations              | Shown until the core files near the map are in                                                                 |
| Wind aloft                              | Its columns inside its box, when there are no tiles                                                            |
| "data … old"                            | Its age, which on the web is the age of the last deploy, not of the weather shown                              |
| "Conditions data kept offline"          | Picks which of its parts to keep (`DataPanel.tsx`)                                                             |
| Old packs without weather               | Their only weather                                                                                             |

Not part of this: where the map opens. That is the last place on this device, else a guess from the time zone
(`startPlace.ts`), which for Norway is a view of the country centred near Jotunheimen.

## Proposal

1. **The app starts from the map, not from data.** The loading screen goes when the map can show. Weather, forecasts
   and cards fill in as they arrive, each with its own "loading", "offline" or "no data here".
2. **Everything reads from the service or the open pack.** One object, `Conditions` (regions, forecasts, observations,
   weather, daily), replaces `AreaBundle` in core and the app. It has no area, and every part may be empty.
3. **The manifest says what each model has**, so nothing has to be guessed from a grid (decision B).
4. **The bundle, its maker and its settings go**: the code, the deploy step, the docs, and the copy on people's devices.

## Decisions (confirmed 2027-01-01)

- **A. Offline without a pack: what this device has already fetched, and a hint.** The manifest, core files, tiles and
  cells seen are already kept in the Cache API and answer offline. Where there is nothing, the map shows with "No
  weather saved here" and a way to make an offline area. This loses one thing: Jotunheimen's weather offline for
  someone who never opened it there.
- **B. The builder adds to the manifest, per model: the variables it has, and its first and last hour.** Always there:
  no fallback for a manifest without them (the user). The other way, without touching the builder: always load one coarse
  tile group just to learn the hours. That is more to download, and still leaves the variables unknown.
- **C. Old weather tiles are cleared from the device.** Today nothing removes them: each run has its own addresses in
  `whitelark-conditions-v3`, so the cache grows with every run seen. As it becomes the only offline copy outside packs,
  it should be tidy: when a new manifest is in, drop tiles and core files it no longer names. Keep the runs it still
  lists, since another open tab may be reading them.
- **D. Packs without weather show the map only**, with a line saying to make the area again. These are the maintainer's
  prebuilt packs from before December 2026, no longer offered. A pack with weather from before step 1 has a
  manifest without the new fields: it needs "Update weather" once.
- **E. "Conditions data kept offline" goes, with nothing in its place.** Packs are how someone chooses what to keep.
- **F. Running the app from a checkout needs the conditions stack, or another Worker.** Today `pnpm ingest && pnpm dev`
  is enough to see weather. After this, `pnpm dev` alone shows the map, and weather needs Docker Compose (`infra/`) or
  `WORKER_URL` set to a running one. This is the real cost, and it falls on new contributors. Proposed: accept it, and
  say both ways in the front README. Whether whitelark.app's Worker may be named there is the maintainer's call, as it
  adds load. The other way: keep `services/ingest` for development only, which keeps a second read path alive.

## Steps

Each step leaves the app working, and can be its own pull request.

1. **Manifest.** The fields of decision B in `ManifestModel` (`packages/core/src/tiles.ts`), written by the builder
   (`services/conditions`), with tests. Released first: the app of step 3 needs every model built once by the
   new builder.
2. **Core without an area.** `Conditions` in place of `AreaBundle`; `timeRange` and a new
   `hasLayer(model, layer)` work from the manifest. Tests for: nothing loaded, no weather layer on, a pack.
3. **The app off the bundle.** In `App.tsx`:
   - remove the load and the early returns that wait for it or report its errors;
   - the map's layers read tiles only, and show nothing until there are some;
   - Auto, the model list and "No forecast here has …" read the manifest;
   - the point, station and route cards open at once with what they know (height, slope, sun, the station's own
     measurements), and their weather fills in when the cells arrive. They never show another place's weather;
   - wind aloft from tiles only, and its "offline is only in …" text goes;
   - the "data … old" stamp tells the age of the model shown, or of the pack.
4. **Offline.** The messages of decisions A and D, and the clearing of decision C.
5. **Remove.**
   - App: `data/bundleStore.ts`, `DataPanel.tsx` and its CSS. `nameMigration.ts` (or next to it) deletes the cache
     `whitelark-bundles-v3` and the setting `whitelark.parts.skip` from people's devices.
   - Core: `areas.ts`, `Area`, `AreaBundle`, `BundleIndex`, `BundlePart`. `CorePart` stays (the core files use it).
     `tiles.test.ts` uses `AREAS` for a box: write the box out there.
   - `services/ingest`, `pnpm ingest`, and `ingest` in `packages/log`'s list of services.
   - `services/edge/deploy.sh`: the ingest, its weather check, `SKIP_INGEST` and `OPEN_METEO_URL`.
   - `/data/*` in `apps/app/public/_headers`, `apps/app/public/data/` in `.gitignore`, and what `vite.config.ts` does
     for that folder.
   - Docs: `AGENTS.md`, the front README, the READMEs of `apps/app`, `services/edge` and `packages/adapters`,
     `docs/ARCHITECTURE.md`, and the status of `docs/PLAN-packs.md`. Older plans stay as history.
   - Release notes: one for users, with `infra` front matter for the builder's new manifest fields.

## Rolling out

- **Builder before app.** The app of step 3 doesn't work with an old manifest (decision B): deploy it once every model
  has a run from the new builder (ECMWF's come every 6 hours).
- **Older apps.** An iOS test build, or a tab left open, still asks for `/data/jotunheimen-hemsedal/`. With a saved copy
  it goes on with that, ageing; without one it shows its error. Update test devices together with the deploy.

## Checks

Tests, typecheck, format and the app build, then in the browser:

- First visit with empty storage, in Norway, in Switzerland and outside the built regions. No request goes to `/data/`.
- The Worker stopped: the map opens, and says that the weather is missing.
- Offline after a visit to Davos: Davos still has its weather. Elsewhere, the hint.
- No weather layer on: the time track still works.
- A point, a station and a route on a slow connection: no weather from another place, and no jump in the track.
- A pack with weather, and an old one without, both offline.
- Time from opening to a usable map, and bytes downloaded, before and after.
