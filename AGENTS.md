# Notes for coding agents

Read [README.md](README.md) for what the app does, [apps/app/README.md](apps/app/README.md) and the READMEs in
each package and service for where each feature lives and how it works, and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
for why. This file is how to work here.

## The project

Whitelark is a POC map app for ski touring and mountain trips in Jotunheimen – Hemsedal (Norway): terrain, weather,
avalanche forecast and field observations on one map, offline-first, for the web and iOS (Capacitor).

pnpm monorepo, TypeScript everywhere, React 19, MapLibre GL JS 6, Vite.

### What it is for (the why, in README.md "Why Whitelark")

Let these weigh in on design choices:

- **Free data, free app.** Everything rests on open public data. Prefer open sources with clear licences. Every source
  is credited. Nothing goes in that would make the app depend on a paid or closed source the user didn't choose.
- **One app for all seasons, sports and countries.** Ski touring is the first use, not the only one: hiking, paddling
  and paragliding should fit too. Don't hard-wire a feature to one sport or one country. Sports and regions are
  configuration (views, `packages/core/src/sources.ts` `REGIONS`), and a new country is new adapters, not a new app.
- **Configurable, but quiet.** Each sport and person needs different things, and no more. Any new feature can be turned
  off, ideally belongs in a view, and starts hidden unless most users of that view need it.
- **Self-hostable.** The code is open source under AGPL-3.0 (`LICENSE`). Only add code and dependencies whose
  licence is compatible with it: MIT, BSD, ISC, Apache 2.0, MPL, LGPL and GPL-3.0 are fine; GPL-2.0-only,
  noncommercial and proprietary ones are not. Anyone must be able to run the whole stack from this repo with the docs
  (`infra/README.md`): no hidden services, no secrets in the app, keyed sources only through our servers. A hosted
  version at whitelark.app is paid for by sponsors and donations. If paid features ever come, they pay for hosting
  only, and the code stays open.
- **Open to contributors.** Write code and docs so someone new can add their sport's layer or their country's source
  (`packages/adapters/README.md`, "Adding a data source").

