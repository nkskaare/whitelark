# Plan: hosting, phase 2: the whole Cloudflare stack, fed from this Mac

Part of `docs/PLAN-hosting.md` (read that first: why Cloudflare, what PMTiles is for). Written 2026-12-14, to pick up
after phase 1 (weather and daily tiles as PMTiles archives behind `shared/tileStorage.ts`) is merged.

**Goal:** the app works from anywhere at `https://whitelark.app`, web and iOS. Everything built ahead (manifest,
weather and daily tiles, core files, the area bundle) is served by Cloudflare from R2 and its cache, so it is there
even while the Mac sleeps. What is made per request goes through a Tunnel to the Mac's Compose stack, and works while
the Mac is awake. The Mac is the box until phase 3 (`docs/PLAN-hosting-box.md`).

## How it gets deployed: tools, sign-ins, and the app first (added 2026-12-16)

Asked 2026-12-16: "get Whitelark up and running on Cloudflare; manual steps, or not if I authenticate the CLI? Or
Terraform?" This section answers that and adds a step 0: the web app alone on Cloudflare, before R2, the Worker's
`/api/*` code and the Tunnel (steps 2–8 below), so there is something at `https://whitelark.app` early.

### Tools compared

| | Wrangler (Cloudflare's CLI) | Terraform / OpenTofu, Cloudflare provider | The dashboard |
|---|---|---|---|
| Sign-in | `wrangler login` (browser, OAuth; the token stays in the user's home folder) | an API token the user creates, in an env var | the user's own browser |
| Deploys the app's files and the Worker | yes, its main job | not well: it can upload a script, but assets go through Wrangler anyway | by hand only |
| Custom domain, DNS record, certificate | yes, in the Worker's config (`custom_domain`) or `--domain` | yes | yes |
| R2 bucket, secrets, logs (`tail`) | yes | bucket yes; secrets as plain state | yes |
| Tunnel, Access, cache rules, the zone itself | no (`cloudflared` does tunnels) | yes, all of it | yes |
| Extra to look after | nothing: a dev dependency in the repo | a state file (holds secrets; must live somewhere safe) and a broad token | nothing, but nothing is written down |
| Licence | MIT / Apache 2.0 | Terraform BUSL (not open); OpenTofu MPL 2.0; provider Apache 2.0 | – |

**Proposal: Wrangler for everything it does, the dashboard for the few one-time steps it doesn't, no Terraform for
now.** Today's resources are one Worker, one custom domain and (in step 3) one bucket: all of them fit in one
`wrangler.jsonc` in git, deployed by one command. Terraform pays off once there are many rules to keep in step
(Access policies, cache rules, WAF, several zones); it adds a state file with secrets in it and a token with wide
rights. Phase 3 (the Tunnel and Access on the box) is the point to look again; if we do, it's OpenTofu (open licence),
with the state in the R2 bucket.

### What the user does once, by hand (Claude can't sign in, create accounts, accept terms or make tokens)

1. A Cloudflare account (free).
2. Add the domain `whitelark.app` to it (Free plan). At GoDaddy: DNSSEC off if on, then the two name servers
   Cloudflare shows. Wait for "Active" (usually within an hour, up to a day).
3. `pnpm deploy:login` in the repo: Wrangler opens the browser, the user signs in and allows it.
4. Later steps only: R2 switched on (asks for a payment method even on the free tier), an R2 API token for the
   builder (step 3), the Tunnel's token (step 6), Workers Paid if ever needed, a deploy token for GitHub (decision N).

### What runs from the repo once signed in

- `pnpm deploy:web`: builds the app for production, then `wrangler deploy`: uploads the files, creates or updates
  the Worker, and with a domain set, adds the DNS record and the certificate for it. Run again to deploy a new
  version; unchanged files are not uploaded again.
- Without a domain (before it's active, or for a self-hoster trying it out) the app is at
  `https://whitelark.<account>.workers.dev`.
- Later: `wrangler r2 bucket create whitelark`, `wrangler secret put …` (the user pastes the value into the prompt),
  `wrangler tail` for logs.

### The shape of step 0

- **Workers static assets, not Pages.** Cloudflare now builds new features into Workers and recommends them for new
  sites; Pages still works. With one Worker, the app's files and the later `/api/*` and `/data/*` code are one
  deployment on one hostname (decision I), and no route order between Pages and a Worker to get right. Requests for
  static files are free and don't count against the Worker's request limit. Limits: 20 000 files and 25 MiB per
  file; today's build is 25 files, the largest a 17 MB map pack. Bigger packs go to R2 when they come.
- **`services/edge`** (the package step 5 planned) gets it now: `wrangler.jsonc` (name `whitelark`, assets from
  `apps/app/dist`), Wrangler pinned as a dev dependency. Assets only at first, no script. Step 5 adds the script and
  `run_worker_first` for `/api/*` and `/data/*`.
- **No single-page fallback:** a path that isn't a file answers 404, so `/api/…` fails cleanly while nothing serves it
  (the app has one page and no routes).
- **Cache headers** in a `_headers` file: `/assets/*` (named by content hash) immutable for a year; everything else
  as Cloudflare's default (checked again on each load).
- **The domain comes from the environment,** not the config: `WHITELARK_DOMAIN=whitelark.app` in `infra/.env`
  (not a secret), passed as `--domain`. Unset, it deploys to workers.dev only. So a self-hoster changes no file.

### The app's build-time addresses in production

The web app asks its own origin for everything (`DATA_BASE` empty), so the hosted web build needs no address. What
needs care is that a production build on this Mac today would read `apps/app/.env.local`
(`VITE_TILES_URL=https://localhost:5204/tiles`). A committed `apps/app/.env.production` takes precedence over
`.env.local` in Vite and pins what the hosted build may use:

| Setting | Step 0 (the app alone) | Once the Worker serves `/api/*` (step 5–7) |
|---|---|---|
| `VITE_DATA_BASE` | empty (same origin) | empty |
| `VITE_TILES_URL` | empty: map tiles straight from the providers, as without the cache | removed: `/api/tiles` through the Worker |
| `VITE_WIND_URL` | default `/api/wind`: answers 404, the wind model says it can't reach the service | the same, through the Tunnel |

The native build (`--mode native`) doesn't read `.env.production`; its `VITE_DATA_BASE=https://whitelark.app`
comes with step 8. A self-hoster on another domain changes nothing for the web; for iOS, `.env.native.local`.

What a visitor gets in step 0: the map, packs, terrain and the area bundle as it was at deploy time; weather tiles,
the point card's `/cells`, stations and wind say they're unavailable. That fills in with steps 3–7.

### Decisions

Taken as agreed 2026-12-16, when the user added the domain to Cloudflare as step 0 describes (to revisit if not):

- **K. Wrangler plus a few dashboard steps; no Terraform or OpenTofu for now,** looked at again in phase 3.
- **L. Workers static assets** for the web app (one Worker, `services/edge`), instead of Pages (step 7 below changes
  accordingly).
- **M. Step 0 first:** the web app alone at `whitelark.app` (workers.dev until the domain is active), deployed from
  this Mac with `pnpm deploy:web`, before R2 and the Tunnel. The area bundle in it is the one `pnpm ingest` made just
  before (the deploy runs ingest first), so it is as fresh as the last deploy until step 4 moves it to R2.
- **N. GitHub Actions later,** after step 4: by then the bundle lives in R2 and a CI build needs nothing from this
  Mac. Then a workflow deploys `main` after CI passes, with an API token (Workers Scripts: Edit on this account) that
  the user makes and stores as a repository secret. Until then, deploys run from the Mac.

## What exists after phase 1

- The builder writes one PMTiles archive per model run and group, one per daily product and day, and single files
  for tiles made on request (`services/conditions/src/shared/tileStorage.ts`). Keys:
  `tiles/<model>/<run>/<format>/<group>.pmtiles`, `daily/<product>/<day>/<format>.pmtiles`, single files under
  `tiles/<model>/<run>/<format>/<group>/<level>/<x>/<y>.json`.
- `packages/core/src/pmtiles.ts`, pure, so a Worker uses the same code: our writer, our lattice's zooms, and
  `LatticeArchive`, Protomaps' reader (`pmtiles` package) over any byte-range source (`PmSource`), giving tiles back
  still gzipped.
- The store is S3-compatible (`STORE=s3`, `S3_ENDPOINT`, keys), with range reads; R2 speaks the same API.
- The app asks one origin for everything: `DATA_BASE` + `/api/conditions/…`, `/api/tiles/…`, `/api/wind`, `/data/…`.

## Shape

```
  browser / iOS app ── https://whitelark.app ──► Cloudflare
     Pages: the web app (static, apps/app/dist)
     Worker "edge" on whitelark.app/api/* and whitelark.app/data/*
       /api/conditions/manifest.json                      R2 manifest.json                         60 s
       /api/conditions/tiles/<m>/<run>/<g>/<l>/<x>/<y>.json R2 archive, then R2 single file,     immutable
                                                          then the origin (it makes the tile)
       /api/conditions/tile/<m>/<g>/<l>/<x>/<y>           the same for the manifest's latest run   60 s
       /api/conditions/daily/<p>/<day>/<l>/<x>/<y>.json   R2 archive (empty tile when absent)     immutable
       /api/conditions/core[/…]                           R2                                       as today
       /data/<area>/…                                     R2 (the area bundle)                     as today
       everything else (/cells, /stations, /places, /status, /api/wind, /api/tiles)  → the origin
     Cache in front of all of it (the Worker puts what it reads from R2 in the cache API)
     R2 bucket "whitelark" ◄── the Mac's builder and pnpm ingest (S3 API, an access key)
                │
     Tunnel ────┘ origin.whitelark.app (Cloudflare Access: only the Worker's service token gets in)
                ▼
  the Mac: Docker Compose as today, plus cloudflared; SeaweedFS no longer used for this stack
```

## Steps

1. **Accounts and domain (the user; Claude can't create accounts or pay).**
   - A Cloudflare account; add `whitelark.app` on the Free plan; at GoDaddy, switch DNSSEC off if on, then set the
     two name servers Cloudflare gives. Wait for "Active" (usually within an hour).
   - Workers Paid ($5/month): Workers & Pages → Plans.
   - R2: create bucket `whitelark` (location hint: Western Europe), then an R2 API token with Object Read & Write on
     that bucket only. Its access key id and secret go into `infra/.env` on the Mac, never in git.
   - `pnpm dlx wrangler login` once on the Mac (a browser sign-in).
2. **Move the storage layout into core.** The key functions (`setKey` and the single-file key) move from
   `services/conditions/src/shared/tileStorage.ts` to `packages/core` next to `pmtiles.ts`, so the Worker and the
   service can't drift apart. One test: the same keys from both.
3. **The builder and the API on R2.** In `infra/.env`: `STORE=s3`, `S3_ENDPOINT=https://<account id>.r2.cloudflarestorage.com`,
   `S3_REGION=auto`, `S3_BUCKET=whitelark`, the token's keys. A `docker-compose.r2.yml` override that drops `storage`
   (SeaweedFS) from the conditions services. Check: `ensureBucket` with a bucket-scoped token (HeadBucket may be
   refused: then skip it when the endpoint is R2), `DeleteObjects` for pruning, `ListObjectsV2` with a delimiter.
   Measure a MET Nordic run's upload time from home (~140 MB per group archive, 5 per run, hourly; the upload must
   stay well under the hour).
4. **The area bundle to R2.** `services/ingest` writes through an output interface (a folder, as today, or the
   bucket, by environment), the same rule as the tile storage: nothing else in ingest builds paths. Keys
   `data/<area>/…`, with the cache headers the files have today.
5. **The Worker** (`services/edge`, TypeScript, Wrangler; `wrangler.toml` with the R2 binding `BUCKET`, the routes,
   `ORIGIN_URL`, and the Access service token as secrets).
   - Reads archives with core's `LatticeArchive` over a `PmSource` on `BUCKET.get(key, { range: { offset, length } })`
     (directories are unpacked by the `pmtiles` package with `DecompressionStream`). Archives are kept open per
     isolate (header and root directory read once per isolate); an object that isn't there throws, and the archive
     is opened anew later, as `PmTilesStorage` does.
   - Which format a run is in: `manifest.models[model].format` (the manifest is read from R2, kept a minute).
   - Tiles go out as stored: `Content-Type: application/json`, `Content-Encoding: gzip`, with the response's
     `encodeBody: 'manual'` so Workers doesn't pack them a second time. The client unpacks them (the idea: more
     data per byte sent). If that turns out not to pay, a reader that unpacks and lets Cloudflare pack the answer
     (gzip or Brotli, by the client) is a one-line change in `LatticeArchive`.
   - Every R2-served answer goes into `caches.default` with the services' own `Cache-Control`.
   - CORS for the iOS app (`capacitor://localhost`) and the web origin.
   - Tests with Miniflare (Wrangler's local runtime) against a folder of real archives from phase 1.
6. **The Tunnel.** A Tunnel in the Cloudflare dashboard (Zero Trust → Networks → Tunnels), its token in
   `infra/.env`; `cloudflared` as a Compose service routing `origin.whitelark.app` to the conditions API, the tile
   cache and the wind service by path. An Access application on `origin.whitelark.app` that lets in only a service
   token, which the Worker sends. No port opens on the Mac. (Alternative to look at: Workers VPC, which binds a
   Worker to a Tunnel without a public hostname, if it's out of beta by then.)
7. **The web app** (done early as step 0, decision L): the same Worker serves `apps/app/dist` as static assets; its
   script runs first for `/api/*` and `/data/*`. `VITE_TILES_URL` leaves `.env.production`.
8. **iOS:** `apps/app/.env.native` → `VITE_DATA_BASE=https://whitelark.app`; build and run on a real phone away from
   home Wi-Fi.
9. **Check end to end** (below), then update `infra/README.md`, the README's hosting section and this plan's status.

## Checks before calling it done

- `curl -sI https://whitelark.app/api/conditions/tiles/…` twice: the second answer from Cloudflare's cache
  (`cf-cache-status: HIT`), `content-encoding: gzip`, and the app decodes it.
- The Mac asleep (or `cloudflared` stopped): the map still shows the last built weather, daily layers and avalanche
  data; the point card says it can't reach the service, rather than hanging.
- A run built after the Tunnel is back: the manifest moves on, old runs' archives are pruned from R2.
- R2's dashboard after a day: Class A operations in the thousands, not millions.
- The iOS app on mobile data: map, weather, point card, wind model.

## Costs (to check against the dashboard after a week)

| | Per month |
|---|---|
| Workers Paid | $5 (10 M requests, then $0.30 per million) |
| R2 | ~$0: a few GB stored (10 GB free), writes ~10–50 k (1 M free), reads mostly answered by the cache (10 M free) |
| Pages, DNS, Tunnel, Access (up to 50 users), cache | $0 |
| `whitelark.app` | its yearly renewal, at GoDaddy or moved to Cloudflare Registrar later |

## Open questions

- Single files made on request for kept places: worth packing too, once a place is built ahead by the builder?
- `PUBLIC_BASE` (the manifest's `base`) is no longer needed when everything is on one origin: remove it, or keep it
  for a second region later?
- Map tiles (`/api/tiles`): stay behind the Tunnel with Cloudflare caching them, or move to a Worker that fetches
  providers and keeps tiles in R2 (no Mac needed for a map tile not cached yet)? Licences as in `PLAN-tile-cache.md`.

## Status

- 2026-12-14: written; waits on phase 1.
- 2026-12-16: "How it gets deployed" added: Wrangler, step 0 (the app alone on Workers static assets), the build's
  addresses, GitHub Actions later. Decisions K–N to confirm.
- 2026-12-16, step 0 built: `whitelark.app` on Cloudflare's name servers (the user). `services/edge` (Wrangler 4.174,
  `wrangler.jsonc`, `deploy.sh`), `pnpm deploy:login` and `pnpm deploy:web`, `apps/app/.env.production`
  (`VITE_TILES_URL=` empty), `apps/app/public/_headers`, `infra/README.md` "The web app on Cloudflare". Checked:
  `--dry-run` reads the 30 built files; the build holds no local tile cache address.
- 2026-12-16, step 0 live: `https://whitelark.app` (custom domain, HTTP/2) and the workers.dev address; GoDaddy's
  parking records had to be deleted from Cloudflare's DNS first. Hashed assets come back `immutable`; scratch files
  (`__*`) and `_headers` are not served (`public/.assetsignore`); `/api/conditions/manifest.json` answers 404 as planned.
- 2026-12-16: the first deploy's ingest was rate-limited by Open-Meteo's public API, the bundle had no weather, and
  the app stayed on its loading screen. `pnpm ingest` now reads `OPEN_METEO_URL` (our own Open-Meteo), and
  `deploy.sh` stops when a bundle has no weather part. Redeployed from the local Open-Meteo: the map, weather and
  avalanche forecast load on whitelark.app (checked in the browser).
- 2026-12-17, steps 2, 3 and 5 built, waiting for R2 to be switched on (the user):
  - The bucket's keys are in `packages/core/src/bucket.ts`, used by the service and the Worker.
  - `infra/docker-compose.r2.yml` points the builder and the API at R2. The S3 client sends checksums only where
    required, and a token that may not ask about the bucket is accepted. Not yet tried against R2 itself.
  - `services/edge/src` serves the manifest, weather and daily tiles and core files. `/cells`, stations, wind and map
    tiles answer 404 until the Tunnel (step 6). Checked in Wrangler's local runtime over one real run of every model:
    891 addresses, the same content as the service, read from the bucket and then from the cache. Answers are cached
    without their Content-Encoding: with it, cached ones came out packed twice.
  - To measure once live: CPU per request (10 ms on the free plan) and the upload time from home.
- 2026-12-17: the page has a description, icons at fixed addresses (`/favicon.ico`), a share picture, and for the
  hosted build its canonical address and site name (`VITE_SITE_URL`).
- 2026-12-17, live: R2 on and the bucket made (the user's account, Western Europe), the Worker deployed, the Mac's
  builder writing to R2. MET Nordic's run (668 MB) took 321 s to fetch, 158 s to fit and 24 s to write and upload from
  home. Every model, group and level answered on whitelark.app (105 tiles, median 0.15 s). Left: steps 4 and 6–8, and
  the CPU per request in Cloudflare's dashboard.
