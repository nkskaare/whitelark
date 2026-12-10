# Notes for coding agents

Read [README.md](README.md) for what the app does and where each feature lives, and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for why. This file is how to work here.

## The project

Snowy is a POC map app for ski touring and mountain trips in Jotunheimen – Hemsedal (Norway): terrain, weather,
avalanche forecast and field observations on one map, offline-first, for the web and iOS (Capacitor).

pnpm monorepo, TypeScript everywhere, React 19, MapLibre GL JS 6, Vite.

| Path | Rule |
|---|---|
| `packages/core` | Domain types, ports and pure logic. No DOM, no fetch, no upstream field names. |
| `packages/adapters` | One file per upstream API, translating it into core types, in a folder per provider's country (`global/`, `norway/`, `sweden/`; helpers in `common/`). The only place that knows Varsom, Regobs, Open-Meteo, seNorge, SMHI or RainViewer formats. |
| `packages/windmodel` | The local wind solver, pure TypeScript, no dependencies. |
| `services/ingest` | Wires adapters, writes the conditions bundle to `apps/app/public/data/<area>/`. |
| `services/wind` | HTTP service for the wind model (port 5200). |
| `services/conditions` | Weather tiles and the national core file for all of Norway, cached, within the sources' limits (port 5201, `pnpm conditions`). See `docs/PLAN-norway.md`. |
| `infra` | Docker Compose for the conditions stack: our own Open-Meteo, a bucket, the builder and the API (`infra/README.md`). |
| `apps/app` | The UI. All MapLibre code in `src/map/`; storage in `src/data/`. |
| `pipeline/packs` | Python (uv) offline pack builder. |

## Commands

```bash
pnpm install
pnpm ingest      # fetch live data into apps/app/public/data (≈ 40 s); needed before the app shows anything
pnpm dev         # app on http://localhost:5199 (.claude/launch.json entry "app")
pnpm test        # node:test via tsx, in core and adapters
pnpm typecheck   # every package
docker compose -f infra/docker-compose.yml --profile sync up -d --build   # conditions stack, API on :5201
```

Single package: `pnpm --filter @snowy/core test`, `cd apps/app && npx tsc --noEmit -p .`.

## Working agreements

- **Work on `main`.** Commit only when the user asks ("commit", "commit and continue"). End commit messages with the
  co-author line the session gives you.
- **Ask, then build in steps.** For a big feature, write a plan in `docs/PLAN-<feature>.md` first, with a Decisions
  section the user confirms; keep its Status section current.
- **Verify in the browser** (the dev server, built-in browser) before calling UI work done. Debug hook:
  `window.snowyMap` (the MapLibre map). Simulate a tap with
  `m.fire('click', { lngLat, point: m.project(lngLat), originalEvent: {} })`. GeoJSON source data sits at
  `m.getSource(id)._data.geojson`.
- **Keep docs in step:** the README section for the feature, the release notes (`apps/app/src/releaseNotes.ts`, newest
  first; a new id shows a dot on the settings gear), and the plan's status.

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
- **Weather values** are at the model's ground height; no elevation correction yet.
- **Offline:** conditions bundle in the Cache API, map packs in OPFS. Nothing in pack mode may hit the network.

## Tests

`node:test` with `assert/strict`, run by tsx (`packages/*/test/*.test.ts`). Adapter tests use saved real responses in
`packages/adapters/test/fixtures/` with personal names removed. When decoding real-world data, run the code over a
batch of real records (a scratch script) and read the output; the unit tests alone missed most of the decoder's
problems.