| Path                  | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/core`       | Domain types, ports and pure logic. No DOM, no fetch, no upstream field names. The base maps, one file each in `src/maps/<country>/` (its README).                                                                                                                                                                                                                                                                                                                                                                             |
| `packages/adapters`   | One file per upstream API, translating it into core types, in a folder per provider's country (`global/`, `norway/`, `sweden/`; helpers in `common/`). The only place that knows Varsom, Regobs, Open-Meteo, seNorge, SMHI or RainViewer formats.                                                                                                                                                                                                                                                                              |
| `packages/windmodel`  | The local wind solver, pure TypeScript, no dependencies.                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `packages/log`        | The log every program uses, with pino behind it, and the list of what may be in a line (its README).                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `services/ingest`     | Wires adapters, writes the conditions bundle to `apps/app/public/data/<area>/`.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `services/wind`       | HTTP service for the wind model (port 5200).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `services/conditions` | The builder: weather tiles, daily products, stations and a core file per region (Norway, Sweden, Switzerland), made ahead and written to the bucket (`pnpm conditions`). It answers nothing. See `docs/PLAN-norway.md`, `docs/PLAN-regions.md` and `docs/PLAN-one-read-path.md`.                                                                                                                                                                                                                                               |
| `services/edge`       | The Cloudflare Worker, the app's one front door: the hosted app's files, and the whole `/api`: `/api/conditions` (built ahead, the point card's cells, stations) and `/api/tilesets` (our prebuilt map tile sets) from the bucket over the S3 API, `/api/relay` (providers' map tiles the app can't read itself: IGMI), `/api/routes` (ready-made routes, live from their sources), `/api/closed` (areas closed to people, likewise), `/api/wind` passed on to `WIND_ORIGIN`. Also runs locally in Docker Compose (port 8787). |
| `services/accounts`   | The accounts Worker: signing in (Better Auth), sync and hearts.       The only part that reaches the accounts' database. The main Worker passes `/api/account` on to it. See `docs/PLAN-accounts.md`.                                                                                                                                                                                                                                                                                                                          |
| `infra`               | Docker Compose for the conditions stack: our own Open-Meteo, a bucket, the builder and the Worker (`infra/README.md`). `API_S3_*` in `infra/.env` points the Worker at another bucket.                                                                                                                                                                                                                                                                                                                                         |
| `apps/app`            | The UI. All MapLibre code in `src/map/`; storage in `src/data/`.                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `pipeline/packs`      | Python (uv): builds the map tile sets we host. What we know of a mapping agency (addresses, files, codes) is in `sources/`, a file each; what our map of a country shows is in its `build_*` script.       Packs are built on the device.                                                                                                                                                                                                                                                                                      |

## Commands

```bash
pnpm install
pnpm ingest      # fetch live data into apps/app/public/data (≈ 40 s); needed before the app shows anything
pnpm dev         # app on http://localhost:5199 (.claude/launch.json entry "app")
pnpm test        # node:test via tsx, in core and adapters
pnpm typecheck   # every package
pnpm format      # Biome over TS, JSON, CSS, Markdown and YAML (ruff over pipeline/packs when uv is there); format:check only checks
docker compose -f infra/docker-compose.yml --profile sync up -d --build   # conditions stack, the Worker's /api on :8787
pnpm wind        # the wind model on :5200, passed on by the Worker (hidden in the app when not running)
```

Single package: `pnpm --filter @whitelark/core test`, `cd apps/app && npx tsc --noEmit -p .`.

## Working agreements

- **Work on `main`.** Commit only when the user asks ("commit", "commit and continue"). End commit messages with the
  co-author line the session gives you. `main` on GitHub is protected: others come in by pull request with CI
  (`.github/workflows/ci.yml`: format, typecheck, test, app build) passing; the maintainer may push directly. Before
  pushing, run the same locally, so `main` stays green.
- **Formatting is Biome's** (`biome.json`, `docs/PLAN-format.md`): `pnpm install` installs a pre-commit hook
  (lefthook) that formats the staged files, and CI runs `pnpm format:check`. Don't hand-format against it. A commit
  that only reformats goes in `.git-blame-ignore-revs`.
- **Commit messages and PR titles are Conventional Commits** (`commitlint.config.js`): `type(scope): what changed`,
  e.g. `feat(app): …`, `fix(adapters): …`, `chore: …`; types feat, fix, refactor, perf, docs, style, test, build, ci,
  chore, revert. The commit-msg hook checks commits; `.github/workflows/pr-title.yml` checks the PR title, which the
  squash merge puts on `main`.
- **Ask, then build in steps.** For a big feature, write a plan in `docs/PLAN-<feature>.md` first, with a Decisions
  section the user confirms; keep its Status section current.
- **Verify in the browser** (the dev server, built-in browser) before calling UI work done. Debug hook:
  `window.whitelarkMap` (the MapLibre map). Simulate a tap with
  `m.fire('click', { lngLat, point: m.project(lngLat), originalEvent: {} })`. GeoJSON source data sits at
  `m.getSource(id)._data.geojson`.
- **Log with `packages/log`, not `console`** (scripts that talk to whoever runs them excepted): a fixed message, the
  error in `err`, and nothing about who or where a person is. `core`, `adapters` and `windmodel` don't log. An answer or a
  request that fails and is carried on from still gets a line (`fail` in the Worker, `requestFailed` in the app).
- **Keep docs in step:** the README next to the code (the app's features in `apps/app/README.md`; the front README
  only for what a newcomer must know), a note for the next release (below), and the plan's status.
- **Release notes:** each PR that users would notice adds its own file in `apps/app/release-notes/next/`, named
  after the change (`austria-stations.md`): `- ` lines in the app's plain words, and `infra` front matter when a
  self-hosted stack must do more than pull new images (format in that folder's README). Never pick an id, never
  edit a past release's file. CI warns on a PR that changes `apps/` or `services/` without a note; the label
  `no-release-note` is for work users won't notice.

## Releasing

A release is a tag `v<id>` on `main`, where `<id>` is the newest file in `apps/app/release-notes/` (`0.65.md`).
Only the maintainer releases: on an up-to-date `main`, `pnpm release` takes the next id and today's date, asks for a
title, joins the notes in `next/` into `<id>.md`, deletes them, commits, tags `v<id>` and pushes `main` and the tag
together (it refuses with no notes). The tag starts `.github/workflows/release.yml`: the checks of `ci.yml` and that
the tag is the newest id, the conditions image for amd64 and arm64 on GHCR with a signed provenance attestation, and a
GitHub release with the notes and `release.json` (the entry as JSON, infra marks included). The app's build writes
`version.json` (`{"version":"<id>"}`), the version the settings show. Deploying whitelark.app is a step of its own,
kept apart from this repo. Using the image: `infra/README.md`, "Use the published image".

## UI principles (from docs/ROADMAP.md)

1. Readable outdoors first: high contrast, thin borders, colour only where it carries data.
2. Symbols over text, but never a symbol without an explanation: a tooltip, a legend, or words in parentheses.
   Longer explanations and disclaimers go behind the "i" helper (`ui/InfoTip.tsx`: hover or tap to read), with at
   most a short line on screen.
3. Absolute colour scales (`packages/core/src/scales.ts`): a colour always means the same amount. No auto-ranging.
4. Time is the main control: one slider drives everything.
5. Graphs over tables; numbers on demand.
6. Customisable, and saved as views. Views double as activities and bake in their whole configuration
   (`apps/app/src/views.ts`); new view fields need a default in `complete()` so old saved views still load.
7. Minimal overlays: the middle of the map stays free.

Buttons: always `Button` / `ButtonGroup` from `ui/Button.tsx` (icon or word, `label`, `on`, `small`), never a raw
`<button className="ib">`; one choice of several is `Segmented`. Text controls are `Chip` (a word, a small action or
choice) and `Tile` (a picture over its name), also from `ui/Button.tsx`, never a raw `<button className="chip">`.

Styles: one plain CSS file per component, next to it and imported by it (`ui/Footer.tsx` → `ui/Footer.css`), with
one level of nesting (parts, states such as `&.on`, and the phone rule inside its rule). No `&`-built class names, so
every class can be found in full. `styles.css` is only the base (themes, variables, layout, elements, phone sizes).
Load order: MapLibre's CSS, `styles.css`, the components, `touch.css` last (it overrides on purpose). Between
components, win with a more specific selector, not with import order. The phone breakpoint is `720px`, written out
(CSS can't use a variable in `@media`), and it is the only one.

Keep the UI clean: a label or a short line, no paragraphs on how something works, what we store or who sees it. That goes in the
docs (`PRIVACY.md` for personal data), with a link where one is needed.

**Labels, help texts and release notes say what a thing is, not how it is made.** One short sentence. Zoom levels, scales,
data sets, methods and exceptions go in the README next to the code. Only what someone needs to use it safely stays (such as
"not a judgement of a slope"). Our own maps are never "drawn by us" or "redrawn": write "Vector map based on data from
Kartverket", and name them "Kartverket (vector)".

Writing style in the UI and docs: plain, short sentences, the user's words, no jargon without an explanation.

## Domain notes worth knowing

- **Avalanche insight** is one switch in the view state (`avalanche`), on by default November to May
  (`avalancheSeason`). Every avalanche feature must check it; `AVALANCHE_FEATURES` in `ui/symbols.tsx` lists the map
  features it gates.
- **Snow profiles** follow NVE's field handbook (2025, https://www.varsom.no/media/tdji3mss/nve-felthandbok-2025.pdf)
  and IACS 2009. Hardness index F− = 1 … I+ = 18. Persistent weak layers: FC, DH, SH. Stability classes exist only for
  ECT and Rutschblock (dry snow). Plain-language text must sit next to the original notation and never read as an
  assessment of a slope (`INSIGHT_NOTE`).
- **Observers' free text is never translated.** Adapters may map fixed keywords.
- **Regobs units:** depths and snow depth in metres, grain size ×100 → mm, aspects as an 8-bit string from N
  clockwise, `ExposedHeightComboTID` 1 above / 2 below / 3 outside / 4 between (same as Varsom).
- **Weather heights:** Open-Meteo moves the 2 m temperature from the model's cell height to the point's own
  height (a 90 m terrain model, the response's `elevation`) at about 0.65 °C per 100 m; other values stay as the model
  gives them. The app does no further height correction. `elevation=nan` would give the model's own cell height.
- **Freezing level and cloud** come from pressure-level columns (`packages/core/src/atmosphere.ts`). MET Nordic has no
  levels of its own: the adapter fetches ECMWF's 0.25° grid columns once each and spreads them to the 1 km points.
- **Weather tiles** go from level 0 (about 1.1 km) to 5 (36 km); each level up doubles the cell. Each model has a
  finest level from its grid (`finestLevel`): 0 for MET Nordic and ICON-CH, 3 (`BASE_LEVEL`, 9 km) for the others.
  The builder fetches the finest level and fits the coarser ones from it. Plans written before 2026-12-11 number the
  levels from −3 to 2: add 3.
- **Open-Meteo syncs** (`infra/open-meteo/docker-compose.yml`): each data set in exactly one sync. Two syncs on the
  same data set over different boxes skip each other's box, and the server then reads empty values.
- **Offline:** conditions bundle in the Cache API, map packs in OPFS. Nothing in pack mode may hit the network.

## Choosing a country's base map

The maintainer's rule (2026-12-28, `docs/PLAN-map-controls.md`; before, the paper map came first up close). For a new country:

1. **A vector map at every zoom**, which we build from the mapping agency's open data (`pipeline/packs`) and draw in the app
   (`apps/app/src/map/vector/`): sharp at every zoom, no logos, small to send, and it can change look (Winter, Night). It is what
   the app shows unless a view prefers paper maps. Switzerland's is built for one area so far (`docs/PLAN-switzerland-map.md`).
2. **The agency's traditional paper map beside it**, if it is open data and its terms let us use it (host it, and keep it on a
   device for packs). It holds what vector data usually lacks: drawn rock and cliffs, and small features of the terrain.
   Switzerland (swisstopo), Austria (BEV, from zoom 13), Norway (Kartverket) and Italy (IGMI's web map) have one. France's (IGN's SCAN
   25) is ruled out by its licence; for Italy's sheets we found no open licence.
3. **OpenTopoMap** shows wherever a country has no map of its own.

For the vector maps:

- **Only what the agency's data holds.** Take all it has that helps outdoors (rock, scree, crevasses, avalanche barriers,
  huts, springs, crosses, spot heights). Leave out what it lacks: don't trace it from pictures, work it out from the
  terrain or fill it in from OpenStreetMap. All three were tried and dropped: OpenStreetMap's cliffs lay round flat ground
  by lakes. A gap is better than a wrong cliff.
- **The country's paper map is the benchmark** (`papers.ts`): people know its colours and signs, and ours should hold as much. Compare them side by side.
- **Say in the country's plan** (`docs/PLAN-<country>.md`) which maps were looked at, their licences, and what ours lacks.
- **Try one region first**, look at it in the browser beside the paper map, then build the country. Ask the maintainer
  before downloads over 1 GB and before any upload to the live bucket. Don't keep the downloads.

## Adding place names to the search

The maintainer's rule (2026-12-22, `docs/PLAN-search.md`): **only official, live search services**, asked through the
Worker. No index of our own built from a download: it would have to be kept up to date. A country without such a service
is left out, and coordinates still work there.

- **Look past the national agency.** A state or province may have its own (Tirol, South Tyrol). Say in the source's
  `part` (`packages/core/src/sources.ts`) when it covers only a part of the country, so that the app says so.
- **Try real searches first:** it must answer well within the Worker's 3 seconds, and its licence must be open.
- **Left for later: the rest of Austria.** Checked 2026-12-22: BEV has the names only as a download, and basemap.at has
  no search; Austria's INSPIRE catalogue lists a live names service for Tirol only (the other states' own servers were
  not searched one by one). Look again when BEV, geoland.at or another state (Salzburg, Vorarlberg, Styria, Carinthia) opens one. Then it
  is one more adapter next to `packages/adapters/src/austria/tirol.ts`.

## Tests

`node:test` with `assert/strict`, run by tsx (`packages/*/test/*.test.ts`). Adapter tests use saved real responses in
`packages/adapters/test/fixtures/` with personal names removed. When decoding real-world data, run the code over a
batch of real records (a scratch script) and read the output; the unit tests alone missed most of the decoder's
problems.
