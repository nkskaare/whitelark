# Plan: search

Status: proposed, 2026-12-20. Decisions not yet confirmed.

A search field: type a mountain, hut, lake or town, a weather station, one of your routes, or a coordinate, and the
map goes there. The roadmap sketched it as "Place search (later, online only)" with one live adapter per country. This
plan keeps the one interface for many sources, but proposes building the place names ahead into an index of our own,
as the rest of the app's data is built (`docs/PLAN-one-read-path.md`). That also makes search work offline.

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
- **The Worker** (`services/edge`, Hono) answers only from the bucket, with Cloudflare's cache in front, except
  `/api/wind`, which it passes on. Nothing on request asks an upstream through us (decision A of
  `PLAN-one-read-path.md`).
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

Conclusions:

- **Norway and Switzerland have good open APIs. Austria has none, and Sweden's needs a key.** A live-API design gets
  two countries well and two badly.
- **Every country has an open download.** Austria's and Norway's need nothing. Sweden's may need an account, which
  only the builder would use, so it is a server-side key as AGENTS.md wants.
- **The public OSM servers don't allow a search field** (Nominatim), or only very occasional use (Photon).
- **No source ranks for us.** Kartverket has no location bias, geo.admin.ch puts gondolas before peaks, and Photon's bias
  is weak. We rank ourselves whichever way the names come.

## One interface, many sources

### Core (`packages/core/src/places.ts`, pure)

```ts
/** What a place is, in our words. The source's own word stays alongside (`sourceKind`). */
export type PlaceKind =
  | 'peak'
  | 'ridge'
  | 'pass'
  | 'glacier'
  | 'valley'
  | 'area' // terrain
  | 'lake'
  | 'river' //                                          water
  | 'hut'
  | 'farm'
  | 'village'
  | 'town' //                       where people are
  | 'transport'
  | 'other';

export type Place = {
  /** Stable: the source's id and its own id, `ssr:313058`, `swissnames:…`. */
  id: string;
  name: string;
  /** Other spellings and languages (Sami, Meänkieli, Romansh): searched too, never translated. */
  alt?: string[];
  kind: PlaceKind;
  /** The source's word for it, as it comes (`Fjell`, `Alpiner Gipfel`, `TERRTX`), shown in parentheses. */
  sourceKind: string;
  at: LatLon;
  /** Height where the source has it (swissNAMES3D, GeoNames); others: none. */
  heightM?: number;
  /** Where it is, as the source says: municipality, county or canton. */
  context?: string;
  /** The source registry's id, for the credit. */
  source: string;
};

export type PlaceQuery = {
  text: string;
  /** For ranking: the map's centre and view. */
  near?: LatLon;
  view?: BBox;
  limit?: number;
  signal?: AbortSignal;
};

export type Hit = {
  /** Place results, and the app's own things, all as one list. */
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

/** Port: anything that can answer a search. */
export interface PlaceSearch {
  readonly id: string;
  search(q: PlaceQuery): Promise<Hit[]>;
}

/** Port: a place-name source read in full by the builder (a download). */
export interface PlaceNameSource {
  readonly id: string;
  places(): AsyncIterable<Place>;
}
```

Also in core:

- **`normalize(text)`**: lower case, accents folded, `ø → o`, `æ → ae`, `å → a`, `ß → ss`, `ü → u`; the same on both
  sides, so "galdhopiggen" finds Galdhøpiggen and "grossglockner" finds Großglockner.
