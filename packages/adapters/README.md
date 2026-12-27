# Adapters (`packages/adapters`)

One file per upstream API, translating its format into core types. The only place that knows Varsom, Regobs,
Open-Meteo, seNorge, SMHI or RainViewer formats. A folder per provider's country:

- `global/`: `openmeteo` (MET Nordic, ECMWF, ICON, GFS, ICON-CH, daily history, the day's highest UV, wind by height), `rainviewer`
- `norway/`: `varsom`, `regobs`, `senorge`, `frost`, `hydapi`, `vegvesen`; shared NVE codes in `nve`
- `sweden/`: `smhi`
- `switzerland/`: `slf`, `meteoswiss`, `imis`
- `austria/`: `tawes`, `lwdtirol`, `snowgrid` (GeoSphere's daily snow model: snow depth at points, to yesterday)
- `europe/`: `eaws` (the avalanche bulletins of EAWS's members, one adapter for all: today the Austrian services and
  the Euregio, as `eaws-at`)
- `common/`: `http`, `notice` (what an adapter has to say, for a service's log), `xml`, `grid`, `caaml` (the CAAML v6 bulletin format, for `slf` and `eaws`)

`registry.ts` makes them. Tests in `test/<folder>/`, with saved real responses in `test/fixtures/` (personal names
removed).

## Adding a data source

A base map is not an adapter: it is one file in `packages/core/src/maps/` (its README, "Adding a map").

The **source registry** (`packages/core/src/sources.ts`, `docs/PLAN-regions.md`) says what each source is (which port
it fills, its **footprint** (where it has data: boxes, countries, or the world), its detail, licence, and whether it
needs a key), and one order per port for everywhere (`ORDER`), finest first; a build area (`nordic`, `alps`) may put
a port in its own order. `pick(port, place)` gives the first source in that order whose footprint covers the place
(`docs/PLAN-footprints.md`). Countries in a footprint come from their outlines (`packages/core/src/shapes.ts`, Natural
Earth), with 10 km around them.

1. Implement the port in `src/<country>/<name>.ts` (`global/` for sources that cover the world), returning core types.
2. Add it to the catalog with its footprint, and to `ORDER` for its port (`sources.ts`). The builder builds it over
   the build areas its footprint reaches; a new weather model also goes in an area's `prefer.weather` if the area
   has its own order.
3. Add one line to `src/registry.ts` that makes the adapter (with its key from the server's environment, if it needs
   one). The conditions service and the ingest create their sources from there.

The app needs no change: a new weather model shows up in the model picker. Base maps keep their own list with coverage
and, in the Auto stacks, a footprint (`packages/core/src/basemaps.ts`). Check the licence first (open, with a clear credit), and keep keyed sources on our
servers only.

When decoding real-world data, run the adapter over a batch of real records (a scratch script) and read the output;
unit tests alone miss most of a decoder's problems.

## Weather stations

| Network                   | Adapter                     | Notes                                                                                                                                                                                            |
| ------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Frost (MET Norway)        | `norway/frost.ts`           | Also carries NVE's, Statens vegvesen's and Bane NOR's stations. Values MET flags as very uncertain or wrong (quality 5–7) are left out. Ids `SN…`                                                |
| NVE HydAPI                | `norway/hydapi.ts`          | The stations that measure snow: depth and the water in the snowpack. Ids `NVE:…`                                                                                                                 |
| Statens vegvesen          | `norway/vegvesen.ts`        | Road weather, DATEX II XML; only the latest 10 minutes, no heights. Ids `SVV:…`                                                                                                                  |
| SMHI                      | `sweden/smhi.ts`            | ~180 stations hourly, ~400 with snow depth daily. Ids `SMHI:…`                                                                                                                                   |
| SwissMetNet (MeteoSwiss)  | `switzerland/meteoswiss.ts` | 155 stations, hourly. Ids `MCH:…`                                                                                                                                                                |
| IMIS (SLF)                | `switzerland/imis.ts`       | ~200 stations high in the Alps: snow stations on flat plots and wind stations on ridges. Ids `IMIS:…`                                                                                            |
| TAWES (GeoSphere Austria) | `austria/tawes.ts`          | ~285 stations, 10-minute values made hourly; the Data Hub's "historical" set reaches to the last 10 minutes, so past days fill too. Ids `TAWES:…`                                                |
| LWD Tirol                 | `austria/lwdtirol.ts`       | ~220 stations of Tirol's avalanche service and hydrology office, wind stations on ridges with snow stations below. A snapshot (the latest hour), no past days. Ids `LWDT:…` (the station number) |

Frost comes first; a station of a later network within 300 m of one already listed is the same one and is left out
(`mergeStations` in core).

## Place names

For ready-made routes (`docs/PLAN-routes.md`), run in the Worker (`services/edge/src/routes.ts`). Each one implements core's
`RouteSource` and maps its source to `LibraryRoute`: core and the app know no source's fields, layers or grades, so the
adapter also gives the grade's scale and what it means in plain words. `routeSources` in the registry makes them; the
entry in core's `SOURCES` says where a source has routes and for which `activities`, which is what the app's switches show.

| Source                 | Adapter                     | Notes                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| swisstopo with the SAC | `switzerland/snowroutes.ts` | geo.admin.ch `identify` by box, 200 at a time, ski and snowshoe routes; one by its id. Whole routes, also where the box cuts them. About two in three have no name or grade. Descents are drawn from the valley up: turned round. Wants a User-Agent with a contact. swisstopo's open data terms                                                                 |
| SwitzerlandMobility    | `switzerland/mobility.ts`   | geo.admin.ch (`layers.ts`, shared with the snow routes): signposted hiking, cycling and mountain bike routes, a source each, by stage. No grade or climb. Free use, name the source                                                                                                                                                                              |
| Province of Bolzano    | `italy/bolzanoroutes.ts`    | WFS with GeoJSON: South Tyrol's hiking trails and mountain bike routes, and Tirol's cycle and mountain bike routes (closed ones left out). CC0                                                                                                                                                                                                                   |
| Kartverket (trails)    | `norway/trails.ts`          | WFS `turogfriluftsruter`, GML only. Three sources from one adapter: foot trails (`Fotrute`), ski tracks (`Skiløype`) and cycle routes (`Sykkelrute`). It has pieces of path, put together by route number; a piece may be in several routes. By box only the pieces there (`partial`), by number all of them. Up to 26 s in Oslo. No heights or times. CC BY 4.0 |

For closed areas (`docs/PLAN-sharing.md`, "What step 5 settled"), run in the Worker (`services/edge/src/closed.ts`). Each one implements
core's `ClosedSource`: areas with their seasons and rule, and the ways that are open where the source draws them. The rule stays in the
source's own words. `closedSources` in the registry makes them.

| Source            | Adapter                   | Notes                                                                                                                                                                                                                          |
| ----------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Miljødirektoratet | `norway/restrictions.ts`  | ArcGIS layer "ferdselsforbud" of the restrictions in protected areas, by box, GeoJSON. Dates and rule are read out of one text that also has the bans on aircraft. Answers status 200 with an `error` when it fails. NLOD 2.0. |
| FOEN and cantons  | `switzerland/wildlife.ts` | geo.admin.ch (`layers.ts`): wildlife zones and federal game reserves; areas and ways in one layer. Seasons partly in words. Ways "with restrictions" don't count as open.                                                      |

For search (`docs/PLAN-search.md`), run in the Worker (`services/edge/src/search.ts`), not in the ingest. Each one
implements core's `PlaceSearch` and maps the source's kinds to `PlaceKind` with a table next to it, keeping the
source's own word (`sourceKind`). `placeSearches` in the registry makes them; the source's footprint in core's `SOURCES`
(`placeSources`) says which country uses it.

| Source                   | Adapter                   | Notes                                                                                                                                                                                                                             |
| ------------------------ | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kartverket (place names) | `norway/kartverket.ts`    | `/stedsnavn/v1/navn`, a prefix search, and a typo search when that found fewer than five. Active names only; addresses and the sea left out. Ids `ssr:<stedsnummer>`. CC BY 4.0                                                   |
| swisstopo (geo.admin.ch) | `switzerland/geoadmin.ts` | SearchServer, `origins=gazetteer`. Kind and canton from the label; single buildings and streets left out; huts found by name. Wants a User-Agent with a contact. Ids `geoadmin:<id>`                                              |
| IGN (Géoplateforme)      | `france/ign.ts`           | `/geocodage/search`, `index=poi` (BD TOPO): one request for outdoor places, one for all. From three letters. Kind from the category; schools, car parks, town districts left out. Ids `ign:<cleabs>`. Licence Ouverte 2.0         |
| IGMI                     | `italy/igmi.ts`           | WFS `toponimi-simplex`, a filter on the Italian name (other languages take 7–15 s there). Capitals put in mixed letters. Points about 100 m from the summit. No heights, no municipality. Ids `igmi:<localId>`. CC BY 4.0         |
| South Tyrol              | `italy/southtyrol.ts`     | The province's WFS, `p_bz-GeographicalNames`: summits, passes, towns, hamlets and lakes in German, Italian and Ladin, with heights. Asked next to IGMI. Ids `p_bz:<ID>`. CC0                                                      |
| Land Tirol               | `austria/tirol.ts`        | The state's ArcGIS layer "Orts- und Flurnamen Tirol", a filter on the name. Kind from the type's code (`OBJEKT`), huts by their name. Tirol only: Austria has no service for the whole country. Ids `tirol:<GLOBALID>`. CC BY 4.0 |

All answer `PlaceSearchError` (`common/http.ts`) with the upstream's status when it refuses.

## Avalanche forecasts and observations

- **Varsom** (`norway/varsom.ts`), **SLF** (`switzerland/slf.ts`) and the **EAWS members** (`europe/eaws.ts`: the
  Austrian services and the Euregio today).
  SLF and Austria are CAAML v6, read by `common/caaml.ts`: per bulletin the highest danger rating, problems with
  aspects and a height band (repeats of a day split in two dropped), the headline as summary where there is one;
  region shapes from EAWS, simplified to about 15 m. Austria: one file per service and day on avalanche.report
  (`eaws_bulletins/<day>/<day>-AT-0N.json`), today's and tomorrow's (404 until 17:00); Tirol's comes with South Tyrol
  and Trentino. Each member is a part (`parts`, `partOf`): the builder writes a core file per part, so the app loads
  only those near the map (docs/PLAN-footprints.md, decision B). Texts stay in the service's words.
- **Regobs** (`norway/regobs.ts`) maps every part of a registration into `ObservationDetail` and the snow profile model
  in core. Units: depths and snow depth in metres, grain size ×100 → mm, aspects as an 8-bit string from N clockwise,
  `ExposedHeightComboTID` 1 above / 2 below / 3 outside / 4 between. Free text is never translated; fixed keywords
  may be mapped.
