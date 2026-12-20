# Plan: Italy

Italy as a region like Switzerland and Austria (`docs/PLAN-regions.md`, `docs/PLAN-austria.md`): an entry in the
source registry (`packages/core/src/sources.ts`), adapters in `packages/adapters/src/italy/`, and the builder builds it
like the others. The Italian Alps first, from the Ligurian Alps to the Julian Alps; the Apennines later (see "Later").
Open sources first; anything that needs a key, an account or a request goes on the roadmap (regions decision 11).

France is the sibling plan (`docs/PLAN-france.md`); its section "What the box pays" covers both countries.

Italy is not one source per port, as Switzerland and Austria nearly are. Avalanche forecasts and weather models are
national enough (AINEVA's regions all publish to EAWS; ICON-CH and ICON-2I cover the whole Alps), but maps, stations
and place names are each region's or province's own: Piedmont, Aosta Valley, Lombardy, South Tyrol, Trentino, Veneto,
Friuli Venezia Giulia. This plan takes the ones that are open and checked, and lists the rest.

## Status

- 2026-12-20: sources checked live (table below), plan drafted. Decisions A–I proposed, **not confirmed**.
- 2026-12-20: **waits for `docs/PLAN-footprints.md`** (footprints, not countries). Once that is in, read this plan's
  "region box" as the `alps` build area grown over Italy's Alps, its weather list as the global one (ICON-CH first
  wherever it covers, ICON-2I second and built only over Italy's part), and its avalanche adapter as EAWS ids
  (`IT-21`, `IT-23`, `IT-25`, `IT-25-SO-LI`, `IT-34`, `IT-36`; `IT-32-BZ` and `IT-32-TN` in their own parts) added to the one EAWS adapter. The country (`it`) keeps only the map, place names and credits. The
  sources, the costs and the open questions below stay as they are.
- 2026-12-20: the user: **the Alps first, ICON-CH only for weather for now** (more models later, with the
  Apennines); **the topo maps first**, then the other layers (stations, then whatever is missing, such as the
  avalanche regions). Decision B changed and confirmed; ICON-2I moved to "Later"; the steps put in that order.
  Decision I rewritten for packs of a box (`docs/PLAN-packs.md`, now built). The other decisions stay proposed.

## What the sources turned out to be (checked live, 2026-12-20)

| Port                | Source                                                                                                        | Found                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Weather             | **ICON-CH** via Open-Meteo (`meteoswiss_icon_seamless`)                                                       | Already in the catalog, already synced over all the Italian Alps (its sync box: 43.2–49.5° N, 1.5–16.8° E). Data in the Maritime Alps (44.0° N 7.7° E) and the northern Apennines (44.1° N 10.4° E); **none** at Gran Sasso (42.4° N 13.5° E).                                                                                                                                                                                                                                                                                                                   |
|                     | **ICON-2I** via Open-Meteo (`italia_meteo_arpae_icon_2i`)                                                     | ItaliaMeteo–ARPAE's 2.2 km ICON over 33.7–48.9° N, 3–22° E: all of Italy, the Alps and Slovenia. Every 12 h (00 and 12 UTC, the 00 run ready at 02:02), to +72 h, 77 variables with pressure levels: snowfall, gusts, freezing level, wind at 700 hPa all present at Aosta and Bolzano. Licence: to read (ItaliaMeteo's open data, CC BY 4.0 by Open-Meteo's model page; not read at the source).                                                                                                                                                                |
|                     | ICON-D2 (in the ICON blend)                                                                                   | 2 km, covers the Alps and the northern Apennines (data at 44.1° N 10.4° E). Already our aloft source.                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Wind aloft          | ICON, then ECMWF                                                                                              | As in Switzerland and Austria. ICON-2I has levels too, if wanted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Avalanche forecasts | **AINEVA's services, through EAWS**: `static.avalanche.report/eaws_bulletins/<day>/<day>-IT-<nn>.json`        | CAAML v6, the format `common/caaml.ts` reads, with problems, aspects and heights, English texts (Italian, German and French files beside them: `…-IT-21.it.json`). Today: Piedmont `IT-21` (14 regions), Aosta Valley `IT-23` (26), Lombardy `IT-25` (12), Veneto `IT-34` (8), Friuli Venezia Giulia `IT-36` (7), Marche `IT-57` (2, Apennines), South Tyrol `IT-32-BZ` (57) and Trentino `IT-32-TN` (21, the Euregio's). Shapes for each from `regions.avalanches.org/micro-regions/<id>_micro-regions.geojson.json`. No Liguria file (`IT-42`: 404). CORS `*`. |
|                     | Livigno `IT-25-SO-LI` (ALPSOLUT)                                                                              | One region, its own provider, in the same folder, with its shape.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
|                     | Meteomont `IT-MeteoMont` (the Carabinieri)                                                                    | 78 regions (the Apennines and other mountains outside AINEVA), shapes 2.5 MB. No `lang`. For the Apennines, later.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
|                     | Publication times                                                                                             | AINEVA's regions publish at 07:00 UTC (08:00 local) for the same day; the Euregio's at 16:00 UTC the day before (as Tirol). `forecastDay` (the middle of the validity) already files both right.                                                                                                                                                                                                                                                                                                                                                                 |
| Stations            | **Trentino (Meteotrentino), through the Open Data Hub** (`mobility.api.opendatahub.com/v2/flat/MeteoStation`) | South Tyrol's public data platform. 112 Meteotrentino stations with values to 09:30 UTC today: temperature, wind, precipitation, humidity, radiation, snow depth at 39. No key, CORS answers our origin. Licence per dataset in the hub's metadata: to read (Meteotrentino's own open data is "Creative Commons con attribuzione", meteotrentino.it).                                                                                                                                                                                                            |
|                     | South Tyrol (the Province's weather service, `SIAG` in the Open Data Hub)                                     | 231 stations listed, wind, gusts, temperature, snow depth (`snow-level`) at 110; but the newest value in the first 5 000 read was from **2025-03-22**. South Tyrol moved its weather to a new portal ("Meteo Alto Adige", announced for 21 January 2026; its old station web service is switched off). To find the new feed.                                                                                                                                                                                                                                     |
|                     | Meteotrentino's own service (`dati.meteotrentino.it/service.asmx`)                                            | Station list as GeoJSON without a key; the real-time methods need a key. The Open Data Hub is the open way in.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
|                     | Aosta Valley (Centro funzionale, `cf.regione.vda.it`)                                                         | About 100 stations, snow depth among the layers, a download page (`presidi2.regione.vda.it/str_dataview_download`). Licence not found.                                                                                                                                                                                                                                                                                                                                                                                                                           |
|                     | Veneto (ARPAV), Lombardy (ARPA, `dati.lombardia.it`), Piedmont (ARPA), Friuli (OSMER)                         | ARPAV calls its data open (Italy's CAD) and publishes XML, no licence text found; Lombardy's portal is a Socrata catalogue that rendered empty; Piedmont's meteorological and snow data look to be on request; Friuli not read. All to check, one at a time.                                                                                                                                                                                                                                                                                                     |
|                     | The Euregio's station file (`static.avalanche.report/weather_stations/stations.geojson`)                      | 262 stations, but almost all North Tyrol's (one in South Tyrol): not a source for Italy.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Snowpack            | none found                                                                                                    | No open daily snow grid like seNorge or SNOWGRID. Later: AINEVA's or the regions' snow products.                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Observations        | none open                                                                                                     | AINEVA's observation system (YetiWeb) is for its observers; the public part is an accident archive and a web GIS (not read). Ask (regions decision 10).                                                                                                                                                                                                                                                                                                                                                                                                          |
| Map                 | IGM (the national survey)                                                                                     | igmi.org did not answer; the national geoportal (gn.mase.gov.it) lists no IGM topographic map service. **No open national topo map found.**                                                                                                                                                                                                                                                                                                                                                                                                                      |
|                     | **South Tyrol** (`geoservices.buergernetz.bz.it/mapproxy/wmts`)                                               | WMTS with `EPSG_3857` among its tile matrix sets, `AccessConstraints: none`: `p_bz-BaseMap:Basemap-Standard` (and Monochromatic, a grey), `p_bz-BasemapImagery:TopographicMap-Dynamic`, orthophotos to 2020 and later, hillshades from the 0.5 m and 2.5 m terrain models. Licence: to read (the Province's geodata are open data; which licence, not read).                                                                                                                                                                                                     |
|                     | Veneto (`idt2.regione.veneto.it/gwc/service/wmts`)                                                            | WMTS, free, no sign-up: the regional technical map (`rv:ctr_col`), contours (`rv:c0103032_isoipse`), a 5 m terrain model, orthophotos 2018. Licence page not read; its tile matrix sets are the Italian grids (EPSG 3003, 6876), Web Mercator not seen.                                                                                                                                                                                                                                                                                                          |
|                     | Aosta Valley (`geoportale.regione.vda.it`)                                                                    | 123 WMS services; products under CC0, CC BY 4.0 **or CC BY-NC 4.0**, per product (NC is not for us). No WMTS found.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
|                     | Trentino (SIAT), Lombardy, Piedmont (BDTRE), Friuli                                                           | SIAT's address answers 404; Lombardy's portal names WMS and WMTS for its 2024 orthophoto, not a topo map; Piedmont's geoportal moved; Friuli's answered nothing usable. To look again.                                                                                                                                                                                                                                                                                                                                                                           |
| Terrain             | **TINITALY 1.1** (INGV), 10 m                                                                                 | All of Italy, GeoTIFF in UTM 32N, **CC BY 4.0** with a citation (Tarquini et al. 2023, doi 10.13127/tinitaly/1.1). Also WMS and WMTS of shaded relief and slope. For packs, and as a better terrain for our own contours (`docs/PLAN-contours.md`).                                                                                                                                                                                                                                                                                                              |
|                     | Regional LiDAR                                                                                                | South Tyrol 0.5 and 2.5 m (as hillshades in its WMTS), Trentino's 2006–2008 LiDAR (CC BY 4.0 per dati.trentino.it). Others not found.                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Place names         | none as an API                                                                                                | No national search service found. Downloads: GeoNames (CC BY 4.0, per country, with heights and feature codes, already in the search plan's table), South Tyrol's toponyms (not reached). Fits the search plan's later "download" path (`docs/PLAN-search.md`, PR #19), as Austria's BEV names.                                                                                                                                                                                                                                                                  |

Not found: a licence for AINEVA's bulletins or for EAWS's files (the same open question as France and Austria:
`docs/PLAN-france.md`, question 3). The Euregio's bulletins are CC BY 4.0 (`docs/PLAN-austria.md`).

## Decisions (proposed, to confirm)

- A. **Region `it`: all of Italy as the outline, the Alps as the box**: about 43.7–47.1° N, 6.6–13.9° E, from the
  Ligurian Alps to the Julian Alps. Outside it (the Apennines, Sicily's Etna, Sardinia) Italy gets the world's
  models on request. The box holds the Po plain too; building only the mountains (a mask from the terrain) is a
  later saving, not needed to start.
- B. **Weather: ICON-CH only**, as in Switzerland, Austria and France (confirmed 2026-12-20). One 1 km model over the
  whole Alps, already synced: the `alps` build area grows over Italy's Alps, nothing new in the catalog or the syncs.
  ICON-2I comes later, with the Apennines, where ICON-CH stops ("Later").
- C. **Wind aloft from ICON, then ECMWF.**
- D. **Avalanche forecasts from AINEVA's EAWS files**, through `common/caaml.ts`: a new `italy/aineva.ts` reading
  `IT-21, IT-23, IT-25, IT-25-SO-LI, IT-34, IT-36` and, **moved from `austria/eaws.ts`**, `IT-32-BZ` and `IT-32-TN`.
  The Euregio's file lists all three parts; Austria's adapter keeps Tirol, Italy's takes South Tyrol and Trentino,
  each bulletin read once (as now). South Tyrol and Trentino move from "no region" into Italy's core file. English
  texts, as for Austria. The point card names the service (`source.provider.name`), which none does yet (Austria
  handover): Italy has eight, so here it is needed. Marche and Meteomont later, with the Apennines.
- E. **Stations: Trentino now, through the Open Data Hub** (`italy/opendatahub.ts`), once its licence is read. South
  Tyrol as soon as its new feed is found, likely through the same hub. The other regions one at a time, each after
  its terms are read; none of them blocks the region.
- F. **Maps:**
  - **Topo**: OpenTopoMap over Italy, as today (half colour under the national maps). **South Tyrol's basemap** in
    the Topo stack over its province once its licence is read: an `area` of its own, a province outline instead of
    a country's. At the borders: swisstopo above (it draws its neighbours), BEV and IGN each cut at their own
    country's outline, as decided for Austria.
  - **Contours from our own terrain** (`docs/PLAN-contours.md`) matter most here, where there is no national topo
    map: OpenTopoMap has contours, but coarse.
  - **Satellite**: South Tyrol's orthophotos over Esri, if the licence allows; elsewhere Esri.
  - No Italian map is cut into a tile set of ours: none is open enough yet to be worth the R2 space (6.9 of 10 GB).
- G. **Place names: none at first** (as Austria in the search plan): coordinates work, the list says names are
  missing in Italy. GeoNames' Italian dump as the later way in.
- H. **Observations: none.** Ask AINEVA and the Euregio (roadmap).
- I. **Offline packs: blank map outside South Tyrol, for now.** Packs are built on the device from any box
  (`docs/PLAN-packs.md`) and keep only maps whose terms allow it (`packable`); OpenTopoMap's don't, so a box in
  Italy keeps its terrain and forecast and its map is blank offline. South Tyrol's basemap goes in packs if its
  licence allows (open question 1). TINITALY as a pack's terrain is for later.

## What the box pays

In `docs/PLAN-france.md`, "What the box pays", for both countries. Italy's share, estimated, **to measure**:

- **ICON-CH** over the Italian box: no new disk (already synced); about 120 000 km² of Italian land in the box, so
  ICON-CH's cells about double (Switzerland and Austria are about 125 000 km² today). Its runs every 3 h go from
  about 3 min to about 6 min for Italy alone, 7–9 min with France.
- **R2**: +5–15 MB a run for ICON-CH, three runs kept; Italy's core file about 150 KB (eight
  services' shapes, simplified as Austria's).
- **Maps**: nothing in R2; South Tyrol's tiles come from the Province.

## Steps

In the user's order (2026-12-20): the maps first, then the other layers.

1. **Maps (F).** Italy's outline (the outline script; San Marino and the Vatican inside it). South Tyrol's licence
   read (question 1); if open, its basemap in Topo and Satellite with a province outline. The borders checked at the
   Brenner (BEV / South Tyrol), at Mont Blanc (IGN / OpenTopoMap) and at the Bernina (swisstopo). Contours from our
   own terrain (`docs/PLAN-contours.md`) are the bigger gain where there is no open map.
2. **The Alps' build area and the weather (A, B, C).** The `alps` build area grown over Italy's Alps; ICON-CH's
   builds over it. Check in the browser: Auto gives ICON-CH at Cervinia, Bormio, Cortina and Sella Nevea. Measure
   ICON-CH's build time on the box (with France's share).
3. **Stations (E).** Trentino through the Open Data Hub, tested on saved responses, run over the live data.
4. **Avalanche forecasts (D), and what else is missing.** AINEVA's ids in the EAWS adapter; South Tyrol and
   Trentino moved from Austria's part (Austria's tests updated); run over today's files (eight services, about 147
   regions); the service's name on the point card.

Each step: tests, the browser at a place in Italy, `apps/app/README.md`, a release note, this status.

## Open questions

1. **South Tyrol's licences**: the basemap's, the orthophotos', and the Open Data Hub's for stations.
2. **South Tyrol's weather stations**: where is the new feed ("Meteo Alto Adige")?
3. **A topo map for the rest of Italy**: is OpenTopoMap with our own contours enough, or is one region's map worth
   a tile set of ours (Veneto's technical map, if its licence is open and its grid can be cut to Web Mercator)?
4. **The Apennines**: a second box (ICON-2I, Meteomont, Marche), now or later? Ski touring there is real (Gran
   Sasso, Majella, Sibillini), but the Alps first.
5. **Which regions' stations next**: Aosta Valley (high stations, a download page) and Lombardy (Socrata, likely
   CC0) look closest; Piedmont looks to be on request.

## Later

- The Apennines: a second box with ICON-2I first, Meteomont's and Marche's forecasts.
- The other regions' stations and maps, as their terms are read.
- Place names from GeoNames' Italian dump (and South Tyrol's toponyms, in German, Italian and Ladin).
- ICON-2I (2.2 km) as a catalog model, with a sync over Italy: the base for the Apennines.
- TINITALY (10 m) as the terrain in packs.
- Observations, if AINEVA or the Euregio offer a feed.