- **`match(query, place)`**: every word of the query is the start of a word of the name or of an alternative name
  ("vesle galdh" finds Vesle Galdhøpiggen; "piggen" doesn't, since it starts no word). From five letters on, one typo
  is allowed (one letter wrong, missing, extra or swapped).
- **`rank`, `merge`** (below), **`parseCoordinate`** (below).
- **The source registry** gets a port `places` and the name sources in `SOURCES`, with licence and credit, and each
  region's `prefer.places`. The search credits come from there, as the weather credits do.

### Adapters (`packages/adapters`, one file per upstream)

The `PlaceNameSource`s, each reading one download into `Place`s and mapping its types to `PlaceKind` (a table per
source, kept next to it):

- `norway/ssr.ts`: Kartverket's SSR. Keeps the name types a person outdoors looks for (terrain, water, huts and
  seters, farms, towns, passes, lifts), drops the rest (addresses, sea floor, school districts, roads, buildings that
  aren't huts). Historical names (`navnestatus: historisk`) go into `alt`.
- `switzerland/swissnames.ts`: swissNAMES3D, LV95 → WGS84, with heights.
- `austria/bevnames.ts`: BEV's DLM Geographische Namen.
- `sweden/ortnamn.ts`: Lantmäteriet's Ortnamn, SWEREF 99 TM → WGS84 (decision 5).
- `global/geonames.ts`: GeoNames `cities1000`, for towns anywhere (decision 6).

The registry (`registry.ts`) makes them, as it does the weather sources.

### The app's own things (`apps/app/src/search/local.ts`)

`PlaceSearch`es over what is already in memory, no network:

- **Weather stations**: the stations loaded for the view and the region (`useStations`).
- **Forecast regions**: from the area's bundle and the core files. Only while avalanche insight is on
  (`AVALANCHE_FEATURES`).
- **Your routes** (`whitelark.routes`).
- **Views**, built-in and your own. Picking one applies it, as in the views panel.
- **Coordinates** (below).

## Where it runs

Three ways were weighed.

**A. In the browser, straight to each live API.** Kartverket and geo.admin.ch allow it (CORS `*`, no key). Each user
counts against the source's limits on their own, which is how Open-Meteo-style per-IP limits are meant. But Sweden needs a
key, which can't go in the app. Austria has no API, so it would need Photon, which is "very occasional" only.
geo.admin.ch wants a User-Agent with a contact, which a browser can't set. Every keystroke would tell a third party what
you look for, and it doesn't work offline.

**B. Behind the Worker, `/api/search` passing on to the live APIs**, with Cloudflare's cache. That solves the key and
the User-Agent. But it is the first request-time work for upstreams since `PLAN-one-read-path.md` removed it, every
user's searches come from Cloudflare's addresses (per-IP limits become shared limits), and a slow upstream costs Worker
time. Austria and offline are still not solved.

**C. Built ahead (proposed).** The builder reads each country's download once a month into one name index of our own.
It writes the index to the bucket as small files, and the Worker serves them like the tiles. The app does the matching
itself.

- **No upstream sees a search.** No limits to share, no keys in the app, the same quality in all four countries, and
  no new kind of Worker work: a cached read of the bucket, under a millisecond of CPU.
- **Your typing stays on the device.** Only the first two letters reach us (they choose the file). The rest is matched
  locally.
- **Offline for free:** a pack gets the names inside its box (below).
- **No request per keystroke:** one file per two-letter start, then every further letter filters what is in memory. So
  there is nothing stale to cancel and nothing slow holds up typing.
- **The cost:** a new build step and its downloads (some hundred MB a month), names up to a month old (they change
  slowly), and an index in the bucket. A rough guess, to measure in step 3: Norway's SSR is about a million names, about
  half kept, at about 50 bytes each when gzipped. That is ~25 MB for Norway and less for the others, against R2's free
  10 GB with 6.9 GB used.

### The index

- **Built by the conditions builder** (`services/conditions/src/products/names.ts`), per region, once a month or when a
  source's file changes (its `Last-Modified`). It goes source → `Place` → kept or not → shards.
- **Sharded by the first two letters** of each word of each name, normalized (`ga`, `st`, `ø` → `o`). A shard over
  ~200 KB gzipped is split by three letters, and an index file lists the splits. Each record is short: id, name, alt,
  kind, source kind, point at 5 decimals, height, context.
- **In the bucket:** `names/<build>/<region>/<key>.json` (gzipped JSON, as the tiles are), and `names/latest.json`
  naming the build and each region's shard list.
- **The Worker:** `/api/search/latest` (five minutes' cache) and `/api/search/<build>/<region>/<key>` (immutable), a
  route next to `tilesets.ts`.
- **The format is behind an interface** (`NameIndex` in core: `shardKey(text)`, `encode`, `decode`), so a later
  switch (one SQLite file, a binary format) is one new implementation.

### Offline

- The app's own things are always searched, and coordinates always work.
- **Packs carry their names:** `pipeline/packs/build_pack.py` adds a third file, `names` (the index's records inside the
  pack's box, one gzipped JSON file, likely well under 1 MB), and `PackKind` gets `'names'`. In pack mode search reads
  only it.
- **Online, shards fetched before stay** in the Cache API, as tiles do, so names searched once still work without
  reception.
- When offline and outside a pack, the list says so in one line ("Offline: places only in your saved areas").

## Merging and ranking

### Which sources

- **The index is asked for the regions in and near the view** (`regionAt` of the centre, plus any region the view
  touches), then the rest. Each region's shard is one request, and a typed "Matterhorn" while looking at Jotunheimen
  still finds it.
- **The app's own things** are always asked. They answer at once from memory.

### Score

One number per hit, from parts that are data in core (`RANK`) so they can be tuned without code:

- **Match:** the whole name equal to the query > the name starts with it > a later word starts with it > a match on
  an alternative name > a match with a typo.
- **Kind:** a weight per `PlaceKind`. Places people travel to and from (peaks, huts, towns, passes, glaciers, lakes)
  weigh more than small ones (farms, rivers, `other`). The same for every sport: no ski-only weights. A view could set
  its own later (not now).
- **Distance from the view's centre:** nothing inside the view, then falling off slowly with the logarithm of the
  distance, so a well-known far place with a better match still beats a poor match nearby.
- **The app's own things** come first when they match as well as a place: you named that route.

### The same place from two sources

At a border, a peak can be in both Kartverket's and Lantmäteriet's names, and a Swiss–Austrian one in both swisstopo's
and BEV's. Two place hits are the same when their normalized names are equal, their kinds are in the same group
(terrain, water, settlement), and they lie within 500 m (peaks, huts), 2 km (towns, lakes) or 5 km (areas). The one kept
is from the source of the country it lies in (`regionAt`); the other's spelling goes into `alt`. The builder does this
across regions once, and the app does it again only for what it merges itself (GeoNames' towns against the countries').

### Time

- **Each shard request has a 4 s timeout** (`AbortSignal.timeout`), and the query's own signal cancels it when the
  user types past it or closes the field. Through TanStack Query: one `queryOptions` per shard,
  `['names', build, region, key]`, `staleTime: Infinity` (a build never changes), so the same shard asked twice is one
  request.
- **Results show as they come:** the app's own things and the regions already in memory at once; a late region adds
  its hits without moving the row under the pointer or the keyboard's selection (new hits go below until the next
  keystroke).
- A region whose shard failed gets one line at the bottom ("Sweden's names did not load"), not an error over the list.

## Coordinates

`parseCoordinate(text, near?)` in core returns zero, one or two candidates. Two means the order was unclear, and the
one nearer the view comes first. Each is a hit at the top of the list with the coordinate written in decimal degrees.

- **Decimal degrees:** `61.6364, 8.3125`, `61.6364 8.3125`, `61,6364 8,3125` (Norwegian comma), with `N`/`S`/`E`/`W`/`Ø`
  on either side.
- **Degrees and minutes** (`61°38.18'N 8°18.75'E`) and **degrees, minutes and seconds** (`61°38'11"N 8°18'45"E`). `'`,
  `′`, `"`, `″` and spaces are all accepted.
- **UTM:** `32V 467830 6832870` or `32 467830 6832870` (zone needed). Norway's maps and rescue services use UTM 32 and 33.
  About 60 lines of formulas, no dependency.
- **MGRS:** `32VMP 67830 32870`, through the `mgrs` package (MIT, small, from proj4js). Cheap: decision 8.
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

- Typing filters at once; ↑/↓ move the selection, Enter picks it (the first if none is selected), Esc clears the text,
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
- **Nothing found:** "No places named 'xyz' in Norway, Sweden, Switzerland and Austria." Plus, if the text looks like a
  coordinate that didn't parse, an example of the formats behind an `InfoTip`.
- **Under two letters:** only the app's own things and recent picks, no index request.

### Turning it off

Search is used by most people in every view, so it starts on. It is a tool, not a way of looking at the map, so it is
a device preference (`prefs.ts`, `search: boolean`, in Settings) rather than a view field (decision 7).

## Decisions (to confirm)

1. **Where it runs: C, our own name index built ahead** from each country's open download, served from the bucket by
   the Worker, matched in the app. Not live APIs, either from the browser (A) or through the Worker (B).
2. **Offline: packs carry their names** (a third pack file), and shards fetched before stay in the Cache API. Search
   works without reception inside saved areas; the app's own things and coordinates always work.
3. **What picking does:** the map goes there and the point is picked (point card), as a tap on the map would. No new
   "search result" marker.
4. **Where it sits:** a magnifier at the top of the right rail, opening a field along the top edge (desktop) or the
   whole top row (phone). `/` and Ctrl/⌘ K.
5. **Sweden:** Lantmäteriet's Ortnamn download, if its licence and account terms check out when step 4 gets there
   (an account only the builder uses). Until then GeoNames' Swedish names (peaks, lakes, towns: fewer, but open).
6. **Outside the four countries:** GeoNames' `cities1000` (towns, CC BY 4.0, about 150 000), so "Chamonix" finds
   Chamonix, though there is no weather there. No Photon or Nominatim.
7. **Turning it off:** a device preference in Settings (on by default), not a view field.
8. **Coordinates:** decimal, degrees-minutes(-seconds), UTM, MGRS (`mgrs`, MIT) and Swiss LV95/LV03.
9. **Kind weights in ranking:** one set for all sports (no per-view weights for now).
10. **The app's own things in search:** stations, forecast regions (only with avalanche insight on), routes and views.
    Not observations (they come and go, and the "nearby" lists already find them).

## Steps

Each one shippable and checked in the browser (dev server, the built-in browser, `window.whitelarkMap`), with its
release note.

1. **Core:** `places.ts` (types, ports, `normalize`, `match`, `rank`, `merge`), `coords.ts` (`parseCoordinate`), the
   `places` port in the registry. Tests: normalizing (ø, ß, Sami letters), matching (word starts, one typo), ranking
   (a nearby farm against a far peak), merging (a border peak from two sources), every coordinate format, with known
   points (Galdhøpiggen, the Matterhorn, Kebnekaise, the Großglockner) checked against Kartverket's, swisstopo's and
   GeoNames' own values.
2. **The field, without place names:** `ui/SearchBar.tsx` with the rail button, hotkeys, keyboard and touch, recent
   picks, empty and error states, and the app's own things plus coordinates (`search/local.ts`). Shippable alone:
   it finds coordinates, stations, routes and views. Checked on desktop and at 375 px.
3. **Norway's names:** `norway/ssr.ts` (fixture: a few hundred real SSR records around Lom, with a historical name and
   a Sami name), the builder's `names` product, the Worker's `/api/search` route (test with the test bucket), and the
   app's index search with TanStack Query. **Measure** the index's size and the build's time, and how fast a shard
   matches on a phone (`?perf`). Checked: "galdh", "Glittertind", a typo, a name only in Sami.
4. **Switzerland, Austria, Sweden, the world's towns:** `swissnames.ts`, `bevnames.ts`, `ortnamn.ts` (or GeoNames,
   decision 5), `geonames.ts`, each with a fixture, and the merging across borders. Checked: "Matterhorn" gives the peak
   first, "Großglockner" and "grossglockner", a border peak once.
5. **Offline:** the `names` file in packs (`pipeline/packs`), `PackKind`, and search in pack mode. Checked in pack mode
   with the network blocked.
6. **Docs:** `apps/app/README.md` (Search), `packages/adapters/README.md` (place names, credits), `services/edge` and
   `services/conditions` READMEs, the front README's feature list if a newcomer must know, `infra` front matter in the
   release note of step 3 (the builder downloads names: a self-hoster needs the disk and, for Sweden, perhaps an
   account).

## Later

- Saved points (a pin with a name), which search would then find.
- Live APIs as an extra for the freshest names, through the same `PlaceSearch` port, if the monthly build proves too
  old.
- OpenStreetMap's huts and trailheads (ODbL: a derived database must stay open; fine for us, but its own decision).
- Search by what, not only by name: "huts near here", "peaks over 2000 m in view".
- Per-view kind weights (paddling: lakes and rivers first).

## Status

- 2026-12-20: plan written, sources checked. Waiting for the decisions.
