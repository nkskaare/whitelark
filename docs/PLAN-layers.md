# Plan: weather layers in groups

Status: proposal, waiting for the decisions below.

## Why

- Twelve weather buttons in one row, four of them about rain or snow.
- No layer for precipitation per hour in the forecast; only sums (new snow, rain) and radar for the last 2 hours.
- Wind aloft (3D) is a setting far from the wind button.

## Proposal: six main buttons, each with options

One main layer at a time, as now. The options sit as chips under the buttons (like the Σ windows today); the last
option picked per button is remembered in the view.

| Button            | Options                                                                           | Today                      |
| ----------------- | --------------------------------------------------------------------------------- | -------------------------- |
| **Wind**          | speed · gusts · 3D wind aloft (with the altitude band)                            | wind, gust, wind3d setting |
| **Temperature**   | air · freezing level                                                              | temperature, freezingLevel |
| **Precipitation** | per hour (new) · radar                                                            | rain (sum), radar          |
| **Snow**          | new snow: past Σ 24 h / 72 h / 7 d · coming Σ 24 h / 72 h · snow depth · wet snow | snow, snowDepth, wetness   |
| **Cloud**         | cover · cloud base (terrain in cloud)                                             | cloud, cloudBase           |
| **Sun**           | sun or shade on the terrain                                                       | sun                        |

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

| Model      | Rain or snow                                                                                                                                            | Wind aloft                                             | Hourly forecast      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------- |
| MET Nordic | **inferred**: a hard split at 0 °C air temperature (2 m). MET's post-processed product has only total precipitation; Open-Meteo splits it. Never mixed. | no levels of its own; Open-Meteo fills from ECMWF/ICON | 2.5 days, then ECMWF |
| ECMWF IFS  | the model's own snowfall: snow seen up to +1.9 °C, rain and snow in the same hour                                                                       | yes                                                    | 7 days+              |
| DWD ICON   | the model's own snow field: snow up to +1.5 °C                                                                                                          | yes                                                    | 7 days+              |
| NOAA GFS   | the model's own (frozen fraction): often mixed                                                                                                          | yes                                                    | 7 days+              |

So: the global models decide the phase themselves (in their physics, from the air column); for MET Nordic it is
inferred from temperature alone. In both cases it is at the **model's ground height**: a 25 km ECMWF cell can be
800 m below the summit, so "rain" in the model can be snow on the mountain.

Wind aloft comes from the national tiles' `aloft` group since 2026-12-09 (see `PLAN-aloft.md`), zoomed in to a
region or closer; zoomed out further the 3D option says to zoom in.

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

## Phase estimators (rain or snow on the terrain)

The split is an estimate, so it sits behind one interface (`PhaseEstimator` in `packages/core/src/phase.ts`):

- **In:** the terrain height at a point (elevation tiles), its position, the hour, and the forecast there for the
  variables the estimator names in `inputs` (the app loads those tiles with the layer).
- **Out:** `snowFraction`, 0 (rain) to 1 (snow), NaN when it can't tell. The map paints snow at ≥ 0.5 and draws the
  line where it crosses 0.5. Called per pixel, so it must be cheap.
- **Words:** `note` (how it is made and how far to trust it) and `short` (the legend line). The app shows these and
  nothing else, so a new estimator brings its own explanation.
- **Today:** `freezingLevelMargin(300)`: snow above the freezing level minus 300 m. `PHASE_ESTIMATORS` lists them; the
  first is the default.

### Later: fit one on the past

The idea: run estimators over past forecasts and score them against what was seen.

- **What was seen (ground truth), from best to weakest:**
  - Regobs weather observations: precipitation type (rain, sleet, snow) with a position, height and time, from
    people in the mountains. Few, but at the right places.
  - MET stations with present-weather codes (Frost API, needs a client id): many hours, mostly low and near roads.
  - Not seNorge or Open-Meteo history: those are models with their own temperature split, not observations.
