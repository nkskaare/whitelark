# Ingest (`services/ingest`)

```bash
pnpm ingest [areaId]   # from the repo root, ≈ 40 s
```

Runs the adapters for one area (`AREAS` in core; today `jotunheimen-hemsedal`) and writes its **conditions bundle** to
`apps/app/public/data/<area>/`. The app keeps the bundle in the Cache API; it answers offline, in pack mode, and when
the conditions service isn't running.

What is in it: avalanche forecasts, observations, a 7-day forecast from up to four models on a ~9 × 8 km grid (hourly
for 72 h, then 3-hourly; amounts summed over each step), wind aloft, and daily values for the last 14 days and the next
2 (MET Nordic: new snow, rain, strongest wind, temperature; seNorge: snow depth, new snow, wet snow).

It is written in parts: `index.json` lists them with their sizes, and each part is a gzipped JSON file (core ~12 KB,
MET Nordic ~120 KB, ECMWF ~60 KB, daily ~26 + 8 KB). In the app, "Conditions data kept offline" picks which parts to
keep; the core and at least one model always stay.

The sources come from the registry (`packages/core/src/sources.ts`): add a source there, not here.

## Known shortcuts

- MET Nordic (`metno_seamless`) is MEPS for ~2.5 days, then ECMWF underneath. When Open-Meteo answers 503, that model is
  missing until the next ingest.
- seNorge days run 06:00 to 06:00; Open-Meteo days are calendar days. seNorge's wind-drift index is listed by its API
  but returns no data.
- The dev server marks the parts as gzip-encoded, so the browser stores them unpacked (~5× the listed sizes).
