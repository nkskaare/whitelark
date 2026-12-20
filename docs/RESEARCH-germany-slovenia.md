# Research: the German Alps (Bavaria) and Slovenia

Preliminary research only, no plan and no steps: what each country publishes, as a start for a plan like
`docs/PLAN-france.md` and `docs/PLAN-italy.md` when its turn comes. Checked live on 2026-12-20, where it says so;
the rest is from the providers' pages, or marked as not found.

**Assumption:** the request (a voice transcript) said "Slovakia". The goal is the Alps, so this note takes it as
**Slovenia** (the Julian Alps and the Kamnik–Savinja Alps). Slovakia (the Tatras) is not in the Alps; for the record,
its avalanche service is on EAWS too (`…-SK.json` in the same folder as below), so it would fit later the same way.

Both countries' avalanche forecasts are already in the folder the app reads Austria's from
(`static.avalanche.report/eaws_bulletins/<day>/<day>-<id>.json`, CAAML v6, CORS `*`), and ICON-CH covers both. So the
two ports that matter most need no new kind of adapter.

## Germany (Bavaria)

- **Map:** the Bavarian survey's open WMTS (`geoservices.bayern.de/od/wmts/geobasis/v1`, checked): layers
  `by_amtl_karte` ("Topographische Karten Bayern", the official topo maps), `by_webkarte` and `by_webkarte_grau`
  (its web map, in grey too), `by_dop` (aerial photos), each in Web Mercator (`smerc`). No key. The service asks for a
  source credit (wording in its `WMTS_Nutzungshinweise.pdf`); Bavaria's open geodata are CC BY 4.0 with "Bayerische
  Vermessungsverwaltung – www.geodaten.bayern.de" (geodaten.bayern.de, terms), but the licence can differ per data set:
  to read for `by_amtl_karte`. Would sit in the Topo stack like BEV, cut at Germany's outline.
- **Terrain:** a relief WMS (`geoservices.bayern.de/od/wms/dgm/v1/relief`, checked), its capabilities say CC BY 4.0.
  The 1 m terrain model (DGM1) is among Bavaria's open data; its download not looked at.
- **Avalanche forecasts:** LWD Bayern, EAWS file `DE-BY` (checked): 10 regions, English texts, published at 16:00 UTC
  the day before, with problems, aspects and heights; shapes in `regions.avalanches.org/micro-regions/DE-BY_…`
  (79 KB). The same CAAML reader as Austria. Reuse terms not found (the EAWS question in `docs/PLAN-france.md`).
- **Weather models:** ICON-CH covers the Bavarian Alps (its box reaches 49.5° N); ICON-D2 (DWD's own, 2 km) is in our
  ICON blend. No new sync.
- **Stations:** DWD's open data (`opendata.dwd.de`, checked): 10-minute values per station as zip files, a `now`
  folder with 465 stations for air temperature, others for wind, precipitation, solar. No key, no registration. Licence
  by DWD's legal notice (not read; DWD's open data are usually credited "Deutscher Wetterdienst"). Snow depth is in the
  daily and the hourly sets, not checked. LWD Bayern's own mountain stations: shown on its site, terms not found.
- **Observations:** none open found. LWD Bayern links SNOBS (snobs.live) for reports; not read.
- **Place names:** not looked at (BKG's GN250 and Bavaria's names are candidates).

## Slovenia

- **Map:** GURS (the survey) lists public WMS and WMTS without registration on e-prostor.gov.si, the WMTS described as
  state topographic maps. Which maps (DTK 25, DTK 50) and the licence were not readable: the portal's terms say its
  information is public unless stated otherwise, and name no licence. The WMTS address tried answered 407 (a proxy):
  to look again.
- **Terrain:** Slovenia's LiDAR (1 m terrain model, 1 km² tiles of LAZ and GeoTIFF) is published through the e-prostor
  viewer, with a LiDAR hillshade layer; licence not confirmed.
- **Avalanche forecasts:** ARSO, EAWS file `SI` (checked): 4 bulletins over 8 regions, English (also Slovenian, German,
  Italian files), with problems, and a weather forecast in the bulletin; published at 16:00 UTC the day before. Shapes
  in `regions.avalanches.org/micro-regions/SI_…` (59 KB).
- **Weather models:** ICON-CH covers the Julian Alps (data at 46.38° N 13.84° E, near Triglav); ICON-2I (`docs/PLAN-italy.md`) covers all of Slovenia. ARSO's own ALADIN-SI is published as GRIB on its site; openness and terms not
  read, and it is not on Open-Meteo.
- **Stations:** ARSO's automatic stations as one XML of all stations' latest values
  (`meteo.arso.gov.si/uploads/probase/www/observ/surface/text/sl/observationAms_si_latest.xml`, checked): issued
  09:50 UTC this morning, every 10 or 30 minutes, snow depth in cm at 67 stations, stations up to 2260 m. No key,
  CORS `*`, credit "Agencija Republike Slovenije za okolje" in the file; a two-day history per station beside it. A
  licence text not found.
- **Observations:** none looked at.
- **Place names:** GURS's register of geographic names (on e-prostor, "Zemljepisna imena"); not read.

## What it would take (rough)

- **Avalanche:** two small adapters over `common/caaml.ts`, or `DE-BY` and `SI` added to a shared EAWS adapter.
- **Weather:** nothing new for the Alps parts: ICON-CH's builds over two more boxes (Bavaria's Alps about 6 000 km²,
  Slovenia's mountains about 8 000 km²), a few percent on top of France and Italy.
- **Maps:** Bavaria's WMTS straight from the survey, as Plan IGN. Slovenia's once its WMTS and licence are clear.
- **Stations:** DWD's zip files are a new format (many small files: one per station and variable); ARSO's one XML is
  the simplest feed of all the countries looked at.

To read before a plan: the licences of Bavaria's topo map, DWD's terms, GURS's maps and LiDAR, ARSO's data, and EAWS's
reuse terms.
