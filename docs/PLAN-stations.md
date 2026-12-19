# Plan: weather stations

Status: built (steps 2–7); step 1 waits for a Frost client id.

## Why

Everything on the map today is a model: the forecast, the daily history, the snow model. Stations are what was
measured. They answer the questions a model can't:

- **Is the forecast right today?** Wind on the ridge now against the forecast for now.
- **What happened overnight?** Wind, new snow and temperature in the last 24–72 hours, measured, close to where you
  plan to go: the wind that loaded the slopes, a warm spell, rain on snow.
- **How far to trust the model here?** The station card can show the measurements and the model at the same place in
  one graph.

## What we found (9 Dec 2026)

| Source                                       | What                                                                                                                                                                                                                                                                                                                                    | Access                                                                                                                                                                                                                                              | Verdict                                                                                     |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **MET Norway Frost** (frost.met.no)          | MET's stations, and the network built for avalanche warning with NVE, Statens vegvesen and Bane NOR (68 stations in 2018: wind stations high up, precipitation stations in the valleys). Temperature, wind, gusts, direction, precipitation, snow depth, humidity. Quality codes per value, exposure and performance class per station. | Free client ID (an e-mail). No hard rate limit; "heavy" is more than 1 request per second on average: cache, and use a proxy for mobile apps. About 100 stations per request. Licence in every response (MET: NLOD / CC BY 4.0, credit MET Norway). | **Core source.**                                                                            |
| **Statens vegvesen** road weather (DATEX II) | Stations along roads, many on mountain passes: wind, air and road temperature, precipitation, humidity. Updated hourly.                                                                                                                                                                                                                 | Registration with Statens vegvesen. NLOD.                                                                                                                                                                                                           | **Later**, for the stations Frost doesn't have. Check first how many Frost already carries. |
| **NVE HydAPI**                               | Hydrology stations, some with snow depth and snow water (snow pillows).                                                                                                                                                                                                                                                                 | Free API key.                                                                                                                                                                                                                                       | **Later**, for snow. Few stations in ski terrain.                                           |
| **Holfuy**                                   | Wind stations at take-off sites and ski resorts (e.g. Bjorli 1030 m, Strandafjellet).                                                                                                                                                                                                                                                   | Live data per station needs its owner's password.                                                                                                                                                                                                   | **No** (only with owners' consent, station by station).                                     |
| **Netatmo**                                  | Many home stations.                                                                                                                                                                                                                                                                                                                     | OAuth, strict terms; mostly in towns, not checked for quality.                                                                                                                                                                                      | **No.**                                                                                     |

More providers, checked 9 Dec 2026:

