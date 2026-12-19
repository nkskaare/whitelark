# Plan: UV index

Status: built, 2026-12-09. Decisions confirmed the same day.

A small weather layer: how strong the sun's UV is, for sunburn and snow blindness on spring tours.

## Sources (checked 2026-12-09)

- **Open-Meteo, NOAA GFS:** hourly `uv_index` (and `uv_index_clear_sky`), about 25 km. Our own Open-Meteo answers it
  already; nothing new to sync. MET Nordic in Open-Meteo returns the same values (filled from GFS). ECMWF and ICON
  have none.
- **Open-Meteo air quality (CAMS):** hourly `uv_index` with ozone and aerosols; a separate API. Not now.
- **MET Norway:** only the clear-sky index in Locationforecast. **DSA/NILU** run Norway's UV network and forecast; no
  open API found. Not now.

## Decisions

1. **An option under Sun:** "UV" next to "sun".
2. **The model's own index, as it comes:** at the model's ground, without snow. The layer says so (behind the "i").
3. **A fixed scale with WHO's bands:** low 0–2 (green), moderate 3–5 (yellow), high 6–7 (orange), very high 8–10
   (red), extreme 11+ (violet). Classes, not a smooth ramp: the bands are what the advice hangs on.
4. **Models without UV** (ECMWF, ICON): the option is greyed with the reason; a click switches to one that has it.
5. **Data:** `uvIndex` as a weather variable, in its own tile group `uv`, made when asked (not ahead for all of
   Norway), and in the area's bundle.

## Later (roadmap)

- Correct for height (about +10 % per 1000 m) and snow (reflection up to about +80 %) on the real terrain, like snow
  or rain on the terrain.
- Clear-sky UV ("if the clouds clear"), CAMS as a second source, the measured UV from DSA's network.

## Steps

1. Core and adapter: `uvIndex`; a model without a variable leaves it out.
2. Service: tile group `uv`, on request.
3. App: the option, scale, legend, explanation; ingest asks for it too.
4. Browser check; README, release notes.

## Status

- 2026-12-19: the UV index is now the day's highest, a daily product (`uv-daily`, `uvIndexMax`) built once a day
  from GFS at 9 km over every region, the next 7 days. The hourly `uvIndex` and the `uv` tile group are gone: they
  were made on request only, which ended with the Worker as the one front door (`docs/PLAN-one-read-path.md`).
- 2026-12-09, built: `uvIndex` in core (scale `uv`, field `uv`, tile group `uv` not prebuilt), the Open-Meteo adapter
  (a variable a model doesn't give at all is left out), ingest, and the option under Sun with its "i" text. Checked
  in the browser: the option, the legend, ECMWF's reason and switch, `uv` tiles made over Lyngen. Not seen with
  colour yet: UV is under 1 everywhere in Norway in December.
