# @whitelark/edge

A Cloudflare Worker for hosting Whitelark without a web server of your own. Cloudflare serves the built web app
(`apps/app/dist`) as static files; the script (`src/worker.ts`, `src/conditions.ts`) answers `/api/conditions/…`
from an R2 bucket that the conditions builder writes to: the manifest, weather and daily tiles, the avalanche
forecasts and observations. It also answers `/api/tilesets/<name>/{z}/{x}/{y}` (`src/tilesets.ts`): our prebuilt map
tile sets (Austria's BEV map, `docs/PLAN-tilesets.md`), read by byte range from `tilesets/<name>.pmtiles` in the same
bucket, kept a week in Cloudflare's cache and the browser. The point card's forecast, the stations list, the wind model and cached map tiles still
need a server and aren't served here. Static files are free on Workers' free plan; R2 is free up to 10 GB.

Once:

1. A Cloudflare account, with R2 switched on (it asks for a payment method, also for the free tier).
2. The bucket: `pnpm --filter @whitelark/edge exec wrangler r2 bucket create whitelark --location weur`.
3. Your own domain, if you want one: add it to Cloudflare, then put `WHITELARK_DOMAIN=<domain>` in `infra/.env`.
   Without it the app is at `https://whitelark.<your account>.workers.dev`.
4. Sign Wrangler in (it opens the browser; the sign-in is kept in your home folder): `pnpm deploy:login`.

Then `pnpm deploy:web`: it runs `pnpm ingest` (set `OPEN_METEO_URL` to your own Open-Meteo, the public API's hourly
limit runs out), builds the app and uploads what changed. A bundle with no weather model is not deployed.
`SKIP_INGEST=1` keeps the last bundle; `--dry-run` checks without uploading. The hosted build reads
`apps/app/.env.production`; cache headers for the app's files are in `apps/app/public/_headers`.

For the builder to fill the bucket, point it at R2 (`infra/README.md`, "On a server"): an R2 API token with Object
Read & Write on this bucket only, endpoint `https://<account id>.r2.cloudflarestorage.com`, region `auto`.

To put a prebuilt tile set in the bucket (Austria's BEV map, 4.6 GB, once built by `pipeline/packs/build_bev_map.py`):
`pnpm tilesets:upload bev-oek [file]`. It reads the same `R2_ENDPOINT`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`
from `infra/.env` (and `R2_BUCKET`, default `whitelark`), uploads in 16 MB parts, and skips a file of the same size
already there. A new build replaces the old file; tiles already cached go stale within a week. The file counts
towards R2's free 10 GB. BEV's maps are CC BY 4.0: serving copies is allowed with the credit the map shows.
