# Our own Open-Meteo

Usually run as part of the whole stack (`infra/docker-compose.yml`, see `infra/README.md`). Open-Meteo's public API
is free up to 10 000 calls a day, which covers a coarse view of Norway and a few areas, not the
country at 9 km every hour. Open-Meteo is open source; this runs it in Docker for the conditions service
(`services/conditions`), with no call limits.

```bash
docker compose -f infra/open-meteo/docker-compose.yml up -d
OPEN_METEO_URL=http://localhost:8080/v1/forecast pnpm conditions
```

The service then drops its call limits (they only apply to `*.open-meteo.com`) and keeps a separate call log.

## How it gets the data

The API reads the models' data from Open-Meteo's open data on AWS (`openmeteo.s3.amazonaws.com`) when asked, and
caches what it read (`CACHE_SIZE`, 8 GB by default, in the `data` volume). Nothing to download first; every model and
variable the adapter asks for works, including the blends (`metno_seamless`, `icon_seamless`, `gfs_seamless`) and the
pressure levels.

Measured on 2026-12-08, from Norway on a home connection:

| Request                                     | Time                                 |
| ------------------------------------------- | ------------------------------------ |
| 2 points, 6 variables, a new model and area | 3–45 s (ICON's blend is the slowest) |
| The same again                              | 5 ms                                 |
| A new point near one already read           | ~2 s                                 |

Model runs (to know when a tile is stale) are read from the same bucket, `<model>/static/meta.json`, by the adapter;
the self-hosted API does not serve them.

## When it goes wrong

- **After the laptop sleeps** the API can keep S3 marked as down and answer every request with a 500
  (`S3ServerHealthError.allEndpointsUnavailable` in `docker compose logs open-meteo`). The health check asks for one point
  every 5 minutes and, after three failed tries, stops the server; Docker starts it again. By hand:
  `docker compose -f infra/open-meteo/docker-compose.yml restart open-meteo`.
- **`docker pull` from ghcr.io says "denied"**: an old ghcr.io login in `~/.docker/config.json`. The compose file uses
  Open-Meteo's mirror on AWS (`public.ecr.aws/w5w8t1y7/openmeteo`), the same image.

## A full copy of Norway (profile `sync`)

`--profile sync` adds a container that copies Norway's box of the models we use to the `data` volume and checks for
new runs every 10 minutes; the API answers from disk for those, and reads AWS for anything else. The first sync took
about 4 minutes and keeps 1.2 GB (the box keeps only Norway's part of each file). Each data set stores different
variables (ECMWF keeps wind as east and north parts, snow as water equivalent), so the list holds every variable the
API derives ours from; names a data set doesn't have are skipped.

```bash
docker compose -f infra/open-meteo/docker-compose.yml --profile sync up -d
```

Settings (environment): `OPEN_METEO_PORT` (8080), `OPEN_METEO_CACHE_SIZE` (8GB), `OPEN_METEO_LOG_LEVEL`,
`OPEN_METEO_SYNC_MODELS`, `OPEN_METEO_SYNC_VARIABLES`.