- **What was forecast at that point and hour:** our builder keeps only the latest runs. Scoring needs the forecast
  saved at each observation (a small archive the builder writes as observations come in), or Open-Meteo's
  historical-forecast API.
- **Candidates:** the margin itself (fitted instead of 300 m); wet-bulb temperature from temperature and humidity
  (drier air: snow lower); a small logistic model on height above the freezing level, wet-bulb temperature at
  2 m, and precipitation rate (heavy precipitation drags the snow line down).
- **Scoring:** hit rate on rain against snow, and how far the predicted snow line sits from where observers report the
  change. A scratch script in `pipeline/` first; the app needs no change to try a new estimator beyond adding it to
  `PHASE_ESTIMATORS` (and its `inputs` to the tiles if new, e.g. humidity).

## Reminder (not part of this plan)

- A disclaimer everyone must accept before using Whitelark: each person is responsible for their own decisions in the
  mountains; the app shows data and estimates, not advice. Raised 2026-12-09; built 2026-12-10 (`docs/PLAN-disclaimer.md`).

## Status

- 2026-12-09: proposal written; decisions confirmed.
- 2026-12-09: steps 1–5 built and checked in the browser. Precipitation per hour (kind `rate`, a second field with its
  own scale), past and coming sums (a signed window), six buttons with options, 3D aloft as a wind option (greyed
  outside the area), greying by model with a switch. Found and fixed on the way: Open-Meteo's `rain` leaves out
  `showers`; ours now adds them (hourly and daily). Takes effect at the next build and ingest.
- 2026-12-09: step 6 built: Precipitation → "on terrain". All precipitation (mm/h of water), split per pixel against
  the elevation tiles at the snow line = freezing level − 300 m (`SNOW_LINE_MARGIN_M`); snow coloured as the same water
  in cm (0.7 cm per mm), rain in mm; the snow line drawn only where something falls. The explanation (the estimator's `note`)
  shows under the buttons, in the legend details and in the layer's help. Checked in the browser: Ryfylke on 9 Dec at
  16:00 (freezing level ~1000 m) shows rain in the valleys, snow on the plateaus, the line between; Sogn on 10 Dec at
  15:00 (freezing level ~150 m) is snow down to the fjord.
- Fixed on the way: `waterOf` had the snow conversion the wrong way round (Open-Meteo: 0.7 cm of snow per mm).
- 2026-12-09: the split moved behind `PhaseEstimator` (see "Phase estimators"); the map, legend and texts only use
  the interface.
- 2026-12-09: fixed an inverted split (rain on slopes, snow in valleys). Where the whole air column over a grid point
  was below 0 °C, the derived freezing level was extrapolated down from that point's own ground (−0.65 °C per 100 m),
  so it followed the sampled terrain: a grid point on a peak (1675 m, −4.6 °C) got 967 m, one in a cold valley
  (1011 m, −6.8 °C) got 0 m, and between points 9 km apart the snow line rose and fell with them. A frozen column now
  gets 0 m, as GFS does. The model's pressure levels under the ground were no help: they are warmer under mountains
  and give the same pattern. Over Jotunheimen on 9 Dec at 16:00, 295 of 330 cells are now 0 m.
- 2026-12-09: the hard line became a band: `freezingLevelBand(300, 300)` (the default; the hard `freezingLevelMargin`
  stays in `PHASE_ESTIMATORS`). Share of snow = smoothstep over 300 m (about ±1 °C, as seNorge and HBV ramp over about
  ±1 °C) centred on the snow line: 0 below, 1 above, flat at both ends. The map blends the rain and snow colours for
  the amount by that share; no line is drawn (a dashed half-and-half line was tried and dropped: the band says it). Checked in Hardanger on 10 Dec at 18:00:
  rain on the fjord, a blended band up the slopes, snow above. Later: widen the band where the models disagree on
  the freezing level (needs the other models' freezing levels in the tiles).
- Open: a margin that follows the air (drier air: lower snow line) or a wet-bulb freezing level, if a source gives
  one; the point card could say rain or snow at the point's own height.
