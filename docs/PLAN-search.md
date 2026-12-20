# Plan: search

Status: decisions 1–5 confirmed 2026-12-20; 6–12 proposed.

A search field: type a mountain, hut, lake or town, a weather station, one of your routes, or a coordinate, and the
map goes there. The roadmap sketched it as "Place search (later, online only)", with one adapter per country. That is
the plan: one interface in core, one adapter per upstream search API, run in the Worker at `/api/search`, and the
ranking in the app.

## What there is today

- **No search of any kind.** Things are found by moving the map, the "nearby" lists on the point card, and the routes
  panel.
- **Moving the camera:** `map/moveTo.ts` eases to a place clear of the side panel and the footer; `goTo` in `App.tsx`
  wraps it. Tapping the map sets `pick` and opens the point card (`onMapTap`); `openStation`, `openObs` and `applyView`
  open the rest.
- **Local things with names:** weather stations (`Station.name`, `stations.ts`), avalanche forecast regions
  (`ForecastRegion.name`, from the area's bundle and the core files), routes (`Route.name`, `route/store.ts`,
  `whitelark.routes`), saved views (`SavedView.name`, `views.ts`). There are no saved points: the picked point is not
  stored. Search won't add saved points (a plan of its own).
- **The Worker** (`services/edge`, Hono) answers from the bucket, with Cloudflare's cache in front, and passes
  `/api/wind` on to the wind service. Search would be the second thing it passes on, and the first to upstreams outside
  our stack (see "Where it runs").
- **Packs** (`data/packStore.ts`) hold two PMTiles files, `topo` and `dem`. No names. In pack mode nothing may go to the
  network.
- **Hotkeys** (`ui/hotkeys.ts`): `/` and Ctrl/⌘ K are free.

## The sources (checked 2026-12-20)

Each was fetched and tried. "API" is a live search service, "download" is the whole data set as a file.