- **Holfuy** ([terms](https://holfuy.com/en/terms/), [API](https://api.holfuy.com)): API keys only for a station's
  owner or admin; "not open by default"; Holfuy rarely answers third parties about the API. Collecting data by script
  without an agreement is forbidden. Their terms do allow "direct API access to one or more station's data" free of
  charge, and data shown elsewhere must name Holfuy and link the station's page. Routes: ask Holfuy (info@holfuy.hu)
  for access to the Norwegian mountain stations, or ask the owners (paragliding clubs, ski resorts) to request a key
  for us, station by station. Each station would need its owner's consent; the app would show the credit and link.
- **OpenWindMap / Pioupiou**: open JSON, no key, free licence with attribution. 732 stations, none in Norway.
- **Windy stations, Netatmo, Weather Underground**: mostly home stations in towns, keys and terms per platform; not
  worth it for mountains.
- **Statens vegvesen, NVE**: as above; first check how many of theirs Frost already carries.

Sources: [Frost terms](https://frost.met.no/termsofuse2.html), [how to use Frost](https://frost.met.no/howto.html),
[Frost concepts](https://frost.met.no/concepts2.html), [Frost data notes](https://frost.met.no/dataclarifications.html),
[Statens vegvesen weather data](https://www.vegvesen.no/en/about-us/about-us/open-data/datex/publications/road-weather-data/),
[HydAPI](https://hydapi.nve.no), [MET report 11/18 on the avalanche station network](https://www.met.no/publikasjoner/met-report/met-report-2018/_/attachment/download/ad65dbfe-013f-4a72-9ec0-2c7e9e469466:d9654fec77ceb41ea042f263367894ec485d862f/MET-report-11-18.pdf).

Frost details worth knowing:

- Stations: `/sources`, by box (`POLYGON((…))`) or nearest (`nearest(POINT(lon lat))`).
- Values: `/observations/v0.jsonld?sources=…&elements=…&referencetime=latest` (or a time range). The client ID is the
  basic-auth user name.
- Elements are CF names with a period: `air_temperature`, `wind_from_direction`, `surface_snow_thickness`,
  `sum(precipitation_amount PT1H)`; gust and mean wind follow the same pattern (exact ids to check).
- Quality code per value: 0–1 good, 2–4 slightly uncertain, 5–6 very uncertain or interpolated, 7 wrong.
- Special values: direction −3 = no direction in light wind; snow depth −1 = no snow or patchy, 0 = under 0.5 cm,
  −3 = can't measure; precipitation −1 = none.

## Proposal

### Where the data goes

```
Frost ──► services/conditions (builder) ──► bucket: stations/latest.json, stations/<id>/<day>.json
                                       └─► API: /stations?bbox=…  /stations/<id>?hours=72
                                                    │
                                                    ▼
                                              app: map + station card
```

- **The client ID stays on the server.** The app never calls Frost; the conditions service fetches and caches
  (Frost asks for a proxy for mobile apps anyway, and it keeps us far under 1 request per second).
- **Builder, every 20 minutes:** the latest values of all stations in Norway, in batches of 100 (one round about 10–20
  requests). Saved as one small file (`stations/latest.json`, gzipped) and appended to each station's hourly series.
- **History kept 14 days**, the same as the daily history, so the time slider can show stations in the past too.
- **The station list** (name, height, owner, what it measures, exposure class) refreshed once a day.

### Core and adapters (ports and adapters as now)

- `core`: `Station` (id, name, position, height, owner, elements, exposure), `StationValues` (time, element → value,
  quality), and a port `StationSource { stations(bbox); latest(ids); series(id, from, to) }`.
- `adapters/frost.ts`: the only file that knows Frost's element names, quality codes and special values. Values with
  quality 5–7 dropped; special values turned into plain meaning (no snow, light and variable wind).
- Later `adapters/vegvesen.ts` and `adapters/hydapi.ts`, same port.

### In the app

- **Stations are a map feature** (map-layers menu, like observations): a small symbol per station, any time of the
  year, also with avalanche insight off.
- **The symbol follows the weather layer shown,** in the same colours (absolute scales):
  - wind or gusts: an arrow (or barb) and the speed;
  - temperature: the value in °C;
  - precipitation: the last hour's amount; new snow or rain Σ: the station's total over the same window;
  - snow depth: the measured depth;
  - other layers, or none: a plain dot.
    A station that doesn't measure that variable is a grey dot.
- **Time:** the slider in the past shows the station's value at that hour; in the future, the latest value, greyed,
  with its age. Older than 3 hours is marked stale.
- **Station card** (tap a station): name, height, owner, how good its site is (exposure class in plain words), the
  latest values, and graphs over the last 72 hours **with the forecast model at the same point drawn over them**
  (from `/cells`), so you see how well the model did there. Credit "Data: MET Norway" and the owner.
- **Point and route cards:** "Stations nearby", like "Observations nearby": distance, height difference, latest wind
  and temperature.
- **Offline:** the latest file is cached like the bundle; not in map packs (it is "now" data).

## Decisions (confirmed 2026-12-09)

1. **Source:** Frost first; Statens vegvesen and NVE later, only for what Frost lacks. _Recommended._
2. **A Frost client ID:** you register one (an e-mail at frost.met.no) and put it in the service's environment
   (`FROST_CLIENT_ID`, never in the app or the repository). I can't register it for you.
3. **Where stations show:** a map feature with a symbol that follows the weather layer (above), or a separate
   "Stations" weather layer of its own.
4. **History:** 14 days per station (matches the daily history) or only the last 72 hours (less to store).
5. **Forecast against measurements** in the station card: in the first version, or later.

Confirmed: as recommended (Frost first; a map feature that follows the weather layer; 14 days; the forecast in the
first version). Added: the station's graphs go on into the forecast for its spot, like the point's graphs, measured
history blending into the forecast.

## Steps

1. With a client ID: a scratch script over Frost for all of Norway: how many stations measure wind, gusts, snow
   depth, precipitation; how many are above 800 m; the exact element ids; how big a round is; which owners appear
   (is Statens vegvesen in Frost?). Save a trimmed real response as a test fixture.
2. Core types and port; `adapters/frost.ts` with tests on the fixture.
3. Service: builder round every 20 minutes, the files, `/stations` and `/stations/<id>`.
4. App: the map feature and its symbols, following the weather layer and the slider.
5. Station card with graphs (and the forecast over them, if decision 5 says so).
6. "Stations nearby" in the point and route cards.
7. Docs: README, release notes, this plan's status; `infra/README.md` for the new setting.

## More networks (2026-12-09)

- **NVE HydAPI**, for snow: stations with hourly snow depth or snow water (snow pillows); NLOD, credit NVE; key by
  e-mail. Parameter ids looked up by their English names (the list needs a key to read). Corrections 13–16 (computed
  from statistics or another station, broken) are left out.
- **Statens vegvesen DATEX II 3.1**: the site table and the measured-data snapshot (every 10 minutes, no history, no
  heights). Free, but access asks for an organisation, its number and a fixed IP address or DNS name. Wind speed is
  read as km/h (DATEX II's unit; to check against a live response). Tested on Statens vegvesen's published samples.
- **Merging**: Frost first, then NVE, then Statens vegvesen; a later network's station within 300 m of one listed is
  left out. The list is made again when a network is added or removed.
- **Later: clubs register their own stations** (Holfuy and others): a station owner adds their station and its key in
  Whitelark, safely (the key stays on the server, the owner can withdraw it, and we show Holfuy's credit and link as their
  terms ask). Needs accounts and a small admin flow; its own plan.

## Status

- 2026-12-09: research done, proposal written; decisions confirmed.
- 2026-12-09: steps 2–7 built without a client id: core types and helpers (`stations.ts`), the Frost adapter with
  tests on responses written in Frost's documented format, the service (day files, 20-minute rounds, 14 days, four
  endpoints; Compose passes `FROST_CLIENT_ID` from `infra/.env`), the map feature, the station card with its graphs,
  stations nearby, docs. Checked in the browser with made-up stations put in the local bucket (removed after): map
  values and colours under wind, past hours from `/stations/at`, hollow dots in the future, the card, the graphs
  (measured solid, forecast dashed), stations nearby on the point card.
- Open, needs the client id (step 1): run against Frost; check the element ids (gusts, 10-minute versus hourly
  values, snow depth's resolution), the size of a round, which owners appear; replace the test responses with trimmed
  real ones.
- 2026-12-09: NVE and Statens vegvesen added (adapters, tests, merged list, settings). Not run against either: needs
  `NVE_API_KEY` and a DATEX user.
- Later: precipitation and new snow sums over the window at the stations (the map shows the last hour today);
  Statens vegvesen and NVE for stations Frost lacks.
