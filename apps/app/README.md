# The app (`apps/app`)

React 19, MapLibre GL JS 6 and Vite; shipped to iOS with Capacitor. All MapLibre code is in `src/map/`, storage in
`src/data/`, the panels and controls in `src/ui/`. Paths below are under `src/` unless they say otherwise.

```bash
pnpm dev      # http://localhost:5199, from the repo root
```

The dev server proxies `/api` to the Worker (8787, `services/edge` in Docker Compose, or `WORKER_URL`), as on
whitelark.app: the conditions, our map tile sets, and the wind model, which the Worker passes on to the wind service
(`pnpm wind`, 5200). Where no wind service answers, the wind model's tab is hidden (`windServed` in `windModel.ts`).

To skip the disclaimer while developing, start with `VITE_DISCLAIMER=off pnpm dev`, or put `VITE_DISCLAIMER=off` in
`apps/app/.env.development.local` (git ignores it). It works on the dev server only: a built site always asks.

## Where the data comes from

- **Weather tiles** built ahead by the conditions builder for each region ([services/conditions](../../services/conditions/README.md))
  and served by the Worker, read by `data/conditions.ts`, decoded in a worker. The point card and routes ask
  `/api/conditions/cells` for every model at the finest cells around them.
- **The manifest** (`useManifest`) says what there is before any of it is loaded: the models, the variables and hours of
  each run, and the days of daily values. The time track, Auto and the greyed layers go by it. The app opens without
  waiting for it; the map, cards and graphs fill in as their data comes, and say so when there is none
  (`docs/PLAN-drop-bundle.md`). Offline, the last manifest and the tiles seen before answer from the Cache API;
  a new manifest clears the tiles and core files it no longer names (`dropOldFiles`).
