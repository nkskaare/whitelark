# Plan: weather layers in groups

Status: proposal, waiting for the decisions below.

## Why

- Twelve weather buttons in one row, four of them about rain or snow.
- No layer for precipitation per hour in the forecast; only sums (new snow, rain) and radar for the last 2 hours.
- Wind aloft (3D) is a setting far from the wind button.

## Proposal: six main buttons, each with options

One main layer at a time, as now. The options sit as chips under the buttons (like the Σ windows today); the last
option picked per button is remembered in the view.

| Button | Options | Today |
|---|---|---|
| **Wind** | speed · gusts · 3D wind aloft (with the altitude band) | wind, gust, wind3d setting |
| **Temperature** | air · freezing level | temperature, freezingLevel |
| **Precipitation** | per hour (new) · radar | rain (sum), radar |
| **Snow** | new snow: past Σ 24 h / 72 h / 7 d · coming Σ 24 h / 72 h · snow depth · wet snow | snow, snowDepth, wetness |
| **Cloud** | cover · cloud base (terrain in cloud) | cloud, cloudBase |
| **Sun** | sun or shade on the terrain | sun |

The wind direction chip stays where it is: it works over any layer.

### Precipitation per hour (new)

- mm per hour in the hour ending at the slider time, from the model (rain and snow as water).
- Before the forecast starts: radar, when the slider is within the last 2 hours. Older than that: nothing per hour
  (the daily history has no hours). So "Precipitation" is one layer that follows the slider: radar, then forecast.
- Colour: see decision 2.

### Snow: past and coming

- **Past Σ N h:** the total over the N hours ending at the slider time (what the layer does today).
- **Coming Σ N h:** the total over the N hours starting at the slider time. With the slider at now: "how much falls
  in the next 3 days".
- Rain sums go to the same pattern under Precipitation if wanted (decision 4).

## What the models give (checked 9 Dec against our own Open-Meteo)

Every model we use gives all the hourly variables over all of Norway, so no button needs greying out today. The
differences are in quality and length:

| Model | Rain or snow | Wind aloft | Hourly forecast |
|---|---|---|---|
| MET Nordic | **inferred**: a hard split at 0 °C air temperature (2 m). MET's post-processed product has only total precipitation; Open-Meteo splits it. Never mixed. | no levels of its own; Open-Meteo fills from ECMWF/ICON | 2.5 days, then ECMWF |
| ECMWF IFS | the model's own snowfall: snow seen up to +1.9 °C, rain and snow in the same hour | yes | 7 days+ |
| DWD ICON | the model's own snow field: snow up to +1.5 °C | yes | 7 days+ |
| NOAA GFS | the model's own (frozen fraction): often mixed | yes | 7 days+ |

So: the global models decide the phase themselves (in their physics, from the air column); for MET Nordic it is
inferred from temperature alone. In both cases it is at the **model's ground height**: a 25 km ECMWF cell can be
800 m below the summit, so "rain" in the model can be snow on the mountain.

Wind aloft comes only with the area's bundle today; the national tiles have none. Outside the area the 3D option
would be greyed out with a reason until the tiles carry levels (a later step).

**Greying out:** an option a model can't answer is shown greyed with the reason in its tooltip ("MET Nordic has no
wind aloft"), and a click switches to a model that can (decision 3).

## Decisions (confirmed 2026-12-09)

1. **Groups:** the six buttons and options above; Sun stays its own button.
2. **Precipitation per hour:** rain and snow in two colours (snow in cm/h, rain in mm/h), from the model's split.
3. **A model that can't answer an option:** the option is greyed out with the reason; a click switches to a model that can.
4. **Rain sums:** kept, under Precipitation, as past and coming totals like new snow.
5. **Snow or rain on the real terrain** (freezing level against the terrain): a step of its own, after this. It must
   say plainly, next to the layer, how it is inferred (the model's freezing level, a fixed margin, the terrain), and
   that it is an estimate.

## Steps

1. Core: an `hourly` precipitation field (`precipitation`, kind instant) and a "coming" amount window.
2. App: buttons with options (`symbols.tsx`, the weather section in `App.tsx`), view state as `field` + option per
   group, old saved views mapped in `complete()`.
3. Precipitation per hour drawn (decision 2), radar before the forecast.
4. 3D wind as a wind option; greying out by model.
5. Docs: README, release notes.
6. (Own step, later) Snow or rain on the real terrain, with its explanation of how it is inferred (decision 5).

## Reminder (not part of this plan)

- A disclaimer everyone must accept before using Snowy: each person is responsible for their own decisions in the
  mountains; the app shows data and estimates, not advice. Raised 2026-12-09; needs its own small plan.

## Status

- 2026-12-09: proposal written; decisions confirmed.
- 2026-12-09: steps 1–5 built and checked in the browser. Precipitation per hour (kind `rate`, a second field with its
  own scale), past and coming sums (a signed window), six buttons with options, 3D aloft as a wind option (greyed
  outside the area), greying by model with a switch. Found and fixed on the way: Open-Meteo's `rain` leaves out
  `showers`; ours now adds them (hourly and daily). Takes effect at the next build and ingest.
- Next: step 6, snow or rain on the real terrain.
