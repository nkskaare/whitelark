# @whitelark/edge

A Cloudflare Worker for hosting Whitelark without a web server of your own. Cloudflare serves the built web app
(`apps/app/dist`) as static files; the script is the app's whole `/api`. It answers `/api/conditions/…`
(`src/conditions.ts`) from the bucket that the conditions builder writes to: the manifest, weather and daily tiles,
the avalanche forecasts and observations, the point card's cells (cut from the tiles here) and the weather stations.
It also answers `/api/tilesets/<name>/{z}/{x}/{y}` (`src/tilesets.ts`): our prebuilt map
tile sets (Austria's BEV map, `docs/PLAN-tilesets.md`), read by byte range from `tilesets/<name>.pmtiles` in the same
bucket, kept a week in Cloudflare's cache and the browser. `/api/relay/<name>/{z}/{x}/{y}` (`src/relay.ts`) passes on
a provider's map tiles that the app can't read itself (IGMI's map of Italy sends no CORS header): only the providers
the maps name (`relays()` in `@whitelark/core`), at the address the map gives (made with the Worker's `MAP_KEY_<NAME>` secrets, for a map behind a key: `packages/core/src/maps/README.md`), kept 30 days in Cloudflare's cache
and the browser (maps rarely change), so each tile is asked of the provider about once a month per data centre; an error from the provider is a 502 that
isn't kept. It needs no bucket. `/api/routes/<source>/11/{x}/{y}` (`src/routes.ts`, `docs/PLAN-routes.md`) answers the
ready-made routes in one map square, asked live of that source's service through its adapter and thinned for drawing, and
`/api/routes/<source>/route/<id>` one whole route; both are kept a day in Cloudflare's cache, failures not at all, and
need no bucket. `/api/closed/<source>/11/{x}/{y}` (`src/closed.ts`, `docs/PLAN-sharing.md`) answers the closed areas that touch a map
square and the ways open through them, asked and kept the same way (`src/live.ts` has what the two share). `/api/wind` is passed on to the wind service when
`WIND_ORIGIN` is set (a variable in `wrangler.jsonc` or a secret); without it the answer is 404 and the app hides the
wind model. `/api/account/…` is passed on to the accounts Worker (`services/accounts`), bound as `ACCOUNTS` on
Cloudflare (`wrangler.accounts.jsonc`) or at `ACCOUNTS_ORIGIN` in Docker Compose, otherwise 404 (`src/accounts.ts`); this Worker never reaches the accounts' database. `/api/routes/user/…`, the routes people share, comes from the accounts Worker too, through an adapter for the same port as the other sources (`src/sharedRoutes.ts`), asked without the cookie and kept five minutes at most.
`/api/search/<region>/<text>` (`src/search.ts`, `docs/PLAN-search.md`) asks that country's place-name
APIs (Kartverket; geo.admin.ch; IGMI and South Tyrol; IGN; Tirol; the adapters in `@whitelark/adapters`) and answers its
places, kept a day in Cloudflare's cache (a minute when one of a country's sources failed); no bucket. geo.admin.ch asks for a contact in the User-Agent: set `SEARCH_CONTACT` (an e-mail
address or a URL, a variable or a secret) on a stack of your own; without it the Worker sends whitelark.app's. Cutting cells takes 50–230 ms of CPU, past the free plan's 10 ms: the Worker needs Workers Paid ($5 a
month, 30M CPU-ms included, about 375 000 point cards). R2 is free up to 10 GB.

The script is a [Hono](https://hono.dev) app (MIT, built for Workers), so the endpoints read as a route table:
`src/worker.ts` puts the routes together and adds what they share (CORS, GET and HEAD only, the 404 and the 500, and
Cloudflare's cache for `/api/conditions`, `/api/tilesets`, `/api/search`, `/api/routes`, `/api/closed` and `/api/relay`); `src/conditions.ts`,
`src/tilesets.ts`, `src/search.ts`, `src/routes.ts`, `src/closed.ts` and `src/relay.ts` hold the
routes and check their parameters; reading the bucket and the archives stays in `src/bucket.ts` and `@whitelark/core`.
The cache keys by address and keeps an answer as long as its `Cache-Control` says (nothing marked `no-store`); packed
answers are kept as plain bytes with `X-Whitelark-Packed` and `X-Whitelark-Type` and go out packed again. The tests
call the app with `app.request` over a bucket in memory (`makeApp` takes the bucket and the cache). Hono adds about
50 KB to the script (12 KB gzipped) and about 10 µs per request.

The script reads the bucket over the S3 API (`src/bucket.ts`, signed with `aws4fetch`), so any S3-compatible store
works: R2 on Cloudflare, the local SeaweedFS in Docker Compose, where the same script runs in Wrangler's local runtime
(`worker` in `infra/docker-compose.yml`, port 8787).

Once:

1. A Cloudflare account, with R2 switched on (it asks for a payment method, also for the free tier).
2. The bucket: `pnpm --filter @whitelark/edge exec wrangler r2 bucket create whitelark --location weur`.
3. Your own domain, if you want one: add it to Cloudflare, then put `WHITELARK_DOMAIN=<domain>` in `infra/.env`.
   Without it the app is at `https://whitelark.<your account>.workers.dev`.
4. Sign Wrangler in (it opens the browser; the sign-in is kept in your home folder): `pnpm deploy:login`.
5. The bucket's address and a **read-only** key for the script, as secrets: an R2 API token with Object Read only on
   this bucket. Each command asks for its value (`S3_ENDPOINT` is `https://<account id>.r2.cloudflarestorage.com`,
   `S3_REGION` is `auto`, `S3_BUCKET` the bucket's name):

   ```bash
   cd services/edge
   for k in S3_ENDPOINT S3_REGION S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY; do pnpm exec wrangler secret put $k; done
   ```

Then `pnpm deploy:web`: it runs `pnpm ingest` (set `OPEN_METEO_URL` to your own Open-Meteo, the public API's hourly
limit runs out), builds the app and uploads what changed. A bundle with no weather model is not deployed.
`SKIP_INGEST=1` keeps the last bundle; `--dry-run` checks without uploading. Cache headers for the app's files are in
`apps/app/public/_headers`.

### Request logs

Cloudflare logs each request to the script and keeps it for 7 days (the Worker → Observability in the dashboard): the
address, search text included, but not what is after the `?` (`redact_query_string` in `wrangler.jsonc`). It also logs the
request's headers, which hold the sender's IP address. To keep who asked out of the log (`docs/PLAN-usage.md`), add a rule
to your domain, once. In the dashboard, on the domain: Rules → a new Request Header Transform Rule:

- When: `starts_with(http.request.uri.path, "/api/") and not starts_with(http.request.uri.path, "/api/account/email-otp/") and not starts_with(http.request.uri.path, "/api/account/sign-in/")`
- Then remove the headers `cf-connecting-ip`, `x-forwarded-for` and `true-client-ip`.

With accounts on, signing in needs the address, to limit how often one sender may ask (`docs/PLAN-accounts.md`, decision 16):
without it everyone would share one limit. So those requests show it in the log for the 7 days.

Then search for a place in the app, open that request in the log, and look through all its fields for your own IP address.
The rule doesn't reach the `workers.dev` address: with a domain of your own, set `"workers_dev": false`. The browser's name
and the rough place Cloudflare gives a connection stay in the log.

### Errors

Each answer that failed on our side (5xx) gives one line in the same log (`src/log.ts`, `packages/log`): the route's
pattern, the status and the error with its stack, and for a search its text; never the address, a place or who asked.
`error` is for what somebody should look at, `warn` for a source that is slow, busy or silent. The fields can be searched
for in the dashboard (`level`, `endpoint`, `source`, `err.message`). `LOG_LEVEL` (a variable) sets the level, default
`info`.

Workers Issues is on (`observability.issues` in `wrangler.jsonc`): it groups equal errors, and can send a notice when you
add an automation there. Free while Cloudflare has it in beta.

For the builder to fill the bucket, point it at R2 (`infra/README.md`, "On a server"): an R2 API token with Object
Read & Write on this bucket only, endpoint `https://<account id>.r2.cloudflarestorage.com`, region `auto`.

To put a prebuilt tile set in the bucket (Austria's BEV map, 4.6 GB, once built by `pipeline/packs/build_bev_map.py`):
`pnpm tilesets:upload bev-oek [file] --remote`. It reads a key that may write to the bucket from `infra/.env`:
`REMOTE_S3_ENDPOINT`, `REMOTE_S3_ACCESS_KEY_ID`, `REMOTE_S3_SECRET_ACCESS_KEY` (and `REMOTE_S3_BUCKET`, default
`whitelark`; `REMOTE_S3_REGION`, default `auto`), uploads in 16 MB parts, and skips a file of the same size already
there. Without `--remote` it goes to the local bucket in Docker Compose. A new build replaces the old file; tiles
already cached go stale within a week. The file counts towards R2's free 10 GB. BEV's maps are CC BY 4.0: serving copies is allowed with the credit the map shows.
