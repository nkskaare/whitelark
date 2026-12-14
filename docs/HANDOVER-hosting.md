# Handover: hosting (2026-12-14)

Where things stand before we put Whitelark (renamed from Snowy, `docs/PLAN-rename.md`) on real servers. Read this,
then `infra/README.md` (the stack as it runs locally) and "Hosting (later)" in `docs/ROADMAP.md` (what we already
know about running it in the cloud).

## What runs today, all on one Mac

| Piece | Where | Port | Cloud shape (from `infra/README.md`) |
|---|---|---|---|
| The app (web) | `apps/app`, `pnpm dev` (Vite) | 5199 | static files on a CDN |
| The app (iOS) | Capacitor, `pnpm build:native` | – | reads `VITE_DATA_BASE`, `VITE_TILES_URL`, `VITE_WIND_URL` at build time |
| Conditions API | `services/conditions` | 5201 | container service, any number of copies |
| Conditions builder | `services/conditions` | – | one long-running or scheduled job |
| Our Open-Meteo + 3 syncs | `infra/open-meteo` | – | one machine with a disk (~10 cores per instance) |
| Bucket | SeaweedFS | – | S3, R2 or GCS, CDN in front |
| Tile cache origin | `services/tiles` | 5203 | container service, or the CDN's rewrite |
| Tile cache | nginx, `infra/tiles` | 5202 HTTP, 5204 HTTPS+HTTP/2 | the CDN |
| Wind model | `services/wind` | 5200 | container service (not in the Compose stack yet) |
| Area bundle | `pnpm ingest` → `apps/app/public/data/<area>/` | – | a scheduled job writing to the bucket? (not decided) |

Regions: Norway, Sweden, Switzerland (`packages/core/src/sources.ts`, `REGIONS`).

## Secrets

Only server-side, in `infra/.env` (git-ignored): `FROST_CLIENT_ID` (MET Norway's station API) and any
`TILE_KEY_<NAME>`. Keyed sources always go through our servers, never the app. History was checked before the first
push: no keys in git.

## Decided already

- The app must work offline from packs and the cached bundle; nothing in pack mode may hit the network.
- Map and terrain tiles go through one shared cache (CDN) with year-long, immutable headers; the origin fetches each
  provider tile once (8 at a time per provider, 64 for AWS S3), with a User-Agent naming Whitelark (whitelark.app).
- Weather tiles named by run are immutable and suit the same CDN (roadmap, "Weather tiles on the CDN too").
- HTTP/2 (or 3) matters: over HTTP/1.1 the browser's 6 connections per server were the bottleneck (measured).

## Open questions for the hosting session

Answered in `docs/PLAN-hosting.md` (2026-12-14): a Hetzner box in Helsinki makes the data, Cloudflare (Pages, a
Worker, R2, the CDN) serves it, weather tiles packed as PMTiles. The questions as they stood:

1. Provider and region (near Norway): one VM with Docker Compose first, or containers + managed bucket + CDN?
2. Where the app's static build lives, and its domain (whitelark.app) and HTTPS.
3. How the area bundle (`pnpm ingest`) and the wind service run when hosted.
4. Open-Meteo's disk size and the syncs' bandwidth; scaling notes are in the roadmap.
5. Licences for a shared cache: Kartverket waits for permission; Esri and EOX stay direct.
6. iOS build settings for the hosted URLs (`apps/app/.env.native`).

## Loose ends from the last session

- The local station collector had no data for 00–04 UTC on 2026-12-14 (the Mac was probably asleep). Hosted, it should
  run without gaps.
- Swiss avalanche observations: none. Regobs covers Norway, Svalbard and Sweden only; SLF has no open feed (White Risk
  is their own app). Next step is an email to data@slf.ch, for the user to send, and a roadmap line.
- MapLibre: the 3D weather fix (`releaseAllRTT` after each canvas update) and the label-fade switch
  (`_fadeDuration`) lean on MapLibre 6.21 internals; recheck after an upgrade.