| Source                                        | Covers                     | Kind     | Licence and credit                                                                         | Key                                         | Limits                                                                                                                           | CORS               | Notes                                                                                                                                                                                                                                                                |
| --------------------------------------------- | -------------------------- | -------- | ------------------------------------------------------------------------------------------ | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Kartverket, stedsnavn API** (SSR)           | Norway                     | API      | CC BY 4.0. "Alle stadnamn er henta frå SSR ©Kartverket" for systematic use                 | none                                        | none published; returns at most 5000 hits                                                                                        | `*`                | `api.kartverket.no/stedsnavn/v1/navn` (the old `ws.geonorge.no` address is a proxy to it). Prefix with `*`, `fuzzy=true` takes typos (`galdhopigen` → Galdhøpiggen). No location bias, no heights. 291 name types (`Fjell`, `Topp`, `Turisthytte`, `Seter/støl`, …). |
| **Kartverket, SSR download** (Geonorge)       | Norway                     | download | as above                                                                                   | none                                        | —                                                                                                                                | —                  | "Komplett versjon av Stedsnavn": every name with language, point, municipality and name type. GML, FGDB or PostGIS.                                                                                                                                                  |
| **geo.admin.ch SearchServer** (swissNAMES3D)  | Switzerland, Liechtenstein | API      | swisstopo OGD: free, "© Data: swisstopo"                                                   | none                                        | fair use; "a web app with an average of 20 000 users a day" is fair use. Wants a User-Agent with a contact, interactive use only | `*`                | `type=locations&origins=gazetteer&sr=4326`, at most 50 hits, a bbox in LV95. Its own ranking is weak: for "Matterhorn" the peak comes 4th, after three gondolas. The kind is only inside an HTML label (`<i>Alpiner Gipfel</i>`).                                    |
| **swissNAMES3D download** (data.geo.admin.ch) | Switzerland                | download | swisstopo OGD, as above                                                                    | none                                        | —                                                                                                                                | —                  | CSV, SHP or GDB in LV95, with heights (it is 3D). Yearly.                                                                                                                                                                                                            |
| **Lantmäteriet, Ortnamn Direkt**              | Sweden                     | API      | open data since the EU's high-value data sets (Feb 2025); CC0 or CC BY 4.0, **to confirm** | **yes**: a Geotorget account and an API key | not found                                                                                                                        | not tried (no key) | Free text, whole or part of a name, at most 400 hits, SWEREF 99 TM. Name types `TERRTX` (nature and terrain), `GLACIÄRTX`, `VATTTX`, `BEBTX`, … Sami and Meänkieli names too.                                                                                        |
| **Lantmäteriet, Ortnamn nedladdning**         | Sweden                     | download | as above, **to confirm**                                                                   | Geotorget account, **to confirm**           | —                                                                                                                                | —                  | Lantmäteriet's pages are JavaScript only and could not be read; the product PDF and the OSM wiki say it is open.                                                                                                                                                     |
| **BEV, DLM Geographische Namen**              | Austria                    | download | CC BY 4.0 (BEV's metadata)                                                                 | none                                        | —                                                                                                                                | —                  | 130 000–220 000 names: settlements, mountains, glaciers, waters, field names. GeoPackage, SHP or CSV, once a year (July). **No search API in Austria**; basemap.at says it has none.                                                                                 |
| **Photon** (komoot's public server, OSM data) | world                      | API      | data ODbL (© OpenStreetMap contributors), software Apache 2.0                              | none                                        | "very occasional searches" only; "extensive usage will be throttled"                                                             | `*`                | Location bias (`lat`, `lon`, `zoom`), `osm_tag` filters. The bias is weak: huts near Großglockner with `osm_tag=tourism:alpine_hut` still list Poland first. Self-hosting needs ~95 GB for the planet.                                                               |
| **Nominatim** (OSMF's public server)          | world                      | API      | ODbL                                                                                       | none                                        | 1 request a second **for the whole app**; **search-as-you-type is forbidden**                                                    | `*`                | Ruled out for a search field.                                                                                                                                                                                                                                        |
| **Open-Meteo geocoding**                      | world (GeoNames)           | API      | CC BY 4.0, a link to Open-Meteo where shown                                                | none for non-commercial                     | 10 000 a day, 5000 an hour, 600 a minute, per IP and per app                                                                     | `*`                | Prefix from 3 letters, has `elevation` and `feature_code` (`PK` for peaks). Its geocoder is not in our own Open-Meteo.                                                                                                                                               |
| **GeoNames web service**                      | world                      | API      | CC BY 4.0                                                                                  | a username                                  | 10 000 credits a day, 1000 an hour, per username                                                                                 | —                  | Too tight for typing, and the username would be a key.                                                                                                                                                                                                               |
| **GeoNames dumps**                            | world                      | download | CC BY 4.0                                                                                  | none                                        | —                                                                                                                                | —                  | Per country or `cities1000` (towns over 1000 people). Has elevation and feature codes.                                                                                                                                                                               |

What this means:

- **Norway and Switzerland have good open APIs, and Sweden's needs a key.** A key may live only in the Worker's secrets
  (AGENTS.md), and that is one more reason the APIs are asked from there.
- **Austria has no search API** (decision 5: left out for now). Coordinates, stations, routes and views still work
  there, and the list says that place names are missing. Its open download (BEV) is the way in later.
- **The public OSM servers don't allow a search field** (Nominatim), or allow only very occasional use (Photon).
  Outside the three countries there are no place names (decision 3).
- **No source ranks for us.** Kartverket has no location bias, geo.admin.ch puts gondolas before peaks, and the app
  ranks everything itself.

## One interface, many sources

### Core (`packages/core/src/places.ts`, pure)

```ts
/** What a place is, in our words. The source's own word stays alongside (`sourceKind`). */
export type PlaceKind =
  // terrain
  | 'peak'
  | 'ridge'
  | 'pass'
  | 'glacier'
  | 'valley'
  | 'area'
  // water
  | 'lake'
  | 'river'
  // where people are
  | 'hut'
  | 'farm'
  | 'village'
  | 'town'
  // the rest
  | 'transport'
  | 'other';

export type Place = {
  /** Stable: the source's id and its own id, `ssr:313058`, `swissnames:102554`. */
  id: string;
  name: string;
  /** Other spellings and languages (Sami, Meänkieli, Romansh, historical): never translated. */
  alt?: string[];
  kind: PlaceKind;
  /** The source's word for it, as it comes (`Fjell`, `Alpiner Gipfel`, `TERRTX`), shown in parentheses. */
  sourceKind: string;
  at: LatLon;
  /** Height where the source gives one; Kartverket, geo.admin.ch and Lantmäteriet give none. */
  heightM?: number;
  /** Where it is, as the source says: municipality, county or canton. */
  context?: string;
  /** The source registry's id, for the credit. */
  source: string;
};

export type PlaceQuery = {
  text: string;
  /** The map's centre, for sources that can narrow by it. */
  near?: LatLon;
  limit?: number;
  signal?: AbortSignal;
};

/** Port: a live place-name search. One adapter per upstream API. */
export interface PlaceSearch {
  readonly id: string;
  search(q: PlaceQuery): Promise<Place[]>;
}

/** One row of the app's list: a place, or one of the app's own things. */
export type Hit = {
  what: 'place' | 'coordinate' | 'station' | 'region' | 'route' | 'view';
  id: string;
  name: string;
  /** The spelling that matched and where, for bold letters. */
  matched: { text: string; from: number; to: number };
  at?: LatLon;
  bbox?: BBox;
  place?: Place;
  score: number;
};
```

Also in core:

- **`normalize(text)`**: lower case, accents folded, `ø → o`, `æ → ae`, `å → a`, `ß → ss`. Used to compare and rank
  only; the upstream gets the text as typed.
- **`match(query, name)`**: which spelling matched and where, for the bold letters and the score: the whole name, its
  start, the start of a later word, an alternative name, or none of these (the upstream's fuzzy match).
- **`rank`, `merge`** (below), **`parseCoordinate`** (below).
- **Transverse Mercator** (`tm.ts`): to and from UTM and SWEREF 99 TM (the same projection, zone 33's meridian),
  used by the Swedish adapter and the coordinate parser alike.
- **The source registry** gets the port `places`, the three sources in `SOURCES` (licence, credit, access: `open` or
  `key`), and `prefer.places` for Norway, Sweden and Switzerland. Austria and the world have none. The list's credits
  come from there.

### Adapters (`packages/adapters`, one file per upstream API)

Each turns the API's answer into `Place`s and maps its types to `PlaceKind` with a table next to it. Each also keeps
the source's own word.

- **`norway/kartverket.ts`**, Kartverket's place names (`/navn`). It asks `sok=<text>*` (prefix), and from five
  letters on also `sok=<text>&fuzzy=true` in parallel, since the two can't be combined (tried: `galdhopig*` with
  fuzzy gives Galholman, Galdhøe, Gald). It asks up to 50 hits. With no location bias, a common start (`st*`) gives 50
  of thousands, so with `near` it also asks within the municipality there (`knr`, found once per 10 km cell with
  `/punkt`). It keeps the types a person outdoors looks for (terrain, water, huts and seters, farms, towns, passes,
  lifts) and drops the rest (addresses, sea floor, school districts, roads, other buildings). Historical names go into
  `alt`, and `stedsnummer` is the id.
- **`switzerland/geoadmin.ts`**, geo.admin.ch's SearchServer, `origins=gazetteer`, `sr=4326`, `limit=50`. The kind
  comes from the label's `<i>…</i>` and `objectclass`; the name and canton from the label. A small table gives the
  kind (`Alpiner Gipfel`, `Hauptgipfel` → peak, `Gondelbahn` → transport, `Gletscher` → glacier, …).
- **`sweden/lantmateriet.ts`**, Lantmäteriet's Ortnamn Direkt (v2.1), with the key from the Worker's environment. No
  key: Sweden has no place names and the app says so (decision 8). SWEREF 99 TM → WGS84 with `tm.ts`.

The registry (`registry.ts`) makes them, with their keys, as it does the weather sources.

### The app's own things (`apps/app/src/search/local.ts`)

`Hit`s from what is already in memory, with no network:

- **Weather stations**: the stations loaded for the view and the region (`useStations`).
- **Forecast regions**: from the area's bundle and the core files. Only while avalanche insight is on
  (`AVALANCHE_FEATURES`).
- **Your routes** (`whitelark.routes`).
- **Views**, built-in and your own. Picking one applies it, as in the views panel.
- **Coordinates** (below).

## Where it runs: the Worker (decision 1)

Three ways were weighed: straight from the browser to each API, through the Worker, or an index of our own built ahead
from the downloads. The Worker was chosen:

- **Keys stay on our servers** (Sweden's), as AGENTS.md wants.
- **geo.admin.ch wants a User-Agent with an application name and a contact**, which a browser can't set. The Worker
  sends `Whitelark (<contact>)`, with the contact from its environment (`SEARCH_CONTACT`), so each self-hosted stack
  names itself.
- **Cloudflare's cache answers repeated searches** for everyone, so popular names reach the upstream once a day.
- **The user's searches don't go to third parties** in their name: the upstream sees our Worker.

What it costs, and how the plan meets it:

- **It is request-time work for upstreams**, which `PLAN-one-read-path.md` removed for the weather. It is kept apart:
  its own route file (`services/edge/src/search.ts`), no bucket, and nothing else depends on it. When an upstream is
  down, only that country's names are missing.
- **Shared limits:** every user's searches come from Cloudflare's addresses. None of the three publishes a number, and
  geo.admin.ch calls a web app with 20 000 users a day fair use. Answers are cached for a day, and the app waits 250 ms
  after the last key before asking, so a word typed is one or two requests, not one per letter. An upstream's 429 is
  passed on as "busy", with no retries in the Worker.
- **Worker CPU** is small: one or two `fetch`es and mapping 50 records (a few milliseconds at most; waiting on
  the upstream is not CPU time). Measured in step 3.
- **Logs:** the Worker has `observability` on, which logs the request's address, so the typed text would sit in
  Cloudflare's logs. The search route sends its text in the path (`/api/search/no/<text>`) and the logs are told to
  leave out the search paths, or the text is hashed (decision 12, checked in step 3).

### The route

- **`GET /api/search/<region>/<text>`**, `region` one of `no`, `se`, `ch` (from `REGIONS`), with `?near=<lat>,<lon>`
  rounded to 0.1° (about 10 km, so neighbours share the cache) for sources that use it.
- **The answer:** `{ source, places: Place[] }`, in the upstream's order, at most 50. Unknown region or no source:
  404. An upstream timeout (3 s, `AbortSignal.timeout`): 504. A 429: 503 with `Retry-After`. Errors are `no-store`.
- **Cache key:** the region, the text normalized (trimmed, lower case, single spaces) and the rounded `near`.
  `Cache-Control: public, max-age=86400`.
- **CORS** as for the rest of `/api` (GET only).

### Offline (decision 6, proposed)

- The app's own things and coordinates always work, and so do recent picks.
- **Answers fetched before are kept** in the Cache API, as tiles are, under the same address, so a search typed online
  answers again without reception.
- Otherwise the list says, in one line, "Place names need a connection." In pack mode search never asks the network.
- Names inside packs (a file built from the downloads) are left for later.

## Merging and ranking

### Which sources

- **The countries in and near the view** (`regionAt` of the centre, plus any region the view touches) are asked first.
  The others are asked too, so "Matterhorn" typed over Jotunheimen still finds it. That makes three requests per
  search at most, each cached.
- **The app's own things** are always asked. They answer at once from memory.

### Score

One number per hit, from parts that are data in core (`RANK`), so they can be tuned without code:

- **Match:** the whole name equal to the text > the name starts with it > a later word starts with it > a match on
  an alternative name > the upstream's fuzzy match.
- **Kind:** a weight per `PlaceKind`. Places people travel to and from (peaks, huts, towns, passes, glaciers, lakes)
  weigh more than small ones (farms, rivers, `other`). The same for every sport, with no ski-only weights (decision 10).
- **Distance from the view's centre:** nothing inside the view, then falling off slowly with the logarithm of the
  distance, so a well-known far place with a better match still beats a poor match nearby.
- **The app's own things** come first when they match as well as a place: you named that route.

### The same place twice

- **From one source:** Kartverket answers both of its requests with some of the same names. The `id` decides.
- **From two sources at a border:** a peak on the Norwegian–Swedish border can come from both Kartverket and
  Lantmäteriet. Two hits are the same when their normalized names are equal, their kinds are in the same group
  (terrain, water, settlement), and they lie within 500 m (peaks, huts), 2 km (towns, lakes) or 5 km (areas). The one
  kept is from the country it lies in (`regionAt`), and the other's spelling goes into `alt`.

### Time and cancelling

- **One query per country:** `queryOptions` with `['search', region, normalized text, near]`, `staleTime` a day, the
  query's `signal` passed to `fetch`, and a 5 s timeout. TanStack Query cancels a query nobody waits for any more
  (typing on, closing the field), so a late answer never shows under newer text.
- **Results show as they come:** the app's own things and coordinates at once, each country when it answers. A late
  country adds its hits without moving the row under the pointer or the keyboard's selection (new hits go below until
  the next key).
- **A country that failed** gets one line at the bottom ("Sweden's names did not load", or "busy"), not an error over
  the list.

## Coordinates

`parseCoordinate(text, near?)` in core returns zero, one or two candidates. Two means the order was unclear, and the
one nearer the view comes first. Each is a hit at the top of the list with the coordinate written in decimal degrees.

- **Decimal degrees:** `61.6364, 8.3125`, `61.6364 8.3125`, `61,6364 8,3125` (Norwegian comma), with `N`/`S`/`E`/`W`/`Ø`
  on either side.
- **Degrees and minutes** (`61°38.18'N 8°18.75'E`) and **degrees, minutes and seconds** (`61°38'11"N 8°18'45"E`). `'`,
  `′`, `"`, `″` and spaces are all accepted.
- **UTM:** `32V 467830 6832870` or `32 467830 6832870` (zone needed). Norway's maps and rescue services use UTM 32 and 33.
  About 60 lines of formulas, no dependency.
- **MGRS:** `32VMP 67830 32870`, through the `mgrs` package (MIT, small, from proj4js). Cheap: decision 9.
- **Swiss LV95** (`2'617'000 1'096'000`) and **LV03** (`617000 096000`): swisstopo's published approximate formulas
  (about a metre), recognized only by their ranges.

A coordinate outside the world, or one that matches none of these, gives no coordinate hit. The places search still
runs on the text.

## The UI

### Where it sits

- **A magnifier button at the top of the right rail**, above settings. The rail "always stays, floats over the map, and
  never moves", so search is always in the same place. It is not a field across the top: the middle of the map stays
  free.
- **Desktop:** the button opens a field that grows left from the rail along the top edge (about 360 px), with the list
  under it, at most about eight rows, then it scrolls. `/` or Ctrl/⌘ K opens it from anywhere (added to `HOTKEYS`).
- **Phone (below 720 px):** the field takes the whole top row, the rails step aside as they do for settings, and the
  list fills down to the keyboard. A tap on the map, or the back gesture, closes it.
- One component, `ui/SearchBar.tsx` with `ui/SearchBar.css` (one level of nesting, the phone rule inside), the button a
  `Button` with `label="Search places (/)"`, the result rows plain buttons styled by the component (rows of a list,
  not `Chip` or `Tile`). A "×" `Button` `small` clears the text.

### Keyboard and touch

- The app's own things and coordinates filter at once; place names follow (below, "Time"). ↑/↓ move the selection, Enter picks it (the first if none is selected), Esc clears the text,
  then closes. The list is an ARIA `listbox`, the field a `combobox`.
- On a phone the keyboard's "Search" key picks the first row, and a tap picks a row. Scrolling the list doesn't pick.

### A row

```
▲  Galdhøpiggen                    2469 m
   Mountain (Fjell) · Lom, Innlandet · 34 km
```

- **A symbol per kind** (peak, hut, town, lake, glacier, pass, station, region, route, view, coordinate), in the theme's
  text colour (colour only where it carries data). Each symbol has its kind's word next to it on the second line, with
  the source's own word in parentheses, so no symbol stands without an explanation.
- **The name, with the matched letters bold.** When an alternative spelling matched (a Sami or historical name), it shows
  first, with the main name in parentheses. Names are never translated.
- **Height** where known, on the right. For places without one, the point card gives the terrain's height after
  picking.
- **Context and distance** from the map's centre ("34 km"; under 1 km in metres).
- **Credits** in one line under the list, for the sources in it ("Names: © Kartverket, © swisstopo"), from the registry.

### Picking

- **A place or a coordinate:** the map goes there (`flyTo`, a zoom from the kind: 13 for peaks and huts, 12 for towns,
  10 for areas; clear of the panels, as `goTo` does), and the point is picked: the point card opens with the weather,
  terrain and forecast for it. That is the same thing as tapping it on the map, so search adds no new kind of point.
- **A station:** its card (`openStation`). **A region:** the map fits its outline. **A route:** it opens in the routes
  panel. **A view:** it is applied.
- The field closes, keeping the text, so `/` and ↑ get back to the list.

### Before typing, and nothing found

- **Empty field:** the last eight things you picked ("Recent"), with a "Clear" `Chip`. Stored as hits (name, kind, point,
  id) in `whitelark.search.recent`, on this device only. Text typed but not picked is not kept.
- **Nothing found:** "No places named 'xyz' in Norway, Sweden or Switzerland." Plus, if the text looks like a
  coordinate that didn't parse, an example of the formats behind an `InfoTip`.
- **Under two letters:** only the app's own things and recent picks, no request.

### Turning it off

Search is used by most people in every view, so it starts on. It is a tool, not a way of looking at the map, so it is
a device preference (`prefs.ts`, `search: boolean`, in Settings) rather than a view field (decision 4).

## Decisions

Confirmed 2026-12-20:

1. **Where it runs: through the Worker**, `/api/search/<region>/<text>` asking each country's live API, with
   Cloudflare's cache. Not an index of our own, and not straight from the browser.
2. **What picking does:** the map goes there and the point is picked (point card), as a tap on the map would. No new
   "search result" marker.
3. **Outside Norway, Sweden and Switzerland: no place names.** No GeoNames, Photon or Nominatim.
4. **Turning it off:** a device preference in Settings (on by default), not a view field.
5. **Austria is left out for now:** it has no search API. Coordinates and the app's own things work there.

Proposed, to confirm:

6. **Offline:** the app's own things, coordinates, recent picks, and answers fetched before (kept in the Cache API).
   No names in packs for now.
7. **Where it sits:** a magnifier at the top of the right rail, opening a field along the top edge (desktop) or the
   whole top row (phone). `/` and Ctrl/⌘ K.
8. **Sweden:** Lantmäteriet's Ortnamn Direkt, with a key from a Geotorget account in the Worker's secrets, once its
   licence (CC0 or CC BY 4.0) and terms are read with an account. Without the key, Sweden has no place names, as
   Austria. A self-hoster can leave the key out.
9. **Coordinates:** decimal, degrees-minutes(-seconds), UTM, MGRS (`mgrs`, MIT) and Swiss LV95/LV03.
10. **Kind weights in ranking:** one set for all sports (no per-view weights for now).
11. **The app's own things in search:** stations, forecast regions (only with avalanche insight on), routes and views.
    Not observations: they come and go, and the "nearby" lists already find them.
12. **The typed text stays out of the Worker's logs** (the search paths left out of `observability`, or the text
    hashed).

## Steps

Each one shippable and checked in the browser (dev server, the built-in browser, `window.whitelarkMap`), with its
release note.

1. **Core:** `places.ts` (types, port, `normalize`, `match`, `rank`, `merge`), `tm.ts`, `coords.ts`
   (`parseCoordinate`), the `places` port in the registry. Tests: normalizing (ø, ß, Sami letters), matching (word
   starts, alternative names), ranking (a nearby farm against a far peak), merging (a border peak from two sources),
   and every coordinate format, with known points (Galdhøpiggen, the Matterhorn, Kebnekaise) checked against
   Kartverket's, swisstopo's and Lantmäteriet's own values.
2. **The field, without place names:** `ui/SearchBar.tsx` with the rail button, hotkeys, keyboard and touch, recent
   picks, empty and error states, and the app's own things plus coordinates (`search/local.ts`). Shippable alone: it
   finds coordinates, stations, regions, routes and views. Checked on desktop and at 375 px.
3. **Norway:** `norway/kartverket.ts` with saved real answers in `test/fixtures/` (a prefix search, a fuzzy search, a
   name with a historical spelling, a Sami name, a municipality search), the Worker's `search.ts` with its tests (the
   cache key, timeout, 429, unknown region), `SEARCH_CONTACT`, the logs, and the app's queries. Measure the Worker's
   CPU and the time to the first row. Checked: "galdh", "Glittertind", "galdhopiggen" (no ø), a common start ("st")
   near Lom.
4. **Switzerland:** `switzerland/geoadmin.ts` with fixtures ("Matterhorn" with its gondolas, a hut, a name in
   Romansh). Checked: "Matterhorn" gives the peak first.
5. **Sweden** (decision 8): an account, the key, the licence read; `sweden/lantmateriet.ts` with fixtures (Kebnekaise,
   a Sami name), merging at the border. Checked: a border peak shows once.
6. **Offline** (decision 6): answers kept in the Cache API, pack mode. Checked with the network blocked.
7. **Docs:** `apps/app/README.md` (Search), `packages/adapters/README.md` (place names and credits),
   `services/edge/README.md` (the route, `SEARCH_CONTACT`, the Swedish key), `infra/README.md` and the release note's
   `infra` front matter (the new environment values).

## Later

- Austria, from BEV's open names (CC BY 4.0, a download only), and names in packs: both need an index built from
  downloads.
- Saved points (a pin with a name), which search would then find.
- OpenStreetMap's huts and trailheads (ODbL: a derived database must stay open; fine for us, but its own decision).
- Search by what, not only by name: "huts near here", "peaks over 2000 m in view".
- Per-view kind weights (paddling: lakes and rivers first).

## Status

- 2026-12-20: first draft proposed our own index built ahead; the user chose live APIs through the Worker, no names
  outside the three countries, Austria left out for now, picking opens the point card, and a device setting to turn it
  off. Plan rewritten to match. Waiting for decisions 6–12.
