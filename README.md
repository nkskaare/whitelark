# Whitelark

Local POC: terrain, weather, avalanche forecast and observations on one map. Area: Jotunheimen – Hemsedal.
Home: [whitelark.app](https://whitelark.app). Called Snowy until December 2026 ([the rename](docs/PLAN-rename.md)); saved data moves over on first start
(`src/nameMigration.ts`). The icon is a shore lark in flight: `apps/app/icon.svg` (the favicon, `favicon.svg`, is the same with rounded corners); the logo with the name is `docs/logo/whitelark-logo.svg`.

## Why Whitelark

**The data is already free.** Maps, terrain, weather models, avalanche forecasts and field observations are published
openly by national mapping agencies, weather services and avalanche warning services. Whitelark stands on their
shoulders: it only puts their data together on one map. Yet the apps that do this today are mostly closed and paid.
Building an app like this now costs little: this one was built with Claude, from a phone, in about a week. So there
should be a free and open one, and the community deserves it.

**One app for the whole year.** Planning a day in the mountains often takes four or five apps: one for the map and
routes, others for the weather, the avalanche forecast or the wind. But weather shapes the plan, and in the north it
changes from one valley to the next: rain in one, sun in the other. So the map and the weather belong in one view. The
same app should work for ski touring in winter and hiking, paddling or paragliding in summer, and abroad as at home,
without new apps for each country. There was once an app that brought maps and routes from many countries together like
this. It was bought and shut down, and nothing has replaced it.

**Configurable, because sports differ.** Each sport, and each person, needs to see different things, and no more than
that. At its core every one of them uses the same two things: a map and weather data. So rather than many apps over the
same data, Whitelark is one app that you set up for what you do. Views save that setup, and double as activities.
Sports we don't do ourselves should fit too.

**Open source, and free to use.** Anyone can use the app, guides and other professionals included, host it
themselves, host it for others, or add what their sport needs (see [Licence](#licence)). Hosting costs money, so there
will also be a hosted version at [whitelark.app](https://whitelark.app), which we hope sponsors and donations can pay
for. If they don't cover it, some features of the hosted version may one day cost money, only to pay for the servers.
The code stays open source.

### Licence

The code is open source under the [GNU Affero General Public License 3.0](LICENSE) (AGPL-3.0). In short:

- **Anyone may use it**, for any purpose, also at work: guides, schools, clubs and companies.
- **Anyone may change it and share it**, also for money.
- **Changes stay open.** Whoever shares a changed version, or runs one for others over the internet, must make its
  source code available under the same licence. Nobody can turn it into a closed app.
- **No warranty.** The app comes as it is.

The licence covers our code only. The maps, terrain and data come from their providers under their own licences and
credits (Settings → **Data sources**).

## Countries and data sources

Supported today: **Norway**, **Sweden** and **Switzerland**. Elsewhere, the app shows a world map and global weather
models. Each country has its own list of preferred sources (`packages/core/src/sources.ts`, `REGIONS`; maps in
`basemaps.ts`). Where a country's own source is missing, the global one fills in.

| Data | Norway | Sweden | Switzerland | Elsewhere |
|---|---|---|---|---|
| Topo map | Kartverket (colour and grey) | OpenTopoMap | swisstopo (colour, grey, and a winter map with SAC ski and snowshoe routes) | OpenTopoMap |
| Satellite | Esri, Sentinel-2 (EOX) | same | same | same |
| Terrain (3D, slope) | Kartverket's DTM 10 m (offline packs); Mapzen terrain tiles online | Mapzen terrain tiles | swissALTI3D (offline packs); Mapzen terrain tiles online | Mapzen terrain tiles |
| Weather forecast | MET Nordic 1 km (MET Norway), then ECMWF, DWD ICON, NOAA GFS | MET Nordic 1 km, then ECMWF, ICON, GFS | ICON-CH 1 km (MeteoSwiss), then ICON, ECMWF, GFS | ECMWF, ICON, GFS |
| Weather history (daily) | MET Nordic | MET Nordic | – | – |
| Snow model | seNorge (NVE, MET Norway) | – | – | – |
| Avalanche forecast | Varsom (NVE) | – (no open feed yet) | SLF avalanche bulletin | – |
| Field observations | Regobs (NVE) | Regobs (few) | – (no open feed) | – |
| Weather stations | Frost (MET Norway), NVE HydAPI, Statens vegvesen road weather | SMHI | SwissMetNet (MeteoSwiss), IMIS (SLF) | – |
| Rain radar | RainViewer | RainViewer | RainViewer | RainViewer |

**Notes:**
- **Weather models:** served through our own Open-Meteo server (`infra/open-meteo`).
- **Keys:** Frost, NVE HydAPI and Statens vegvesen need a free key or user. They are fetched by our servers only, never
  by the app.
- **Licences:**
  - Mostly CC BY 4.0 or NLOD (Norway's open licence); NOAA's is public domain.
  - OpenStreetMap-based maps are CC BY-SA.
  - SLF and RainViewer ask for credit.
  - Kartverket's maps may not go through a shared cache without their permission (asked, not yet given).
  - Each source's licence and credit is in Settings → **Data sources**.

## Run it

Docs: [architecture](docs/ARCHITECTURE.md) · [roadmap and UI principles](docs/ROADMAP.md) ·
[avalanche insight plan](docs/PLAN-avalanche-insight.md) · [notes for coding agents](AGENTS.md) ·
[contributing](CONTRIBUTING.md) · [security](SECURITY.md).

```bash
pnpm install
pnpm ingest   # Varsom, regObs, 4 weather models, 14 days of history + seNorge snow → apps/app/public/data/<area>/ (~40 s)
pnpm dev      # http://localhost:5199
pnpm wind     # the local wind model service, http://localhost:5200 (optional)
pnpm test     # unit tests (core, adapters): node:test via tsx
pnpm typecheck
```

### Offline packs

```bash
cd pipeline/packs
uv run build_pack.py hemsedal "Hemsedal" 8.30 60.80 8.75 60.98   # ≈ 3 min first time, 22 MB
uv run build_pack.py davos "Davos" 9.70 46.70 9.95 46.88 --country ch   # ≈ 13 min first time, 27 MB
```

Sources per country: in Norway Kartverket's topo tiles and DTM 10 m (terrain to z13). In Switzerland swisstopo's
national map from their download service, which offers it as one PMTiles file in web Mercator (78 GB): the builder
reads only the area's tiles, by range requests, as swisstopo's terms ask for offline use (not their map tile service).
The terrain is swissALTI3D (2 m tiles of 1 km from swisstopo's STAC API, read at their 4 m overview) to z14, about
6 m. swisstopo's map has its own relief, so its packs say `hillshade: false` and the app draws none over it; the
manifest carries each file's credit (`attribution`).

This writes `apps/app/public/packs/` (topo + elevation as WebP PMTiles, plus a manifest). In the app, open
**Offline areas**, pick a detail level, then **Download → Use offline map**. For Hemsedal (25 × 20 km):

| Detail | Map down to | Terrain | Size |
|---|---|---|---|
| Overview | ~1:70 000 (z13) | ~20 m (z12) | 5 MB |
| Standard | ~1:35 000 (z14) | 10 m (z13) | 13 MB |
| Detailed | ~1:17 000 (z15) | 10 m (z13) | 22 MB |

There is one file per layer on the server. Tiles are stored zoom by zoom, so a lower detail level is just the first
part of the file: the app downloads it with an HTTP range request (the manifest's `zoomBytes`). Zipping the packs
gains nothing (0.1%): WebP is already compressed. In pack mode, the map, 3D terrain, slope and danger layers come from
local storage (OPFS) and make no network requests. Elevation comes from Kartverket's DTM 10 m (z12–14), with the global set at z8–11.

### Weather tiles and the core files

When the conditions service runs (`infra/README.md`), the map reads the weather for all of Norway from it, in tiles
(`apps/app/src/data/conditions.ts`):

- `manifest.json` names each model's latest run and where it was built ahead (a box per region), and each region's
  latest core file; read on start, every 5 minutes while the app is in front, and when it comes back to the front.
- The service works **per region** (the source registry, `packages/core/src/sources.ts`): each region's preferred
  models are built over its box, weather is fetched only over its land (the same border as everywhere: the country's
  Natural Earth outline and 10 km around it, `regionAt`; daily products only over the regions that use them), and it
  has its own core file (`core/<region>/<time>/core.json.gz`). Regions today: Norway, Sweden and Switzerland. The app loads every region's core file and uses the box of the region in view for tiles.
- The **core file** has Varsom's regions and forecasts and the week's observations for all of Norway. The avalanche
  forecast list shows the regions in view, the one at the map centre (or the picked point) first; the header names
  the region at the centre.
- **Weather tiles** of 16 × 16 cells load for what the map shows when it stops moving: only the shown layer's group
  (and wind for arrows, cloud for the sun), for the selected model, at the finest level where a screen needs at most
  36 tiles (the 1 km grid up to about 55 km across on a phone, 80 km on a laptop), down to the model's own grid: 1.1, 2.2 and 4.4 km (levels 0 to 2) for MET Nordic and ICON-CH, then
  9 km cells (level 3, `BASE_LEVEL`) for every model, 18 km (4) for a region, 36 km (5) for the country. The builder makes each model's
  finest level ahead over the regions that use it (all groups of a tile in one call) and fits the coarser ones from
  it; the manifest gives each model's `finest`; `/cells` reads it for the point card and routes. A tile is a gzipped JSON
  file (`encodeTile` in `packages/core/src/tiles.ts`): the model, run and times, then each variable's hours of 256
  values, rounded to the variable's step (0.1 °C, 1 m …), null where missing. They are decoded in a worker,
  stitched into one grid, and drawn bicubic between the nodes. A tile's address includes its model run, so the Cache
  API keeps it for good and it works offline; about 60 decoded tiles stay in memory. The lattice covers the globe
  from 90 °S, 180 °W (`LATTICE` in `packages/core/src/tiles.ts`). In the service's bucket a run's tiles of one group
  are one PMTiles archive (`packages/core/src/pmtiles.ts`, `services/conditions/src/shared/tileStorage.ts`); the app
  still asks for single tiles.
- **Daily tiles** (built once a day): MET Nordic's daily values and the seNorge snow model, 14 days back and 2 ahead,
  loaded like the weather tiles for the layer shown, so the history and snow depth work across Norway.
- **Compression** goes through one interface (`Compression` in `packages/core/src/compression.ts`), chosen in one
  place per side: `services/conditions/src/shared/compression.ts` (Node's gzip), `apps/app/src/data/compression.ts`
  and ingest (gzip on the browsers' Compression Streams). Files are sent with that Content-Encoding; readers look at
  the bytes, so a file the browser already unpacked is read as it is.
- What is drawn comes from tiles in memory: the whole country at the coarsest level is always there, the view gets a
  ring of one tile, and tiles not loaded yet are filled from coarser ones, so panning and zooming never blank the map.
- The **point card**, its graphs and a **route's timing** ask the service for every model and the daily values at the
  finest cells around the point or the route (`/cells?bbox=…`, ~40 KB for a point), so they work anywhere in Norway.
- The area's bundle below still answers in pack mode, and when offline without a saved copy (wind aloft included).
  Nothing comes from the service in pack mode.

### Conditions bundle

Small, refreshed often, kept offline in the browser: avalanche forecasts, observations, a 7-day forecast from up to four
models (hourly for 72 h, then 3-hourly; amounts are summed over each step), and daily values for the last 14 days plus
the next 2 (MET Nordic: new snow, rain, strongest wind and its direction, temperature; NVE seNorge snow model: snow
depth, new snow, wet snow).

It is written in parts: `data/<area>/index.json` lists them with their sizes, and each part is a gzipped JSON file
(core: forecasts, regions, observations ~12 KB; MET Nordic ~120 KB; ECMWF ~60 KB; daily ~26 + 8 KB). Under
"Conditions data kept offline" the user picks which parts to download and keep; the core and at least one weather
model always stay. The choice is stored as the skipped ids, so new parts default to on.

The time slider at the bottom covers the 14 days of history and the forecast: past (hatched) shows history and
the snow model, future shows the selected forecast model. Amount layers (new snow, rain) total over a window (Σ 24 h to
14 d) ending at the slider's time. Colour scales are absolute and live in `packages/core/src/scales.ts`. Tap the
time under the track (N on a keyboard) to go back to now; its tooltip says how far from now it is.

### Screen layout

The map fills the screen; two rails and the footer float over it, leaving the middle free. The rails, left and right,
are one component (`ui/Rail.tsx`, `docs/PLAN-rails.md`) with different buttons: each is a column of icons that always
stays, and the left one has a panel that opens beside it, full height down to just above the footer. A rail floats
over the map, open or closed: no frame or background of its own, each button on its own frame. The buttons never move.

- **Sidebar**, the left rail (`ui/SidePanel.tsx`, `docs/PLAN-sidebar.md`): the panel's tabs (weather and data, map
  layers, the wind model, the picked point, the route; a tab opens the panel on it, the open one folds it away), and
  the layer buttons you pinned there.
- **Right rail** (`App.tsx`, `map/MapButtons.tsx`): the settings gear, then the map's own buttons (below). No panel.
- **Motion:** menus and panels slide and fade in and out (0.18 s): the panel from its rail (on a phone a drawer that
  slides from its edge and back), folding sections open and close
  to their height, the "i" texts fade in, and a card rises into the phone's sheet. `ui/useFade.ts` keeps an element
  while it goes. Dialogs (settings, the disclaimer) stay instant. With the system's "reduce motion" on, nothing moves.
- **Choices that exclude each other** (one weather layer at a time, one of its options) are segmented controls
  (`ui/Segmented.tsx`): the buttons joined in one frame, a filled highlight that slides to the one picked. Tap one, or
  press and slide along the group and let go on the one you want; tap the picked weather layer again to turn it off.
  On the rail, the pinned weather layers next to each other form one such column; map features stay single buttons.
- **Footer**, edge to edge along the bottom (`ui/Footer.tsx`). Two sizes. **Small:** one thin line (~30 px): play,
  the time, the track, and the legend's colours on the right. **Big:** the time track across the whole width (the thumb
  pokes up over the map; while dragging it, move the finger up over the map and the arrow slows to half, a quarter
  or an eighth of the finger's movement, as on an iPhone, with the speed shown over it), the time and its controls under it, the graphs for the picked point or route across the
  whole width under that, and at the foot the graphs' key on the left and the map legend in the right-hand corner. One
  button at the right end (or F) switches; or drag the footer up or down. The switch slides: the footer's height, and
  the track widening out to the full width (or back), its marks spreading as it goes. Side panel sections fold to their
  heading (remembered).

Picking a point or a route shows it in the side panel and its graphs in the drawer. **Map layers** (stack icon, the
second tab on the left, or L) has base maps, map features, and folded away the opacity per layer and the base map's
brightness and colour. The right rail has, from the top: **settings**, **3D**, location, the map's sources ("i", a
small box beside it), and the compass last (tap: north up), so that on a phone, where it shows only while the map is
turned or tilted, it moves nothing. No zoom buttons: pinch, scroll, or + and −. App draws the map's buttons with what
the map hands up once it is made (`map/MapButtons.tsx`); MapLibre's location control works behind the location button.

**Performance check** (`perf/`, `docs/PLAN-performance.md`): open with `?perf` or Settings → Advanced. It runs six fixed
actions (hour steps, a time drag, a layer switch, a pan, a zoom, a tap to card) and shows how long each blocked the app
and how many frames it dropped; keep a run as the baseline to compare the next with, or copy the numbers.

**Buttons** come from one component (`ui/Button.tsx`): an icon or a short word, a label (tooltip and name for screen
readers), and an action; `on` fills it. `ButtonGroup` joins buttons across or stacked, overlapping their frames so a
group lines up with single buttons; `Segmented` (one choice of several) is a ButtonGroup with a sliding highlight.
Sizes come from CSS (`--btn`, `--btn-s`; the finger size on a phone). `Chip` (a word: a small action or choice) and `Tile` (a picture over
its name) are the text controls, from the same file.

**Shared parts** (`docs/PLAN-consolidate.md`), one place for what several screens use: `ui/Rail.tsx` (both rails and
their panels), `ui/Drawer.tsx` (a rail's panel: slide in from a side, swipe and gutter on a phone), `ui/CardHead.tsx` (the head of
the point, station, observation and route cards), `ui/NearbyList.tsx` (observations and stations nearby),
`ui/GraphDrawer.tsx` (a graph under the time track with its key) and `ui/TimeChart.tsx` (the frame and pieces of the
graphs on the time axis).

**Styles** (`docs/PLAN-css-split.md`): each component has its own CSS file next to it (`ui/Footer.css` with
`ui/Footer.tsx`), plain CSS with nesting; `styles.css` holds only the base: themes, variables, layout and the phone
sizes. The build turns the nesting into plain rules for iOS 16.

**On a phone** (below 720 px wide, `docs/PLAN-mobile.md`; the sizes are CSS variables in the phone block of
`styles.css`):

- Everything sits inside the safe area, clear of the status bar, the notch and the home bar; buttons are 40 px with
  20 px icons, with less room between things.
- The footer is a **bottom sheet**: drag its handle (or tap it) and it follows the finger, then snaps to the small
  or the big size. With nothing picked the big size has nothing to show, so it springs back small. The hour-step
  buttons and the fold arrow are hidden (the handle does their job), so the time track gets the full width.
- **Settings** fill the screen, with the tabs as one row of icons along the top: press and slide along it to pick one,
  like the weather layers.
- The **side panel is a drawer** from the left, from level with the rail's first button (below the status bar and the
  notch) to just above the footer (which it minimises, and gives back on close), and from the rail to the screen's
  right edge; the right rail steps aside meanwhile. Swipe it left, tap its tab again or tap the map to close it;
  swipes that start on a slider or field stay with it.
- **Each rail swipes away** towards its edge; a slim tab at that edge brings it back (`whitelark.rail.hidden`,
  `whitelark.rail.right.hidden`). Each button takes taps out to the screen's edge, and as far on its other side.
- The compass shows only while the map is turned or tilted.
- Frame lines are 1.5 px (`--bw`), on a computer too, so they hold up outdoors and look the same everywhere.
- In the small footer the time track takes the full width, with play and the time on a row under it; the time marker
  is fatter, and the sheet's handle has a taller grab area that ends before the track, so pulling the sheet never
  moves time.
- **Picks open in the bottom sheet** (`docs/PLAN-phone-sheet.md`): point, station, observation and route cards go into
  the footer (`card` in `ui/Footer.tsx`), not the side panel. Picking brings the sheet up; closing the card lets it
  down. The side panel keeps its own tools (layers, routes, views, forecast, the wind
  model) with its own tab, so opening it never empties the sheet.
  In the sheet the card has no ×.
- **Pages in the sheet** (`docs/PLAN-sheet-pages.md`, `ui/SheetPages.tsx`): under the time track one thin line with the
  page's name and a dot per page, and the pick's pages side by side; swipe sideways or tap a dot. A point: Here (ground, weather, sun), Graphs, Avalanche
  (insight on), Nearby (observations and stations). A station: Station, Graphs, Nearby. A route: Route, Profile,
  Avalanche (insight on), Nearby. Every page has the same height (about a third of the screen) and scrolls inside itself; a sideways drag on
  a graph moves the time, so there you swipe on the key or tap a dot. Page ids are shared, so the page stays the same
  from one pick to the next (`whitelark.sheetPage`). The pages are in the big sheet only. The map legend is one line at
  the big sheet's foot; in the small sheet it shares the row under the track with play and the time, so the small
  sheet is the track and that one row, with or without a pick (the pin on the map shows what is picked). With a point
  picked and avalanche insight on, the row also shows the point's danger level, as on the computer's small footer.
  Play has no frame there, so the row stays light. A tap on the legend opens Help with the details.
- **Calm taps on a phone:** a tap on the map first closes what is open over it, as a tap outside a menu does: the side
  panel, the map menu, or the sheet with a card (down to the small sheet). The next tap picks a point.
  Drawing a route and placing the wind model keep their taps; a tap on a route's line (a finger's width around it), a
  station or an observation opens it at once. On a computer a click picks as before.
- **Avalanche along a route** (`route/RouteAvalanche.tsx`, insight on): the forecast for each region the route
  passes through, on the day you get there, and the stretches where a slope of 30° or more meets a problem's aspects
  and heights at the hour you pass (the profile's ⚠ row, as a list: km, problems, steepest slope and its aspect,
  heights, arrival). A tap puts the profile's cursor there, on the map too. A page in the phone sheet, a folding
  section in the route card on a computer.
- **Weather symbol:** the point card's values are headed by one symbol for the hour (`packages/core/src/weatherSymbol.ts`, drawn
  by `ui/WeatherIcon.tsx`): sky from cloud cover in four steps, rain, sleet or snow from the hour's snowfall share of
  the precipitation (else the temperature), light / moderate / heavy by mm, fog when the point is in the lowest cloud
  layer, a moon at night, with its words beside it; the model and grid the values come from sit behind the "i" there.
  Forecast hours only.
- **Value cells** (`ui/ValueCell.tsx`, point and station cards): one line each, icon, colour swatch, value and unit,
  then small grey details after a dot, each from its own prop: `gust` ("· 7"), `direction` (wind arrow), `accum` ("· Σ 24 h"), `diff` (a height
  against the point's own, "+120 m" above, "−40 m" below: freezing level and cloud base), and free `details`.
- **Tactility:** buttons invert and shrink a little while pressed; the iOS app adds a light haptic tick on presses
  (`ui/haptics.ts`, `@capacitor/haptics`).

**Time track:** while dragging, the thumb and the time follow the finger on their own (`ui/TimeSlider.tsx`); the map,
the cards and the graphs follow in a React transition, which can skip steps while the finger keeps moving, so a slow
map never holds the thumb back.

### Layers: weather layers and map features

Layers come in two groups (registry: `apps/app/src/ui/symbols.tsx`):

- **Weather layers** move with the time slider. One at a time, plus wind direction on top. In the side panel, with the
  forecast model, as six buttons with options (`WEATHER_GROUPS`; each button remembers its last option):
  - **Wind:** speed · gusts · **3D aloft** (a toggle, over any layer; all of Norway when zoomed in to a region or closer).
  - **Temperature:** air · freezing level.
  - **Precipitation:** **per hour** (snow in blues, cm/h; rain in greens, mm/h; the larger in water shows) · **on
    terrain** · rain Σ · radar. Before the forecast starts, per hour falls back to radar.
  - **On terrain** splits all precipitation into rain or snow on the real terrain, per pixel of the elevation tiles:
    the snow line is the model's freezing level minus `SNOW_LINE_MARGIN_M` (300 m); rain below, snow above, and a
    sleet band `SLEET_BAND_M` (300 m, about ±1 °C) wide around it, where the share of snow rises along a smoothstep
    and the colours blend from rain to snow; no line is drawn (`terrain-phase` renderer, `phaseTile` in
    `map/terrainTiles.ts`; the legend's details have a rain–sleet–snow key). It is our
    estimate, behind the `PhaseEstimator` interface (`packages/core/src/phase.ts`) so it can be swapped; the
    estimator brings its own explanation, shown next to the layer and in the legend.
  - **Snow:** new snow Σ · snow depth · wet snow.
  - **Cloud:** cover · terrain in cloud. **Sun:** sun or shade on the terrain · UV index.
  - The options sit in one bar under the buttons; wind direction and the model are under a divider below.
  - Sums (new snow, rain) are picked on one strip, `7 d · 3 d · 24 h | • | 24 h · 3 d · 7 d`: left of the dot is before
    the slider's time (past), right of it after (coming), with a line saying it in words.
  - An option the chosen model can't show is greyed with the reason; a click switches to a model that can.
  - Rain or snow is the model's own split at its ground height (MET Nordic: at 0 °C, done by Open-Meteo). Our rain is
    Open-Meteo's `rain` plus `showers`. See `docs/PLAN-layers.md`.
- **Map features** are the terrain and the season's state: **slope**, **aspect**, avalanche danger, the **terrain
  filter**, observations, forecast regions. Any number at once. In the map-layers menu, with the base map.

**Terrain filter** (`docs/PLAN-terrain-filter.md`, E): your own rules of steepness, aspect and height, and the slopes
that match them, each rule in its own colour. A rule is a slope range, aspects tapped on a rose (none: any; only on
slopes of 5° and more) and a height band with either end open, plus a name, a colour (by default magenta, violet,
teal, black: colours no scale uses) and an eye to hide a rule without removing it; up to 4 rules (`TerrainRule`,
`matchingRule`, `ruleName`, `ruleColor` in `packages/core/src/terrain.ts`). Slope and height each have a number field
at both ends for exact values and a two-handled slider between them for quick ones (`RangeField`; an empty height
field or a handle at the slider's end means any height). Where rules overlap, the view's `filterMix` choice decides:
the higher rule's colour, or the colours of all matching rules mixed. The editor shows in the map-layers menu while the filter is on;
turned on with no rules it starts with 30–60°, any aspect. **From the forecast** (avalanche insight on) puts the
forecast's problems at the map centre in as rules named after the problems, one per height band, slopes 30–60°: the danger layer is that
filter ready-made, and a test checks the two match the same cells. After that the two are independent. Drawn by
`whitelark-filter://` from the same terrain tiles as slope and danger, so it works from offline packs; saved in views
(`terrainFilter`, `filterMix`); the legend shows the rules that are on as a bar of colour boxes, like the other
scales (names on hover and in the legend's details), and the point card says which rule the point matches. The "i" says the terrain model is coarser than
real slopes and that the colour is never an assessment of a slope.

**Cloud base** is drawn against the terrain, like the freezing level: terrain inside the lowest cloud layer is shaded
grey (whiteout), with lines where the terrain enters and leaves it; above the top is clear again (a sea of fog in the
valleys leaves the peaks out). The Open-Meteo adapter derives base and top from cloud cover on pressure levels (where it
crosses 50 %); levels are 500–1500 m apart, so these are estimates. Towards cells without cloud the layer thins out
instead of stopping at the cell edge (`sampleLayer` in core). The point card shows base–top and whether the point is
below, in or above the cloud.

**Radar** is RainViewer's composite: the last 2 hours in 10-minute frames, shown for the frame nearest the slider's
time (within 35 minutes). Online only, its own colours (their tiles can't be recoloured), tiles to zoom 7. Port
`RadarSource` in core, adapter `packages/adapters/src/global/rainviewer.ts`.

**Sun exposure** is sun or shade on the terrain at the slider's hour, computed on the device from the elevation tiles:
the sun's position (`sunPosition` in core), whether each slope faces it, and cast shadows (walking towards the sun
over ~75 m elevation). Dimmed by the model's cloud cover. Play the slider to watch the shadows move through the day.
Each pixel falls in one band of the `sun` scale (`SUN_BANDS`/`sunValue` in core, shared by the CPU and the GPU):
night (near black: the sun more than 6° below the horizon), facing away (blue), a ridge's cast shadow (violet), direct
sun (pale to amber). In civil twilight (the sun 0–6° below the horizon) every slope is in shade, in the facing-away
blues, lighter towards sunrise (`twilightValue` in core). Cloud is a second dimension:
it lowers the contrast (`sunContrast`), fading every band towards the same pale flat light, so the colours come
from a band × contrast table (`sunTable`).

It is the heaviest layer. Like every terrain overlay it is drawn by the graphics card (see "Terrain overlays on the
graphics card" below): per pixel, slope and aspect by Horn, how squarely the sun hits, and for cast shadows a ray marched
towards the sun over coarser elevation (zoom ≤ 11, about 75 m), its step growing with distance, stopping once it is
above the highest terrain around. Mercator keeps bearings, so the ray is a straight line in pixel coordinates. Each
tile carries its time in its URL, so a tile never mixes two times. The cloud contrast row is sampled every 16 pixels of
each row (as the CPU reference does), the colour comes from the band × contrast table.

**The sun in motion**: the time slider moves in 10-minute steps while sun exposure
is on; play waits for the map to draw each step before the next (a 1.5 s fallback), so the shadows sweep across the
valleys as fast as the device can draw them. Weather layers keep reading the hour.

Two models (settings → Advanced, kept per device in `whitelark.prefs`, `apps/app/src/prefs.ts`): **cast shadows** (the
above) and **light**: which way slopes face, whether the sun is up, and cloud cover, with no ray march (a north face
under a ridge can show as sunny; in December, when the sun stays low, that is a big difference). **Auto** picks light
on touch-first devices with 4 cores or fewer.

**Sun along the timeline**: with sun exposure on, the time track carries a thin strip of the sun at one place (the
picked point, else the map centre) every 10 minutes, in the same colours as the map (night, facing away, behind
terrain, in sun; faded under cloud). The **point card** has the slider's day as a strip like the legend's bars
(`ui/SunDay.tsx`): midnight to midnight with noon in the middle, the same colours dimmed under the forecast cloud,
a mark at the slider's time, sunrise and sunset (flat horizon) under it, the day's length (h:mm) and the cloud cover
beside it, and the hours of
direct sun on that slope in its tooltip. The **route card** has the time in direct sun as you
walk it (Munter timing, 24 places along the way). A place's horizon is worked out once: for 120 directions, the
highest angle terrain reaches within 15 km (`pointHorizon` in `map/terrainTiles.ts`); then each step is the sun's
position against it and the slope's own facing (`apps/app/src/sunHours.ts`, `route/routeSun.ts`). Cloud aside.

**UV index** (Sun → UV): the weather model's UV index at the slider's hour, in WHO's bands (low under 3, moderate
3–5, high 6–7, very high 8–10, extreme 11+; under 1 nothing is drawn). From NOAA GFS via Open-Meteo (about 25 km);
MET Nordic returns the same values, ECMWF and ICON have none (the option then offers a model that has). At the
model's ground and without snow, as the "i" says: correcting for height and snow's reflection is on the roadmap.
Variable `uvIndex`, tile group `uv` (made when asked, not ahead), scale `uv`. Plan: `docs/PLAN-uv.md`.

**Aspect** colours slopes of 10° and more by the way they face, in 8 sectors (cold north blue to warm south red).

### Terrain overlays on the graphics card

Slope, aspect, danger on matching slopes, the terrain filter, heights against the terrain (freezing level, cloud), rain
or snow on the terrain and sun or shade are map tiles drawn by WebGL2 in a worker (`map/terrainGl.ts`, driven from
`map/terrainTiles.ts` in `map/terrainWorker.ts`). Each elevation tile is downloaded once, on the main thread
(`onlineDem`: downloads at the same moment are shared, the last 300 tiles kept): the worker asks for it there, and the
map's 3D terrain and relief shading (two sources, `whitelark-dem://`) read the same bytes. The elevation tiles go up once into a texture array (96 tiles, least
recently used out); each tile is one fragment shader draw, read back in the worker and handed to MapLibre as an
ImageBitmap, draped on the terrain. (The canvas's own bitmap would skip the read-back, but uploading it stalled the
main thread on iOS.) The rules go in as numbers: the scales' stops, the filter's rules,
each forecast's problems (aspects as bits, height bands) with the forecast region of each 8 × 8 block worked out in JS,
the rain/snow estimator as a line of GLSL next to its JS in core (`PhaseEstimator.glsl`). The CPU versions in
`terrainTiles.ts` (`renderTile`) stay as the reference: `whitelarkTiles.compareTile(kind, url)` (dev console) draws a tile
both ways and counts the pixels that differ. WebGL2 is required; there is no CPU fallback.

### Wind on the map

Wind direction (on/off in the weather section or W, over any weather layer) is drawn three ways, chosen in settings and saved with a view: **arrows** (where it blows to, longer = stronger),
**barbs** (where it comes from; half feather 5 kt, feather 10 kt, flag 50 kt, a ring when calm) and **particles**
drifting with the wind. Arrows and barbs have a fixed size on screen (arrows 10–38 px by speed, at the map's centre),
on the ground and aloft alike; zoomed out, the ground ones thin to every 2nd, 4th… cell so they stay at least 48 px
apart (`windStride` in `windAloft.ts`). Particles are dark on maps, white on imagery; they move in map coordinates, so they follow the
terrain in 3D, at the same screen speed at every zoom, and keep flowing while the map moves. All three are drawn by
the graphics card from one texture of the hour's wind (`apps/app/src/map/windGl.ts`): arrows and barbs as a MapLibre
custom layer with an icon atlas from `windGlyph.ts`, particles on their own canvas, moved by the shader each frame.
Over 3D terrain both stand on ground heights from the elevation tiles. Turned on or off, the wind fades in and out (0.3 s).

**Wind aloft in 3D** (the "3D aloft" toggle under Wind, saved with a view; needs 3D and wind direction on): the
forecast wind at 1000–6000 m over all of Norway, drawn in the wind direction's style; the ground wind fades to 30 %
under it.
- **Data:** the weather tiles' `aloft` group (`TILE_GROUPS` in core): per pressure level (925–500 hPa) the wind's east
  and north parts and the level's height, per cell. Made by the service when asked (not ahead), about 140 KB a tile;
  the app fetches only the tiles in view, at levels 3–4, 9 and 18 km (`aloftInView` in `data/conditions.ts`). Zoomed out further,
  a line under the button says to zoom in; while a region's tiles load it says so. Offline and in pack mode, the area's bundle.
- **Arrows and barbs, as wind profiles:** per column a dashed line stands from the terrain to the highest symbol, and
  at each altitude (at most three: the band's lowest, middle and highest with wind) an arrow starts from the line and
  points downwind, longer = stronger (barbs: the staff runs upwind from the line). Thin lines in the map's ink (black,
  white on imagery, red at night) with a halo in the wind's colour; one flat shape each, turned about its axis to
  face the camera, lengths and widths in screen pixels, as the ground ones. One column stands over every 3 × 3 ground
  arrows, on the tail of one of them, with the wind aloft read there; kept only where the terrain under the whole symbol
  is at least 150 m lower. They reach about 1.4 screen widths from the map's centre, fading out over the last third,
  so a tilted view isn't filled to the horizon; they follow as the map pans. Turning 3D aloft on lifts each ground arrow up its column in 0.9 s, turning and growing from
  its ground length to its length at each height, its halo fading in (the ground arrows fade at the same time);
  the column stays on the ground arrow's tail, so the tails stay on the line. Over the first quarter
  of the way up they fade in (out on the way down), across the ground arrows fading the other way, and they're drawn
  over the terrain while moving so none dips into a slope. Turning it off sinks them back.
- **One look for the wind symbols** (`map/windGlyph.ts`): ground and 3D arrows and barbs are built from the same
  shapes: an open arrow head and a 1.6 px ink line, widths in screen pixels at any length; aloft with a 2.2 px halo
  in the wind's colour. The ground ones have no halo (it could disagree with the wind field under them: another
  grid, another hour). The ground icons are drawn per m/s (arrows) and per 5 kt (barbs), redrawn when the ink
  changes.
- **Particles:** move by the time between frames, start evenly over the screen, fade in, and fade out as their tail
  runs out when they near the ground or leave the view; tails face the camera, ~1.6 px wide at any distance.
- The terrain under the wind is loaded for the view (`useGround`, zoom 9 or coarser for a wide view).
- An altitude band slider (right edge, `ui/AltitudeBand.tsx`) limits the heights shown. No panel: a solid line between
  the two ends, a dashed line outside them, a dot at every other height, and the ends as circles with their height in
  km. It fades in and out (`ui/useFade.ts`) as 3D wind aloft is turned on and off. WebGL custom layer
  `apps/app/src/map/windAloftLayer.ts`, data `apps/app/src/windAloft.ts`, core `aloft.ts`.

### Local wind model (a small CFD)

The windmill on the rail opens it; tap the map (or use the map centre or the picked point) to place a box, 2–12 km a
side. It shows the wind ~25 m above the ground in the wind colours, with streamlines, and the inflow wind by height in
the panel. It re-solves as you move the time slider (by the hour) or change the box.

It runs in its own service, not on the phone: `pnpm wind` (`services/wind`, port 5200; the dev server proxies
`/api/wind` to it). For a box the service:

1. fetches the forecast wind **by height** at the box centre and hour (`windProfile` in the Open-Meteo adapter:
   10–180 m above the model's ground and the 1000–500 hPa levels at their geopotential heights) and keeps the levels
   100 m and more above the model's ground as the free-air wind;
2. fetches the terrain (Terrarium tiles at zoom 12, decoded with Node's zlib, cached in `services/wind/.cache`);
3. turns the box to face the mean wind of the lowest 1.5 km above the terrain and solves it (128 × 128 × ~60 cells of
   ~47 m for 6 km, ~2 s), and answers with the surface wind, streamlines and the profile it used. Answers are cached.

Wind set by hand (one direction at every height, a speed 10 m above ground) skips the forecast.

The solver is its own package, `packages/windmodel` (pure TypeScript, no dependencies). It is mass-consistent, like
WindNinja's: start from the inflow wind everywhere (the profile by altitude, slowed near the ground by a log profile),
then correct it by the gradient of a potential so that no cell gains or loses air, with the terrain as a staircase of
solid cells. Boundaries: the upwind face takes the given wind, the ground and the lid (1.5 km or more above the
highest terrain) let nothing through, the sides and back let air in or out freely (wind that turns with height crosses
the sides). That is a Poisson equation, solved by red-black SOR from coarse grids to fine. **Stable** air weighs
vertical motion down (×0.15), so the wind goes around and along valleys rather than over. No momentum, so no lee eddies
or separation: it shows speed-up over crests, channelling and convergence, not turbulence. `WIND_CELLS` sets the grid.

### Disclaimer

Before anything else runs, a card asks everyone to accept that Whitelark shows data and estimates, not advice, and that
they are responsible for their own decisions (`apps/app/src/ui/Disclaimer.tsx`, gated in `main.tsx`; the map does not
load until then). Continue is enabled only after ticking "I have read this and understand…". Accepted once per device
and per version of the text (`whitelark.disclaimer` in localStorage); raising `DISCLAIMER_VERSION` asks everyone again.
Settings → Disclaimer shows the text and when it was accepted. Plan: `docs/PLAN-disclaimer.md`.

After the disclaimer, a loading screen shows until the first data is in (`ui/LoadingScreen.tsx`): the icon fades in
with the name under it, and fades out over the map when the app is ready. With reduced motion, it doesn't animate.

### Settings

A dialog over the map (the gear at the top of the right rail, or `,`), so the panels stay about the map. Tabs
(`apps/app/src/ui/Settings.tsx`):

- **Appearance**: **theme** (light, dark, paper, and night: red on black with the map dimmed and tinted, to keep night
  vision; each with an accent for the time arrow), how **wind direction** is drawn, **wind aloft in 3D**, and
  **avalanche insight** (see below).
- **Legend and colours**: every weather layer and map feature explained (`ui/layerInfo.ts`), with its scale; unfold
  "Edit colours" to change it in place. A scale edit changes which colour means which amount for every map layer,
  legend and graph at once; values stay absolute. Stops: value, colour, opacity; blend or classes; reset per scale.
  Also the symbols: wind arrows, barbs and particles, observation kinds, and the marks on the time track.
- **Rail**: which layer buttons stay on the rail.
- **Advanced**: the sun exposure model (cast shadows, light, auto), and **map detail**: "sharp as the screen" (the
  default) draws the base maps (online and in packs) and the slope, danger, filter, aspect and sun layers at half
  their tile size on a screen with 1.5 or more device pixels to a point (`detailScale` in `prefs.ts`), so the map asks
  for the next zoom's tiles and a map pixel is a screen pixel: one level more detail at the same zoom, about 4 times
  the tiles, the base map's text at half size. "Standard" keeps 256 px tiles at their own zoom. The hillshade and the
  3D terrain stay at their own zoom.
- **Even detail when tilted** (`steadyCentre` in `map/MapView.tsx`): MapLibre picks each tile's level from its
  distance to the camera, so on a tilted map the middle of the screen could be half one level, half the next. Tiles
  between half and twice the centre's distance now all take the level MapLibre gives the centre; only the near
  foreground can be finer and the ground towards the horizon coarser. About as many tiles as before.
- **Hotkeys**.
- **Release notes** (`apps/app/src/releaseNotes.ts`): a dot on the gear until the newest has been read.

Stored in localStorage (`whitelark.scales`, `whitelark.rail`, `whitelark.notes.seen`). On a phone the dialog fills the screen.

### Base maps, layers and views

Map and terrain tiles with a `cache` name (`TileSource` in `packages/core/src/tileSources.ts`) come through our tile
cache (`infra/`, `docs/PLAN-tile-cache.md`): `map/tileFetch.ts` asks `/api/tiles/<name>/{z}/{x}/{y}`, and fetches
from the provider when the cache can't answer. Base map layers that go through it, or are skipped under a map that
fills them, use the `whitelark-tile://` protocol in `map/MapView.tsx`.

Base maps are a provider list in `packages/core/src/basemaps.ts` (`BasemapProvider`: tiles, coverage, attribution,
whether to draw our relief shading, packable). **Topo** and **Topo grey** (the defaults) are each country's own map
where it has one, stacked (`under`, bottom first): OpenTopoMap everywhere, calmed to half its colour (grey under the
grey map), swisstopo over Switzerland's box (its tiles reach into Bavaria and Tyrol, so its edge would run through
Innsbruck), Kartverket on top (its tiles are empty outside Norway). So the map is Kartverket in Norway, swisstopo in
Switzerland and OpenTopoMap elsewhere, with no choice to make. A map underneath is not downloaded where a map above fills the whole tile
(`fills` on the provider, a region whose land it covers, or its `bounds`): such tiles go through the `whitelark-under://`
protocol in `map/MapView.tsx`, which answers them with an empty tile (`boxInRegion` in `packages/core/src/sources.ts`,
with a 3 km margin for the outline). MapLibre loads up to 64 tiles at once (its default is 16). A single map can still be picked by name where it
covers: Kartverket, Kartverket grey, swisstopo, swisstopo grey, OpenTopoMap, Esri satellite (sharp; development use
only), Sentinel-2 cloudless (10 m, open). Views saved with Kartverket's old ids (`kartverket-topo`, `kartverket-grey`)
load as Topo and Topo grey (`RENAMED_BASEMAPS`). Our relief shading lies over swisstopo too, which has its own; turn it
down under Map layers. **swisstopo winter** is the winter edition of the national map with the ski routes (blue
dashes) and snowshoe routes (green) that swisstopo publishes with the Swiss Alpine Club drawn over it (`over`: transparent
layers on top), OpenTopoMap outside Switzerland; online only (offline it exists as 1:25 000 sheets in the Swiss grid
and the routes as a GeoPackage, not as web tiles). The picker has two rows: the kind (Topo, Grey, Winter,
Satellite: `BASEMAP_KINDS`), then that kind's maps by source (`label`): Auto (the stack), the national maps, then
the ones for everywhere. Both list only what covers the map view (not the data area), so Winter and swisstopo show
up in Switzerland and Kartverket in Norway; the map in use stays listed when the view moves off its country. Lantmäteriet (needs a key) is listed as an example and hidden. Settings → Data sources lists
every source and map with its licence and credit, from the catalogs.

The map-layers menu sets the base map, the map features and each layer's opacity. A **view** is base map + layers +
opacities + wind style + 3D wind + avalanche insight + weather field + window + model + theme, optionally with the
camera. Views double as activities: built-in Touring, Trail running (avalanche insight off), Wind loading, Snow, New
snow (`apps/app/src/views.ts`); each bakes in its whole configuration. Your own views are
saved with "+", updated or deleted when selected, and exported/imported as JSON. The current look is restored on start.
All in localStorage (`whitelark.views`, `whitelark.current`).

### Map controls and legend

Top right: map layers, **3D** (terrain on/off; off also flattens the view), location, sources, compass. The legend
(footer, right) stays lean: one line per layer on screen (colours, unit) and the scale ruler with the map scale (1:N at
the centre of the view); minimised, only the weather layer's colours and the ruler. Click it (or press ?) for the
details: full scales with their values, notes (source, totals, sun altitude, radar time), symbols, base map, zoom,
tilt, bearing, with links to the full legend and the hotkeys in settings.

Every colour bar is one component, `ui/ScaleBar.tsx`: slots for an icon, a label at each end, the bar, the unit and an
"i" helper. The bar is made of parts: boxes (one colour, with or without a label, text in black or white by the colour)
and gradients (start, middle, end), any of them wider than the rest. In a `.scalebars` box the slots line up as
columns (CSS subgrid), so every bar in the legend starts and ends at the same place. `ScaleKey` (in `ui/Legend.tsx`)
turns a colour scale into one; the sun, radar and aspect keys are built on it too. Labels that change (the time, a
sun strip's day length and cloud cover) sit in fixed-width slots, so nothing beside them shifts.

### Hotkeys (desktop)

Space play/pause · ←/→ an hour (Shift: a day) · N now · 1…6 a weather button, [ ] previous/next · W wind direction ·
S A D O R slope, aspect, danger, observations, regions (D O R with avalanche insight on) · E terrain filter · B next base map · T 3D · + − zoom · L map layers ·
P side panel · F footer small / big (big: with the graphs) · ? legend details · , settings · Esc close, then let go of the picked point. One list in
`apps/app/src/ui/hotkeys.ts` drives both the keys and the help. Keys never fire while typing in a field or with
Ctrl/Cmd/Alt held; MapLibre's own keyboard handling is off (the arrows move time).

### Freezing level on the terrain

The freezing level is drawn against the terrain, not as colours: the freezing-level height is compared with the
elevation under every pixel (from the same elevation tiles as slope and danger, so it works from offline packs too). Terrain above
it (below 0 °C) is shaded, and a black line with a white halo marks where the terrain crosses it. Core only knows a
height per grid cell. How it is drawn is the map adapter's choice (`apps/app/src/map/fieldRenderers.ts`: `colour` for
most fields, `terrain-threshold` for heights); the pixel work is the `field` shader in `terrainGl.ts` (CPU reference `fieldTile` in `terrainTiles.ts`), served as `whitelark-field://` (`analysisProtocol.ts`).
The `colour` fields are drawn by the graphics card (`map/weatherGl.ts`, WebGL2) into a canvas MapLibre drapes on the
terrain, bicubic and through the same absolute scales. WebGL2 is required (MapLibre needs it anyway); `fieldPixels` in
`MapView.tsx` draws the same on the CPU only to check against (`whitelarkWeather.compare()` in the dev console).
Open-Meteo gives the freezing level for ICON, GFS and ICON-CH. For MET Nordic and ECMWF it is worked out from a column
(`packages/core/src/atmosphere.ts`): the place's own 2 m temperature at its ground height, then the pressure levels
(1000–500 hPa) above that ground at their heights; the freezing level is the highest height where it goes from above
0 °C to 0 °C or colder. When the ground is frozen too, the level comes from the column's levels under the ground (so a
plateau gets the same level as the valley under the same air), and 0 m when there is none. Cloud base and top: where
cloud cover on the levels crosses 50 %. MET Nordic has no levels of its own: Open-Meteo fills them from ECMWF's 0.25°
grid, so the adapter fetches each ECMWF grid point's column once and spreads it to the 1 km points (bilinear), each
point then using its own ground height and 2 m temperature. Open-Meteo puts that 2 m temperature at the exact point's
height (a 90 m terrain model), from the model's cell height at about 0.65 °C per 100 m.

### Point card

Tap the map: the side panel shows the terrain under the point (elevation, slope at ~10 m, aspect, from the same elevation tiles
as the overlays, so it works from offline packs), the avalanche forecast for that exact slope (which problems match its
aspect and elevation, and whether it is steep enough to matter), and the conditions at the slider's time (same time
logic as the map: forecast ahead, daily history behind). Under the time slider, the graph covers the slider's whole span
on its own time axis, so the thumb, "now" and the days line up: the past day by day, the forecast hour by hour. Each
row holds one quantity on both sides, marked by its symbol at the left edge (named on hover): temperature (day range;
hourly with the other models in grey), wind direction right above wind speed (day maximum; hourly with gusts), snow and
rain (the day's snow total in cm), snow depth (the snow model's days, which reach a little past now), and the freezing
level against the point's elevation (forecast only). A row without data on one side says so. Same value axes on both
sides; precipitation as a rate per hour, so equal areas hold equal amounts. Tap or drag on it to
move the time. Charts are SVG drawn by React, with d3 for the maths (`d3-scale`, `d3-shape`, `d3-time` in
`apps/app/src/ui/chart.ts`). Each graph draws its data once per input; a time step only moves its cursor line,
which reads the slider's time itself (`ui/TimeCursor.tsx`), so it keeps up with a drag on every frame.
Weather values are at the model's ground height, not the point's: no elevation correction yet.

### Avalanche insight

One switch (settings → Appearance), kept in the view, so an activity carries it: on by default from November to May.
It turns on everything avalanche: the forecast section in the side panel (the regional overview), the danger,
observations and regions map features, the danger for the picked slope, and observations on the cards. Off, those
are hidden and their hotkeys do nothing; the view keeps its own toggles for when it comes back.

Forecasts come from each region's service, shown side by side: Varsom in Norway, SLF in Switzerland
(`switzerland/slf.ts`: the CAAML v6 bulletin, one per micro-region, updated at 17:00 and 08:00; the highest of a
region's danger ratings; problems with aspects and heights; region shapes from EAWS, CC0). Texts stay in the
service's words (SLF's English). No open feed for Sweden yet.

- **Observations nearby**: the point card (under the weather) lists up to 5 observations within 10 km in the last 7
  days, the route card those within 5 km of the route (with how far along it). Ranked by distance and age together
  (`nearbyObservations` in core). Each row: kind dots, elevation (and how much higher or lower than the point), how
  far, how long ago.
- **Observation card** (side panel tab, opened from a row; Back returns to the card you came from): danger signs,
  avalanches and activity, the observer's assessment and problems (aspect rose, the handbook's warning signs), weather
  and surface, snow profile and tests, photos. Free text stays in the observer's language (Norwegian); adapters may map
  fixed keywords, the app never translates.
- **Snow profile graph** (`ui/SnowProfileGraph.tsx`): depth down, one bar per layer as wide as it is hard (fist to
  ice), in the IACS grain colours with the IACS grain symbols (`ui/GrainSymbol.tsx`; every symbol is named on hover and
  in a legend), persistent weak layers (facets, depth hoar, surface hoar) hatched, the temperature line, and each test
  at its depth in its stability colour. Tap a layer to read it in words.
- **Plain language** (`packages/core/src/snowInsight.ts`), read with NVE's field handbook (2025): each test in words
  and its stability class (ECT and Rutschblock, the handbook's dry-snow table), the weakest layer with the handbook's
  five warning signs ("lemons"), and notes (temperature gradient over 10 °C/m, wet snow, surface hoar still on the
  surface, a weak layer against a crust). The original notation is always shown next to it, with a note that this
  reads what was recorded and is not an assessment of the slope. Dry snow only; wet snow and glide come later.

Data model: `packages/core/src/snowpack.ts` (layers, hardness, grain, wetness, tests) and `ObservationDetail` in
`domain.ts`, source-neutral. `snowNotation.ts` parses the international notation (IACS 2009 grain classes, hand
hardness, wetness, fracture character, ECT/CT/PST/RB/LBT/ST tests), so another country's adapter only maps its fields.
The Regobs adapter (`packages/adapters/src/norway/regobs.ts`) maps every part of a registration; tested against saved real
registrations (`packages/adapters/test/fixtures/regobs.json`). Regobs units: depths and snow depth in metres, grain size
in units of 10 mm (×100 → mm), aspects as an 8-bit string from N clockwise.

### Weather stations

What was measured, next to the models. A map feature (map-layers menu, on by default, also with avalanche insight off).

- **Source:** MET Norway's Frost API, which also carries the stations of NVE, Statens vegvesen, Bane NOR and others in
  Norway. Adapter: `packages/adapters/src/norway/frost.ts` (element names, quality codes, special values such as "light and
  variable" or "no snow"); values MET flags as very uncertain or wrong (quality 5–7) are left out. Domain types and
  helpers: `packages/core/src/stations.ts`.
- **More networks:** NVE's HydAPI (`packages/adapters/src/norway/hydapi.ts`; the stations that measure snow: snow depth, the
  water in the snowpack, with temperature and precipitation where they have them; parameter ids found by name) and
  Statens vegvesen's road weather (`vegvesen.ts`, DATEX II 3.1 XML read by `xml.ts`; only the latest 10 minutes, so
  their history starts when the service does; no heights in the feed, so the card shows the terrain's). Frost comes
  first; a station of a later network within 300 m of one already listed is the same one twice and is left out
  (`mergeStations` in core). Ids: `SN…` (Frost), `NVE:…`, `SVV:…`, `SMHI:…`.
- **Sweden:** SMHI's open observations (`smhi.ts`, no key, CC BY 4.0): about 180 stations with temperature, wind,
  gusts, precipitation and humidity every hour, and about 400 with snow depth once a day (06 UTC). Only the latest
  hour of all stations comes in one call, so the history starts when the service does (no past days are filled in);
  snow depth is one call per station, once a day.
- **Switzerland:** MeteoSwiss's SwissMetNet (`switzerland/meteoswiss.ts`, open data, CC BY 4.0): 155 stations, one
  CSV per station with its last day, hourly (temperature, wind, gusts, precipitation, humidity; snow depth at about
  75). Ids `MCH:<abbr>`. SLF's IMIS stations (`switzerland/imis.ts`, open, CC BY 4.0, `measurement-api.slf.ch`): about
  200 stations high in the Alps (1 250–3 350 m). Snow stations on a flat study plot (snow depth, temperature, wind,
  humidity) and wind stations on ridges, named so on the map ("Bärentälli (SLF snow station)"); 94 with precipitation
  every 10 minutes. One call gives the last day of all stations, half-hourly: an hour is the two half-hours ending on
  it (means, the higher gust, snow depth on the hour, precipitation when all six 10-minute values are in). Ids
  `IMIS:<code>`. A new network's id prefix goes in `PREFIX` in the service's `products/stations.ts`, or its stations
  are asked of Frost.
- **Service:** the conditions builder fetches the last hours of every station every 20 minutes (the last day after a
  start) and fills in one missing past day per round, up to 14 days, as one gzipped file per UTC day in the store; the
  list of stations once a day. The keys stay on the server (`FROST_CLIENT_ID`, `NVE_API_KEY`, `VEGVESEN_USER` and
  `VEGVESEN_PASSWORD`); a network without its key is off, and one that fails is skipped for the round. API: `/stations`, `/stations/latest`, `/stations/at/<hour>`, `/stations/<id>?hours=` (`services/conditions/src/products/stations.ts`).
- **On the map** (`apps/app/src/stations.ts`): each station shows what the weather layer shows, in the same colours:
  wind (with an arrow where it blows), gusts, temperature (also under the freezing level), precipitation in the last
  hour (all precipitation layers), snow depth (the snow layers). Other layers: a plain dot. In the past the value in
  the slider's hour; from now on the latest value, hollow when over 3 hours old or when the slider is in the future;
  grey where the station doesn't measure it.
- **Station card** (side panel tab): name; the place's fixed facts as on the point card, from the same components
  (`ui/TerrainRow.tsx`: the station's own height, slope and aspect under it; `ui/SunDay.tsx`: its sun through the day);
  the latest values in the point card's layout (`ui/ValueCell.tsx`: icon, a swatch in the layer's colour, value, unit;
  the gust beside the wind). In the footer, below the weather: when it last measured, with a dot for the station's
  health (green within 2 hours, yellow later, red when nothing came in the last 6 hours; a value's own age shows
  only where it is older), how well it is placed for wind (WMO exposure, in plain words), and who runs it. Under the timeline (`ui/StationTimeline.tsx`): what it measured, hour by
  hour, up to now (solid), carried on by the forecast at its spot (dashed; snow and rain in their colours, as mm of
  water). Where both cover the same hours, both are drawn. The pin button opens the point card at the station.
- **Stations nearby** on the point card (15 km) and the route card (10 km of the route), with the latest
  temperature and wind.

### Routes

"Routes" in the side panel: **+** starts a route (tap the map to add points; drag to move; double-click or right-click
to remove), or import a GPX file (recorded tracks are simplified to a few hundred points). The route card shows
distance, climb, descent and time by the **Munter method** (effort units per hour: 1 km, or 100 m up / 200 m down;
default 4 up, 10 down, editable per route). The start time is the time slider's time: drag the slider to replan the day.
The line on the map is coloured by the slope under it.

The profile, under the time slider at full width, shows on one distance axis: arrival hours, elevation with the freezing level *at the time you get there*
(blue = below 0 °C), slope classes, where the slope matches that day's avalanche problem for its region (in the danger
colour), and temperature, wind (with direction) and precipitation at arrival. Touch it for the numbers; a dot follows on
the map. Legs list distance, climb, descent, time and arrival. GPX export has the route points plus a timed track with
elevations. Core: `packages/core/src/route.ts` (densify, Munter, stats, simplify, GPX) and `sampleAt` (place + time).
Routes are stored in localStorage (`whitelark.routes`).

### iOS (Capacitor)

```bash
pnpm dev                              # keep running: the app downloads data and packs from it
pnpm --filter @whitelark/app ios          # build the web app, sync to ios/, run in the simulator
```

The app shell is bundled into the iOS app, so it starts without network. Data and packs come from
`VITE_DATA_BASE` (`apps/app/.env.native`, default `http://localhost:5199`, which the simulator reaches directly; use
the Mac's LAN IP for a real phone). `pnpm --filter @whitelark/app exec cap open ios` opens the project in Xcode. The
simulator can also use the tile cache over HTTP/2 (`infra/README.md`, "The tile cache").

**On a real iPhone** (free Apple ID, the install lasts 7 days):
1. Put the Mac's Wi-Fi address in `apps/app/.env.native.local` (git ignores it): `VITE_DATA_BASE=http://<ip>:5199`
   and `VITE_WIND_URL=http://<ip>:5199/api/wind` (`ipconfig getifaddr en0`). Keep `pnpm dev` running; the phone
   and the Mac on the same Wi-Fi. Allow node incoming connections if macOS asks.
2. `pnpm --filter @whitelark/app build:native`, then `cap open ios`.
3. Connect the phone by cable, trust the Mac, turn on Developer Mode (Settings → Privacy & Security), and restart it.
4. In Xcode: App target → Signing & Capabilities → Team: your Personal Team (add your Apple ID under Xcode →
   Settings → Accounts). If the bundle id is taken, change it (e.g. `app.whitelark.<you>`).
5. Pick the phone as the run destination and press Run. The first time, trust the developer on the phone
   (Settings → General → VPN & Device Management). Allow Whitelark to find devices on the local network when asked.

Checked on the iOS 27.2 simulator: map, 3D terrain, weather, danger overlay; pack download and pack mode (OPFS works in
WKWebView, so no native file plugin is needed); cold start with the dev server stopped (bundle from the saved copy,
map from the pack). Notes:
- MapLibre 6 only finds its web worker on http(s) pages. The app embeds the worker source and starts it from a
  `blob:` URL (`src/map/MapView.tsx`); without that, terrain, GeoJSON layers and pack mode silently do nothing on iOS.
- `index.html` has a small error reporter that shows uncaught errors on screen, since a phone has no console.

## Layout

| Path | What |
|---|---|
| `packages/core` | Domain types, **ports** (`AvalancheForecastSource`, `ObservationSource`, `WeatherModelSource`, `DailyConditionsSource`), pure terrain/danger/grid/sun/route logic, snow profiles (`snowpack`, `snowNotation`, `snowInsight`), `nearby`. Tests in `test/` |
| `packages/adapters` | One adapter per upstream API, in a folder per provider's country: `global/` (`openmeteo`: MET Nordic, ECMWF, ICON, GFS, daily history; `rainviewer`), `norway/` (`varsom`, `regobs`, `senorge`, `frost`, `hydapi`, `vegvesen`; shared NVE codes in `nve`), `sweden/` (`smhi`); helpers in `common/` (`http`, `xml`, `grid`); `registry.ts` makes them. Tests in `test/<folder>/`, fixtures in `test/fixtures/` |
| `services/ingest` | Wires adapters together and writes an `AreaBundle` |
| `packages/windmodel` | The local wind model's solver (mass-consistent, SOR), pure TypeScript |
| `services/wind` | HTTP service that runs the wind model for a box: terrain, forecast wind by height, solve |
| `services/conditions` | Weather tiles at three levels of detail, daily products, stations and each region's core file, fetched once and cached for every device (`docs/PLAN-norway.md`, `docs/PLAN-regions.md`). `src/`: entry points (`main`, `api`, `builder`); `products/` what it makes (`tiles` with the land `mask`, `daily`, `core`, `stations`, `cells`); `shared/` what they share (`config`, `context`, `store`, the call `budget`) |
| `infra` | Docker Compose for the conditions stack: our own Open-Meteo, a bucket, the builder and the API (`infra/README.md`) |
| `pipeline/packs` | Python (uv): builds offline area packs |
| `apps/app` | React UI. All MapLibre code is in `src/map/`. Local storage ports: `src/data/bundleStore.ts`, `src/data/packStore.ts` |

## Adding a data source

The **source registry** (`packages/core/src/sources.ts`, plan in `docs/PLAN-regions.md`) says what each source is
(the catalog: which port it fills, where it has data, its detail, licence, and whether it needs a key) and which
sources each region prefers, per port, in order (the profiles). `pick(port, place)` gives the best available source
at a place; `sourcesFor(port)` every source the regions use, which is what the services build. Regions: Norway,
Sweden and Switzerland (ICON-CH, SLF, SwissMetNet); elsewhere the finest model that covers the place (MET Nordic in
the rest of the Nordic countries, ICON-CH around the Alps),
then the global ones (ECMWF, ICON, GFS). Which region a place is in comes from country outlines
(`packages/core/src/outlines.ts`: Natural Earth, 1:10 m, public domain, simplified to about 1.5 km; Norway, Sweden
and Switzerland): inside one, or within 10 km of one, since the coast at that scale misses towns and skerries.

1. Implement the port in `packages/adapters/src/<country>/<name>.ts` (the provider's country; `global/` for sources
   that cover the world), returning core types.
2. Add it to the catalog and to the profiles of the regions that should use it (`sources.ts`).
3. Add one line to `packages/adapters/src/registry.ts` that makes the adapter (with its key from the server's
   environment, if it needs one). The conditions service and the ingest create their sources from there.

The app needs no change: a new weather model shows up in the model picker and the comparison table. The picker's
**Auto** (the default for new views) uses the region's preferred model at the map's centre; picking a model by hand
always works, and saved views keep the model they were saved with. Base maps keep their own list with coverage
(`packages/core/src/basemaps.ts`).

## Known POC shortcuts

- Danger overlay picks one forecast region per map tile (by tile centre), so tiles crossing region borders show seams.
- Online mode uses ~30 m global elevation (AWS Terrarium); pack mode uses Kartverket 10 m. Slope and danger are computed on
  the CPU per tile. Horn's kernel is clamped at tile edges, so faint seams can appear.
- Changing a pack's detail level means delete and download again.
- Daily values are sampled on the ~9 km weather grid, not seNorge's own 1 km grid (its API serves one point per
  request). Snow depth varies a lot more than that with elevation. seNorge days run 06:00 to 06:00; Open-Meteo days
  are calendar days. seNorge's wind-drift index is listed by the API but returns no data.
- The browser stores the parts unzipped in its cache (~5x the listed sizes), because the dev server marks them as
  gzip-encoded. The sizes shown are download sizes.
- MET Nordic (`metno_seamless`) is MEPS for ~2.5 days, then ECMWF underneath. Open-Meteo sometimes answers 503
  (overloaded); that model is then missing until the next ingest.
- Pack mode shows nothing outside the pack's bounds.
- Weather grid ≈ 9 × 8 km, bilinear interpolation, no elevation correction.
- Offline: the browser keeps the last data bundle (Cache API) and packs (OPFS). In the browser the app shell still
  needs the dev server; the iOS app bundles it.