- **Map and terrain tiles** straight from each provider (`map/tileFetch.ts`), or from a provider's PMTiles archive by
  range (swisstopo's, for packs); our prebuilt tile sets from our own
  `/api/tilesets/<name>/{z}/{x}/{y}` (the Worker).
- **Offline packs** in OPFS (`data/packStore.ts`). In pack mode nothing goes to the network. A pack of any box is
  built on the device (`data/packBuild.ts`): each map that shows in the box (core's `packTileLayers`) in an archive of its
  own, fetched through `map/tileFetch.ts`, in batches that resume after a stop. Pictures are re-encoded (WebP, or JPEG/PNG
  where the browser can't write WebP); the vector tiles of the maps we draw ourselves are kept as they are, packed with
  gzip, at every detail level. A tile that fails stops the build; only a 404 means there is none. Pack mode draws the maps
  with the same code as online (`applyBasemap` in `map/MapView.tsx`, its tiles from `packMapTiles`), so borders, relief and
  tapping names work the same. A pack from before December 2026 holds one flattened picture layer (`topo-pack`) and still
  opens; one whose map the app now draws from another tile set says to make it again (`packOutdated`). Its conditions (`data/packWeather.ts`): the files the app reads online, at the same paths, for the box only
  (one model, its wind aloft, the daily products, the avalanche parts; no stations, whose values would be stale), in the
  folder `<id>.conditions`; "Update weather" fetches the latest run. In pack mode every read of the conditions API answers
  from that folder (`setPackConditions` in `data/conditions.ts`): the map's weather and daily tiles, wind aloft, the
  avalanche parts, and the point card's cells, cut out of the pack's tiles as the service cuts them (core's
  `cellsFor`). Auto takes the pack's model, and no stations show.
  The offline panel (`OfflinePanel.tsx`) makes one: "New offline area" draws a box over the map in sight
  (`map/packBox.ts`: corner handles to change it, the middle one to move it; on a phone the panel folds away), and
  shows the size at each detail level against the limit (core's `planPack`; no choice of level where it changes nothing), the forecast model, the maps' credits,
  and what part of the box will be blank. A stopped download is listed to continue. The maintainer's prebuilt packs
  are no longer offered; one already installed still opens.

## How it loads data

Everything the app asks for goes through [TanStack Query](https://tanstack.com/query) (`docs/PLAN-query.md`): one
client in `data/query.ts`, and a small hook per kind of data in the file that owns it, so a component reads
`useManifest(pack)` instead of an effect. The query key is what the answer depends on; an answer for an old key never
shows under a new one, and the same key asked twice is one request.

| Hook                                                                     | File                                                             | What it does besides loading                                                                          |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `useManifest`, `useCore`                                                 | `data/conditions.ts`                                             | manifest every 5 min while in front and on coming back; `startConditions` asks before the map is made |
| `useWeatherInView`, `useDailyInView`, `useAloftInView`                   | `data/conditions.ts`                                             | draws what is in memory at once, then again when the view's tiles are in                              |
| `useCells`                                                               | `data/conditions.ts`                                             | the point's and the route's cells; the last answer for the same box stays while a new run loads       |
| `useStations`, `useStationSeries`                                        | `stations.ts`, `StationCard.tsx` (queries in `data/stations.ts`) | the last hour's values stay while the next hour loads                                                 |
| `useRadarFrames`                                                         | `data/radar.ts`                                                  | every 5 min while in front                                                                            |
| `useWindModel`, `useTerrain`, `useSky`, `useRouteProfile`, `useRouteSun` | `windModel.ts`, `PointCard.tsx`, `sunHours.ts`, `route/`         | wait for their inputs to settle (`data/useSettled.ts`)                                                |

The client's defaults: queries run whatever the browser says about the network (`networkMode: 'always'`: our
fetchers answer from the Cache API when offline), no retries, no deep comparison of answers (they hold large grids;
a query that should keep an equal answer says how), and no refetch on focus unless a query asks. The storage stays
ours: tiles, core files and the last manifest in the Cache API, decoded tiles in `data/conditions.ts`' own memory,
packs in OPFS. Query only holds answers in memory. A new kind of data: a `queryOptions` next to its fetcher and a
`useX` hook, with `skipToken` while it has nothing to ask for.

## Screen

The map fills the screen; the middle stays free.

- **Two rails**, one component (`ui/Rail.tsx`, `docs/PLAN-rails.md`): columns of icons that always stay, float over
  the map, and never move.
  - **Left** (`ui/SidePanel.tsx`): the panel's tabs (the menu, the routes, the wind model, the picked
    point) and the layer buttons you pinned there. A tab opens the panel beside it.
    A card's × (or Esc) folds the whole panel away and lets go of what was picked. A card opened from another one (a
    station from a point's nearby list) has a Back button instead of its icon (`trail` in `App.tsx`). The phone's sheet
    has neither.
  - **Right** (`App.tsx`, `map/MapButtons.tsx`): settings, 3D, location, the map's sources, compass. No zoom buttons.
- **Where the map opens** (`map/startCamera.ts`): where it was last time on this device; on a first visit, a guess
  from the time zone (`guessStartPlace` in core: no permission, no network), then the device's position if location
  is already allowed. It never asks for location at start.
- **Your location** (`map/userMarker.ts`, `map/heading.ts`): a dot in the theme's accent, the accuracy circle, and a
  cone towards where the phone faces, from its compass (on an iPhone asked for with the first tap on location), else
  the direction you move in. A second look, the wind direction arrow in the accent, is built in but not in settings
  yet (`locationMarker` in `prefs.ts`). MapLibre's GeolocateControl does the watching and following, its own dot turned
  off.
- **Footer** along the bottom (`ui/Footer.tsx`): the time track, the legend, and when big (F, or drag it up) the graphs
  for the picked point or route. On a phone it is a bottom sheet, and picks open in it as pages you swipe between
  (`ui/SheetPages.tsx`). One line heads it: the picked thing's name (the card's own head, `ui/CardHead.tsx`, moves up
  there), the page's name in grey, and the dots.
- **On a phone** (below 720 px): the side panel is a drawer from the left, down to just above the footer; each rail
  can be swiped away towards its edge; settings fill the screen; a first tap on the map closes what is open, the next
  one picks.

Shared parts: `ui/Rail.tsx`, `ui/Button.tsx` (`Button`, `ButtonGroup`, `Segmented`, `Chip`, `Tile`), `ui/Drawer.tsx`,
`ui/CardHead.tsx`, `ui/NearbyList.tsx`, `ui/GraphDrawer.tsx`, `ui/TimeChart.tsx`, `ui/ScaleBar.tsx` (every colour
bar). Each component has its CSS file next to it; `styles.css` is only the base. Plans: `docs/PLAN-rails.md`, `PLAN-sidebar.md`,
`PLAN-mobile.md`, `PLAN-phone-sheet.md`, `PLAN-sheet-pages.md`, `PLAN-consolidate.md`, `PLAN-css-split.md`.

**Time** is the main control. Past hours (hatched) show history and the snow model, future hours the best model for the place. With
history on, now is in the middle of the track, and the past gets narrower and coarser with age: it stops at every hour
for the last 2 days, every 3 hours to 7 days, every 6 hours before that (heavy lines mark the changes). Its ruler
(`ui/TrackTicks.tsx`) has a line per day and shorter ones at 12, 6, 3 and 1 hours, as far as the track stops there and
there is room. The forecast stops at its own steps, hourly and then 3-hourly. Dragging, the arrow keys and play all use
these stops. The point's and station's graphs draw on the same scale (`timeScale` in `packages/core/src/timeScale.ts`).
With history off, or under 2 days of it, the track is one even scale in hours. Sums (new snow, rain) total over a
window of 24 h to 7 days before or after the slider. While dragging, the thumb follows the finger on its own and the
map follows in a React transition, so a slow map never holds it back (`ui/TimeSlider.tsx`). Move the finger up over the
map while dragging and time slows to a half, a quarter or an eighth of the finger's movement, for fine scrubbing. In
the iOS app each new stop gives a soft haptic tick, and a new day a firmer one (`ui/haptics.ts`).

## Layers

Registry: `ui/symbols.tsx`. Colour scales are absolute and live in `packages/core/src/scales.ts`.

- **Weather layers** move with time, one at a time, as six buttons with options (`WEATHER_GROUPS`):
  - **Wind:** speed, gusts, and wind aloft in 3D.
  - **Temperature:** air, freezing level.
  - **Precipitation:** per hour (snow in blues, rain in greens), rain or snow on the terrain, rain sum, radar.
  - **Snow:** new snow, snow depth, wet snow.
  - **Cloud:** cover, terrain in cloud.
  - **Sun:** sun or shade on the terrain, UV index.
- **Map features**, any number at once: slope, aspect, avalanche danger, the terrain filter, observations, forecast
  regions, weather stations.

How some of them work:

- **Freezing level and cloud** are drawn against the terrain: the height is compared with the elevation under every
  pixel, terrain above the freezing level (or inside the lowest cloud layer) is shaded, and a line marks where they
  meet. MET Nordic and ECMWF have no freezing level of their own; it comes from the pressure-level column
  (`packages/core/src/atmosphere.ts`).
- **Rain or snow on the terrain** puts the snow line 300 m below the freezing level, with a 300 m sleet band around it.
  It is our estimate, behind the `PhaseEstimator` interface (`packages/core/src/phase.ts`) so it can be swapped.
- **Sun exposure** is worked out on the device: the sun's position, whether each slope faces it, and cast shadows
  (a ray marched towards the sun over ~75 m terrain), dimmed by cloud. While it is on, time moves in 10-minute
  steps, so play sweeps the shadows through the day. Settings → Advanced has a lighter model without shadows.
- **Terrain filter** (E, `docs/PLAN-terrain-filter.md`): up to four rules of slope, aspect and height, each in its own
  colour. **From the forecast** fills it with the avalanche problems at the map centre. While it is on, its rules are a
  section of the menu that folds.
- **Radar** is RainViewer's last 2 hours, online only (`packages/adapters/src/global/rainviewer.ts`).
- **UV index** is the day's highest from GFS (the daily product `uv-daily`, per 9 km cell), in WHO's bands
  (`docs/PLAN-uv.md`). It is for the model's own ground without snow: snow reflects up to about 80 % of UV, and UV rises
  about 10 % per 1000 m. Nothing is drawn under 1.

What the help texts in the app leave out (they say what a thing is, not how it is made: AGENTS.md):

- **Precipitation per hour:** where snow and rain both fall, the larger in water shows. Further out the model gives 3-hour totals,
  shown per hour. Rain or snow is the model's own call at its ground height (MET Nordic: split at 0 °C).
- **Terrain in cloud:** the lowest layer with cloud cover over 50 % on the pressure levels, which are 500–1500 m apart.
- **The snow line's margin** of 300 m is a rule of thumb; in reality it is 100–500 m.
- **Station dots:** in the past, the value in that hour (14 days kept); from now on the latest, hollow when it is over 3 hours old
  or the slider is in the future. Values the network flags as doubtful are left out.
- **Slope and the terrain filter:** the terrain has cells of about 20–40 m online, 10 m in Norway's packs and 6 m in
  Switzerland's. Aspect counts from 10° in the aspect layer and from 5° in the filter.
- **A route's months:** where its source gives none, winter sports count as December to May, the others as June to October.
- **Sun:** night is the sun more than 6° under the horizon; before that is twilight, with every slope in shade.
- **Wind model:** the box faces the wind. Air comes in on the upwind edge with the forecast's wind at each height and leaves
  through the sides and the back (`packages/windmodel`).

## Drawing on the graphics card

WebGL2 is required; there is no CPU fallback.

- **Terrain overlays** (slope, aspect, danger, the filter, freezing level and cloud, rain or snow, sun): one fragment
  shader draw per elevation tile, in a worker (`map/terrainGl.ts`, `map/terrainWorker.ts`), handed to MapLibre as an
  image and draped on the terrain. Each elevation tile is downloaded once and shared with the 3D terrain and relief.
  The CPU versions in `map/terrainTiles.ts` stay as the reference: `whitelarkTiles.compareTile(kind, url)` in the dev
  console draws a tile both ways and counts the pixels that differ.
- **Weather fields** (`map/weatherGl.ts`): bicubic between the grid's nodes, through the absolute scales, into a canvas
  MapLibre drapes on the terrain (`whitelarkWeather.compare()` checks it against the CPU).
- **Wind** (`map/windGl.ts`, `map/windGlyph.ts`): arrows, barbs or particles from one texture of the hour's wind.
  Arrows and barbs have a fixed size on screen; zoomed out, the ground ones thin out to stay at least 48 px apart
  (`windStride` in `windAloft.ts`).
  **Wind aloft** (`map/windAloftLayer.ts`, `windAloft.ts`) stands a profile of arrows on each column from 1000 to
  6000 m, with a band slider on the right edge to pick the heights (`ui/AltitudeBand.tsx`). The built tiles hold the
  next two days at 9 and 18 km, from ECMWF, ICON or GFS (MET Nordic and ICON-CH have no levels of their own).

## Point card, stations and routes

- **Point card** (tap the map): the terrain under the point (height, slope, aspect), a weather symbol and values for
  the hour, the day's sun (`ui/SunDay.tsx`), the avalanche forecast for that slope, and the routes, observations and stations
  nearby. With Routes on, it also starts a new route at the point (`route/NearbyRoutes.tsx` lists the user's own and the ready-made ones within 5 km). Its graphs (`ui/chart.ts`, d3) cover the slider's whole span, on its scale: the past day by day, the forecast hour by hour.
  Weather values are at the model's ground height, not the point's.
  A tap on a name or a sign of the maps we draw ourselves (`map/nameAt.ts`; also over imagery) opens the card for that
  summit, hut or place, with its name, what it is and its height where the tiles have it. While drawing a route the
  tapped spot itself counts.
- **Weather stations** (`stations.ts`): each station shows what the weather layer shows, in the same colours. The
  station card has its latest values, under them the forecast for its spot at the slider's time (`ui/WeatherHere.tsx`,
  the same as on the point card), and what it measured hour by hour, carried on by the forecast
  (`ui/StationTimeline.tsx`). The networks are in [packages/adapters](../../packages/adapters/README.md#weather-stations).
- **Routes** (`route/`): a menu of their own (`route/RoutesPanel.tsx`), opened from Routes among the map features, or from the rail
  when it is pinned there or a route is open: the user's routes as a list (their climb and time are worked out once and kept on the device, `route/summaries.ts`), each with the activity picked on its card (which sets the pace), draw one or import GPX. Which others show on the map is a section
  of the menu (`ui/RouteKinds.tsx`). All of them, ready-made ones too, open in one card
  (`route/RouteCard.tsx`). The pencil turns editing on, and the points change on the map (`map/routePoints.ts`): tap the
  map to add one at the end, drag one to move it, tap it to remove it, drag a small one to put a point in between. Undo
  takes back one change at a time. The card's table (`route/RoutePointsTable.tsx`) has each point, to take away or give a pause in minutes, which the times
  after it and the weather there count in. Time by the Munter method, starting at the slider's time. The
  profile shows, at the hour you get there: the freezing level, slope classes, where the slope matches that day's
  avalanche problem, temperature, wind and precipitation, and time in sun. GPX export with a timed track.
  Core: `packages/core/src/route.ts`.
- **A description and photos** on a route of your own (`docs/PLAN-route-photos.md`): `route/RouteAbout.tsx`, `route/RoutePhotos.tsx`. The description
  is part of the route. Photos are on this device (`route/photoStore.ts`, IndexedDB), and in the account where the server keeps them (`account/photoSync.ts`; off on whitelark.app): drawn anew and smaller, after `route/exif.ts` has read where,
  which way and when. Core's `routePhotos.ts` finds each one's place on the line. One without a place is put there with a tap on
  the map or the profile. Marks: `map/photoMarks.ts`. A deleted route takes its photos along.
- **Ready-made routes** (`docs/PLAN-routes.md`): routes from open databases, the Routes button among the map features, a
  switch per activity, on in the Touring view (ski tours, ski tracks) and in Trail running (hiking), and the months they are good in (`ui/MonthBar.tsx`), or any; signed in, also only those with one's own heart. Loaded and shown from zoom 11. `map/libraryRoutes.ts` is all of it on the map: one
  GeoJSON source, layers per activity that fade, and the loading, by map square through `/api/routes`
  (`data/routes.ts`). It stays out of React, so the time slider never touches it. Official routes and those users share go the same way
  through all of it (core's `isOfficial`, `routeWeight`). A tap opens the
  route card with nothing saved (where several meet, `route/RouteList.tsx` first); what the source says is
  `route/RouteFacts.tsx`. "Save to my routes", or the pencil, makes a copy that keeps its credit. Colours and names per activity:
  `ui/activities.ts`. Core: `packages/core/src/routeLibrary.ts`.

## Avalanche insight

One switch in the view (`avalanche`), on by default November to May. It turns on the forecast in the side panel, the
danger, observations and regions map features, the danger for the picked slope and along a route, and observations on
the cards. Every avalanche feature checks it (`AVALANCHE_FEATURES` in `ui/symbols.tsx`).

- **Forecasts** from each region's service: Varsom in Norway, SLF in Switzerland, the states' services in Austria
  (with South Tyrol and Trentino). Texts stay in the service's words. A forecast's day is the middle of its validity
  (`forecastDay`): SLF's and Austria's run from 17:00 the day before.
- **Observation card**: danger signs, avalanches, the observer's assessment, weather, snow profile and tests, and
  photos, which open big inside the app (`ui/PhotoViewer.tsx`: the whole screen on a phone, a box on a computer).
  Free text is never translated.
- **What is picked is ringed** on the map (an observation or a station). Opened from a "nearby" list, the map moves
  there too, at the same zoom (`map/moveTo.ts`).
- **Snow profile** (`ui/SnowProfileGraph.tsx`, `ui/GrainSymbol.tsx`): layers as wide as they are hard, in the IACS
  grain colours and symbols, weak layers hatched, tests at their depth. Plain-language reading from NVE's field
  handbook (`packages/core/src/snowInsight.ts`), always next to the original notation, and never an assessment of the
  slope. Plan: `docs/PLAN-avalanche-insight.md`.

## Maps, views and settings

- **Base maps** (one file per map in `packages/core/src/maps/`, its README for adding one): **Topo** and
  **Satellite**, the two in the menu, stack each country's own map over a map for everywhere (OpenTopoMap, Esri's imagery), so there is no
  choice to make (imagery: France, Switzerland and Austria have their own photos); each map by itself, with its grey, imagery or winter edition, is still in core, but not in the menu for now; grey is a colour of the topo map in Settings → Maps, which "Advanced" beside the two opens (`ui/MapSettings.tsx`, `docs/PLAN-map-controls.md`: colour, opacity per layer, and which map each country has; the map stays in sight while it is open). The stacks, the greys
  of maps without one (the colour map at saturation −1) and each map's boxes are made from the maps' files, in the
  order of `maps/index.ts` (the first on top where two meet). In a stack each national map is drawn only in its own
  country, grown or shrunk by its `growKm` (`map/tileMask.ts` clips the tiles across the border and never fetches those
  outside); `test/maps.test.ts` walks every border between two of them. Tiles a map above fills are never downloaded.
  How tiles are reached is the map's `tiles`: the provider's own server, our Worker (`/api/relay`, for IGMI, which
  sends no CORS header), a tile set we host (BEV's, `/api/tilesets`, `docs/PLAN-tilesets.md`; vector tiles, for Italy, Sweden and Austria, are drawn by
  `map/vector/`, a list of MapLibre layers per tile set), or a provider's PMTiles
  archive (swisstopo's, for packs); only `map/tileFetch.ts` and the Worker know how each is fetched. Each map's terms,
  licence and credit are in its file, and the settings list them.
- **Vector or Paper** (Settings → Maps, `paperMaps` in the view): which to prefer where a country has both. Vector is the default; Paper is
  core's `topo-paper` stack. An offline pack holds the kind picked when it was made.
- **Looks of the topo map** (Settings → Maps, `mapLook` in the view; `map/vector/looks.ts`): Standard (each country's own colours,
  `papers.ts`), Winter and Night. A view keeps the look's name. The night theme shows Night whatever the view says, and tints the whole map
  red (`--map-filter`). Picture maps stay as they are in Winter; in Night they are inverted, and imagery dimmed.
- **Drawn rock, a trial** (development server only; `rock` in the view, off by default, `docs/PLAN-rock.md`): rock in the Swiss manner,
  worked out from laser-scanned terrain, from zoom 13 (`map/vector/rock.ts`; the areas in core's `rock.ts`). Only over the
  topo maps we draw ourselves (`takesRock`), never over imagery, except
  on the dev server, to check it against the photo (`offersRock`). The switch is among the map features, only where there is
  some in view; not in pack mode. BEV's own rock on the map of Austria is hidden while it is on.
- **Other terrain to try**, on the dev server only: `?terrain=direct` (`docs/PLAN-lidar.md`).
- **Names and signs over imagery** (`names` in the view, off by default): the names, heights and signs of the maps we
  draw ourselves, white with a dark edge, over any satellite map. They come from the same vector tiles (`NAME_LAYERS` in
  core's `mapStack.ts`, `nameLayers` in `map/vector/look.ts`), so nothing more is built or hosted. The switch is among
  the map features, over satellite and only where such a map is in view (Norway, Sweden, Austria, Italy, France); not in pack mode.
- **Views** (`views.ts`; `docs/PLAN-one-menu.md`): base map, layers, opacities, wind style, model and avalanche insight, as tabs at
  the top of the menu (`ui/ViewBar.tsx`). Built-in ones double as activities (Touring, Trail running, Wind loading, Snow, New
  snow). What you change is an edit to the picked view (`useViews.ts`): a `*` on its tab until you save it, save it as a new
  one or undo it, also after picking another view or a restart. Autosave is per view: in the ▾ menu, or by holding Save on a
  touch screen. A built-in view can be saved over (kept among yours under its own id) and reset. A view moves the map only if you
  give it a place ("Go to this place"). What counts as a change is `viewChanges.ts`. A new view field needs a default in `complete()`.
  The theme is not part of a view.
- **Account** (Settings → Account; `src/account/`, `docs/PLAN-accounts.md`): sign in with an e-mail address and a code, when
  it last synced, a tag and avatar (`ProfileSettings.tsx`; `picture.ts` makes an uploaded picture small on the device; the avatar is drawn by `Avatar.tsx`, symbols and colours in core's
  `profile.ts`; others see them on routes you share), sign out (keeping the routes and views here or not), download
  everything the account holds, delete the account. What we keep is in `PRIVACY.md`, only linked here: no
  explaining text on the page. Nothing in the app needs it. Hidden where the server has no accounts. `client.ts` talks to the server, `store.ts` holds who is
  signed in, and `token.ts` keeps the iOS app's token in the Keychain (the web has a cookie). `data/saveFile.ts` saves a file: a download on
  the web, the share sheet in the iOS app, where a download does nothing. To try it: the
  `worker-accounts` and `app-accounts` entries in `.claude/launch.json`; the code is in the Worker's log. `VITE_OPERATOR`
  (`OPERATOR` in `infra/.env`) names who answers for the copy.
- **Sharing a route** (`src/route/ShareForm.tsx`, `shared.ts`; `docs/PLAN-sharing.md`): on the card of a route of your own, where the server has it
  on. The rules are in `SHARING.md`. **Closed areas** the route goes through are named above the Share button (`ClosedAreas.tsx`, `data/closed.ts`; what counts is core's
  `closed.ts`): Norway and Switzerland. **Shared routes** are ready-made ones with source `user`: "Shared by users" among the route switches (`sharedRoutes`
  in a view, on by default), drawn by `map/libraryRoutes.ts`, those with the most hearts first and fewer when zoomed out. The card says who shared it
  (`RouteCredits.tsx`); their tag opens all they share (`PersonCard.tsx`). **Badges** for the hearts one's routes get (`Badges.tsx`; the rules in core's `badges.ts`)
  are by the tag, and all of them on one's own page; new ones are told under Settings → Account (`standing.ts`, `account/OwnHearts.tsx`). Hidden where the server has no sharing. **Reporting** a route or a person
  (`ReportForm.tsx`) and hiding a person (`hiddenPeople.ts`, a synced setting) are on those cards. Accounts named as moderators have the list
  under Settings → Account (`src/account/Reported.tsx`).
- **Hearts** (`src/account/hearts.ts`, `HeartButton.tsx`): a heart on a ready-made route's card, with how many it has from
  everyone (never who), and "Hearted" in the routes menu. Needs an account: signed out, tapping it opens
  Settings → Account. Hearts are kept on the device and synced; opening a hearted route needs the network.
- **Sync** (`src/account/sync.ts`, `syncing.ts`): signed in, your routes, saved views, theme, colour scales, rail and search
  switch are the same on every device. Everything is read and written on the device first, through the item store
  (`src/store/`), which remembers what the server hasn't got. `sync.ts` is one round against the server; `syncing.ts` says
  when: at start, two seconds after a change, when the app is looked at again, and every five minutes. Never signed out,
  offline or in pack mode. A route changed in two places is kept twice ("… (copy)"), a view or setting takes the latest
  change, and an edit wins over a deletion. A new synced setting: its id in `SETTINGS` (`store/localItems.ts`) and a
  `trackedSetting`. To try two browsers on one computer: `http://localhost:5298` and `http://two.localhost:5298`.
- **Settings** (the gear at the top of the right rail, or `,`; `ui/Settings.tsx`): themes (light, dark, paper, ink, and night: red on black), the legend
  with editable colour scales, which buttons stay on the rail, the sun model and map detail, hotkeys, release notes
  (`releaseNotes.ts`: one file per release in `release-notes/`, read at build time; the newest is the version shown, and a
  release not yet seen puts a dot on the gear. Notes for the next release go in `release-notes/next/`, see its README).
- **Search** (`ui/SearchBar.tsx`, `data/search.ts`, `docs/PLAN-search.md`): the magnifier at the top of the right
  rail, `/` or Ctrl/⌘ K. Place names in Norway (Kartverket), Switzerland (swisstopo), Italy
  (IGMI, and South Tyrol's own in German, Italian and Ladin), France (IGN) and Tirol (Land Tirol; not the rest of
  Austria), asked live through the
  Worker's `/api/search/<region>/<text>`, one query per country, ranked in the app by `rankPlaces` in core (how well
  the name matches, the kind, the distance from the map's centre); and coordinates in decimal degrees or degrees and
  minutes (`parseCoordinate`). Picking one flies the map there (closer for a peak than for an area) and opens the
  point card, as a tap there would. The last eight picks show before typing (`whitelark.search.recent`). Offline and
  in pack mode only coordinates and recent picks; nothing is kept for offline. Off in Settings → Appearance (a device
  preference, `prefs.search`).
- **Hotkeys** (`ui/hotkeys.ts`, one list for the keys and the help): Space play · ←/→ an hour (Shift: a day) · N now ·
  1–6 a weather layer · W wind · S A D O R E map features · B base map · T 3D · L menu · P side panel ·
  F footer · / or Ctrl/⌘ K search · ? legend · , settings · Esc close.
- **Disclaimer** (`ui/Disclaimer.tsx`): accepted once per device and per version of its text, before the map loads.
- Stored in localStorage under `whitelark.*`.

**Errors and the log** (`log/`, `ui/Broken.tsx`, `docs/PLAN-logging.md`): what goes wrong is kept on the device, the last
300 lines for at most 7 days (`whitelark.log.lines`), and never sent. Settings → Advanced → Diagnostics copies, shows or
clears it, under a few lines on the version, browser and device. Nothing in it says who the person is or where they looked
(`packages/log`).

- **When drawing fails:** a card, the side panel or the settings say so in their place and the map goes on (`Guard`). If the
  whole app fails, a page offers to reload, also with the standard view, and to copy the diagnostics (`AppGuard`). If it
  can't start at all, the script in `index.html` says so.
- **What is logged:** uncaught errors, failed queries (`data/query.ts`), requests the app carries on without
  (`requestFailed`; offline only at `debug`), MapLibre's errors, and the two workers.
- **While developing:** `localStorage['whitelark.log'] = 'debug'` and a reload shows every line in the console, as the dev server
  does.
- **A stack from the built app** names joined files (`index-BUePHtaZ.js:1:234567`). Check out the commit in the diagnostics, then
  `pnpm --filter @whitelark/app where '<stack>'` prints our own files and lines (`--native` for the iOS app).

**Performance check** (`perf/`, `docs/PLAN-performance.md`): open with `?perf` or Settings → Advanced. Six fixed actions,
how long each blocked the app and how many frames it dropped, against a saved baseline.

## iOS (Capacitor)

```bash
pnpm dev                                # keep running: the app downloads data from it
pnpm --filter @whitelark/app ios        # build, sync to ios/, run in the simulator
```

The app shell is bundled into the iOS app, so it starts without network. Data comes from `VITE_DATA_BASE`
(`.env.native`, default `http://localhost:5199`). `pnpm --filter @whitelark/app exec cap open ios` opens Xcode.

**On a real iPhone** (free Apple ID, the install lasts 7 days):

1. Put the Mac's Wi-Fi address in `.env.native.local` (git ignores it): `VITE_DATA_BASE=http://<ip>:5199`
   (`ipconfig getifaddr en0`). Keep `pnpm dev` running, the phone and the
   Mac on the same Wi-Fi.
2. `pnpm --filter @whitelark/app build:native`, then `cap open ios`.
3. Connect the phone by cable, trust the Mac, turn on Developer Mode (Settings → Privacy & Security), restart it.
4. In Xcode: App target → Signing & Capabilities → Team: your Personal Team. If the bundle id is taken, change it.
5. Pick the phone and press Run. The first time, trust the developer on the phone (Settings → General → VPN & Device
   Management), and allow Whitelark on the local network.

Notes: MapLibre 6 only finds its worker on http(s) pages, so the app starts it from a `blob:` URL (`map/MapView.tsx`);
without that, terrain and pack mode silently do nothing on iOS. Location needs `NSLocationWhenInUseUsageDescription`
in `ios/App/App/Info.plist`: without it iOS refuses the position without asking. On a phone's browser, location
and the compass need https (whitelark.app, not the Mac's `http://<ip>:5199`). OPFS works in WKWebView, so packs need no native
plugin. `index.html` shows uncaught errors on screen, since a phone has no console.

## Known shortcuts

- The danger layer picks one forecast region per 8 × 8 pixel block, so slopes right at a region border can show the
  neighbour's forecast.
- Online terrain comes from more than one source, by area (`docs/PLAN-terrain.md`): Mapterhorn in Norway, Sweden,
  Italy, Switzerland, France and Austria (national models, mostly 0.5–5 m; 10 m in much of central and southern Italy, coarser
  on Svalbard and Jan Mayen), Mapzen's Terrarium tiles elsewhere (about 25–30 m). Offline areas made on the device keep the same terrain to zoom 12, so
  slopes are smoother there.
- Changing a pack's detail level means delete and download again. Pack mode shows nothing outside the pack.
- In the browser the app shell still needs the dev server; the iOS app bundles it.
