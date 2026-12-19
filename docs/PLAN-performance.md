# Plan: performance (GPU drawing, compact data)

Before the pre-release: make the map feel instant on a phone. Scrubbing time should be smooth, a tap should open a card
at once, and panning should never stutter. The direction is the pragmatic middle: keep MapLibre and React, and move the
drawing that changes with time or with the user's rules onto the graphics card. The data comes in a compact binary
form that goes to the graphics card almost as it is. No own map engine, no native rewrite.

## What we measured (2026-12-12)

Dev build in the browser pane on the development Mac (Apple silicon), wind layer on, no point picked. The frame times
were not usable (the pane throttles frames in the background); the long tasks (the main thread blocked > 50 ms) are.
A mid-range phone is likely 3–5 times slower; that is a guess until step 1 measures it.

| Action                                                  | Main thread blocked                                                         |
| ------------------------------------------------------- | --------------------------------------------------------------------------- |
| One hour step on the time track (wind)                  | about 120 ms each step, 10 steps → 10 long tasks                            |
| … of which redrawing the weather colours (`fieldImage`) | about 45 ms (bicubic per pixel ~25 ms, PNG encode and decode, image upload) |
| … of which React rendering the app                      | about 24 ms (also with no weather layer at all)                             |
| Switching the weather layer                             | 2 long tasks, 270 ms                                                        |
| Panning 20 steps, zooming in (new terrain tiles)        | 2–4 long tasks of 110–150 ms                                                |

## Where the time goes today

- **Weather colours** (`map/MapView.tsx`, `fieldImage`): every time step, the CPU samples the grid bicubically for every
  pixel of a picture (up to 1024 × 1024), colours it, encodes a PNG (`toDataURL`), and MapLibre decodes it again into an
  `image` source. Nothing is reused between steps; between two hours there is a jump, not a blend.
- **Terrain overlays** (`map/analysisProtocol.ts`: slope, aspect, avalanche danger, terrain filter, freezing level and
  cloud against the terrain, rain/snow on terrain, sun): per 256 px tile, on the main thread, the CPU works out slope
  and aspect from elevation, tests each pixel, and encodes a PNG, which MapLibre decodes. Every rule or forecast
  change (`?v=N`) throws all tiles away and computes them again. Sun and shade already have a WebGPU path (`gpuSun.ts`,
  a compute shader with the elevation tiles in a texture array), read back to the CPU and then encoded as PNG.
- **Wind particles** (`map/wind.ts`): a 2D canvas over the map, the CPU moving each particle; paused while the map moves.
  **Arrows and barbs**: a GeoJSON source rebuilt for every time step.
- **React**: the time is React state at the top of the app, so every step renders the whole app (panels, footer, card,
  charts) even when only the map and the time row change.
- **Data**: weather tiles from the conditions service are already compact (16-bit, every hour of every variable in
  one file, `core/tiles.ts` `encodeTile`/`decodeTile`), decoded in a worker (`data/tileWorker.ts`). The local bundle
  (`public/data/<area>/weather.<model>.json.gz`, `core.json.gz`, the daily files) is gzipped JSON: parsed on the main
  thread into numbers.
- **Cards**: values, graph series, route profiles and nearby lists are worked out on the main thread when a card opens
  and again on every time step.

## Proposal

1. **Measure first, on phones.** A small debug panel (`?perf`) that records long tasks and frame times for fixed
   actions (10 hour steps, a slider drag, a layer switch, a pan, a zoom, a tap on the map) and shows the numbers. Run it
   in the iOS simulator and on a real phone (the user's), before and after each step below. Targets in Decisions (A).
2. **Time outside React's render.** The current time (and the slider while dragged) lives in a small store
   (`useSyncExternalStore`). The map, the time row and the graph's cursor read it directly. Cards and graph contents
   follow at a lower rate while dragging (about 10 per second) and exactly on release. A step then costs the map's
   work only, not a render of the whole app.
3. **Weather colours on the graphics card.** The grid goes up once as a texture of numbers (16-bit, as decoded), all
   hours in a texture array; the colour scale goes up as a small strip texture (`scales.ts`, absolute as now). A
   WebGL2 shader samples bicubically, colours through the strip, and blends between the two hours either side of the
   slider. Then a time step is one number changed: smooth scrubbing, no picture to make, no PNG. The rain/snow
   pair (`second`) is the same shader with two grids.
4. **Terrain overlays on the graphics card.** The elevation tiles go up once into a texture array (as `gpuSun.ts` does
   already) and one WebGL2 shader per overlay works out slope and aspect per pixel and draws it: slope classes,
   aspect, danger (the forecast's problems as a small table), terrain filter (the rules as numbers), freezing level and
   cloud against the terrain, rain or snow on terrain, and sun and shade (ray-marched shadows, as the WebGPU code does).
   A rule, forecast or time change is new numbers to the shader: no tiles thrown away, nothing computed again on the
   CPU. Done in two steps:
   - **4a (quick win):** the tile work moves to a worker (`OffscreenCanvas`) and returns a bitmap instead of a PNG.
     The main thread stops stuttering even before the shaders exist.
   - **4b:** the shaders, rendered in that worker into the tiles MapLibre asks for (so they drape on the 3D terrain;
     see Decision C).
5. **Wind on the graphics card.** Particles as a WebGL2 layer: positions in a texture, moved by a shader each frame
   through the wind texture (from step 3). Tens of thousands, still cheap, and they keep flowing while the map moves.
   Arrows and barbs drawn as instanced symbols from the same wind texture, so a time step rebuilds nothing.
6. **One compact binary format for all weather data.** _Dropped 2026-12-12, see Status._ The local bundle moves from gzipped JSON to the tile format the
   conditions service already uses (16-bit, scale and offset per variable, every hour in one block; 8-bit where the
   scale is coarse enough, such as cloud cover). Decoded in a worker and handed over without copying
   (transferable buffers), straight into the textures of steps 3–5. The offline cache (Cache API) keeps the same files.
   Only the layer on screen and the hours around the slider are fetched first; the rest follows.
7. _Dropped 2026-12-12, see Status._ **Cards off the main thread.** Values at a point, graph series, route profiles and the nearby lists are worked out in
   a worker from the same decoded grids; the card shows at once with what it has and fills in.
8. **React tidy-up last.** Only where step 1 still shows React: memoise the graphs and panels, or turn on the React
   Compiler.

## Decisions (confirmed 2026-12-12)

- **A. Targets**, measured on a mid-range phone (the user's, plus the iOS simulator as a stand-in): time track at 60
  frames per second while dragged (no long task); a tap opens a card within 100 ms; a layer switch within 200 ms; pans
  and zooms without long tasks; cold start to a drawn map under 2 s with data cached.
- **B. WebGL2 for drawing** (confirmed 2026-12-12), everywhere, in MapLibre's own context or a worker's. It works on every device we target,
  including older iPhones. WebGPU stays only where it is (sun compute) until 4b replaces it with the WebGL2 shader;
  then one path, no fallback to keep in step. Simulation (the local wind model) stays on the server, always; the app
  only draws its result, with WebGL2 like the rest.
- **C. Layers stay draped on the 3D terrain.** MapLibre's custom layers draw in 3D space but are not draped on the
  terrain; raster and canvas sources are. So weather colours and terrain overlays come to MapLibre as draped sources
  that the graphics card fills (a canvas source for the weather picture, GPU-rendered raster tiles for the terrain
  overlays). Custom layers only for what floats above the ground anyway: particles, arrows, wind aloft (as now).
  Step 3 starts with a short spike to prove a canvas source updates fast enough; if it doesn't, the weather colours
  become GPU-rendered tiles like the overlays.
- **D. One binary format, a breaking change.** Ingest writes the binary bundle, the app reads only that; JSON bundles and
  old offline caches are dropped (fine before the pre-release: the app fetches anew). The offline packs (map tiles,
  elevation) don't change.
- **E. The time lives in a store, not in React state** (step 2). Views and the URL still save it as now.
- **F. Order:** 1 measure → 2 time store → 4a terrain tiles in a worker → 3 weather on the GPU → 5 wind → 4b terrain
  shaders → 6 binary bundle → 7 cards in a worker → 8. The early steps are small and pay off at once; each step is
  checked against step 1's numbers before the next.

## Not doing

- An own map engine (Rust/WebAssembly, WebGPU): MapLibre already draws on the graphics card.
- A native iOS app: two apps to keep in step; the web view is fast enough once the work is on the GPU.
- WebGPU only: not on every device yet; WebGL2 covers everything this plan needs.

## Risks

- **Draping (C):** if neither a canvas source nor GPU tiles in a worker are fast enough, the weather picture falls back
  to tiles at a fixed rate; the spike in step 3 decides early.
- **Mobile GPUs:** 16-bit float textures and texture-array limits differ on older phones; the shaders read 16-bit
  integers with scale and offset (always supported) rather than float textures.
- **Same pictures as now:** the shaders must give the same colours and classes as the CPU code (core's pure
  functions). Each overlay gets a check that compares a GPU tile with the CPU result on real tiles before the CPU
  path is removed.

## Status

- 2026-12-12: measured (above); plan written. B confirmed, with the wind model staying on the server; A and C–F
  confirmed. Starting step 1.
- 2026-12-12: step 1 built. `perf/run.ts` runs six fixed actions (10 hour steps, a 2 s drag on the time track, a layer
  switch, a pan, a zoom, a tap to card) and measures each: main thread blocked (a 10 ms timer's lateness over 50 ms, so
  it works in Safari), dropped frames (gaps over 34 ms, valid only while visible), and Chrome's long tasks. The panel
  (`perf/PerfPanel.tsx`, loaded only when opened) opens with `?perf` or from Settings → Advanced, keeps a baseline on
  the device and copies the numbers. The live map is reachable through `map/handle.ts`. The time track's drag follows
  its own flag (synthetic pointers have no capture).
  Baseline, Mac (dev build, browser pane, 760 × 911): blocked ms (worst) — hour steps 1392 (163), drag 944 (78), layer
  switch 372 (189), pan 955 (109), zoom 383 (175), tap to card 35 ms. Two runs with no change differ by up to a
  third (pan 692 and 955), so compare several runs before calling a step a win.
  iOS simulator (iPhone 18 Pro, 402 × 874, native build; run before the back steps waited a frame, so hour steps are
  low): hour steps 1761 (191), drag 3958 (182), layer switch 636
  (201), pan 1372 (144), zoom 208 (126), tap to card 75 ms. Dropped frames: steps 21 of 47, drag 51 of 155, pan 25 of
  102. Every target in A except the tap is missed; the time drag is the worst (4 s blocked in 2 s). The simulator runs
  on the Mac's processor, so a real phone may differ either way: step 1 still needs a run on the user's phone.
- 2026-12-12: step 1 fix: the drag run targeted the side panel's totals strip when the panel was open (two `.track`
  elements); it now takes `.timebar .track`. Mac drag numbers from runs with the panel open are not valid; the
  simulator's are (no side panel on a phone).
- 2026-12-12: step 2 built. The time lives in `src/time.ts`: `setTime`/`getTime`, `useTime` (exact: the time track),
  `useTimePaced` (the map: the latest time, but after each draw it waits as long as that draw took, so the map keeps at
  most half the main thread), `useTimeLagged` (the rest of the app: at most every 100 ms while the time moves, as a
  transition, and always the last value). `MapAtTime` in App asks `mapLayersAt(t)` for the weather layer and wind;
  `byTime` keeps the last few `fieldAt`/`windAt` results so the map and the app share them. The time track keeps the
  thumb in its own state and sends the store at most once a frame; hotkeys step from the store, so fast presses add up.
  First try followed the store on every frame: the drag got far worse (7.5 s blocked on the Mac), because the map
  redrew the weather picture (~60 ms) each frame where React used to drop most of them. Hence the pacing.
  Results, blocked ms: simulator hour steps 1761 → 1416, drag 3958 → 2634 (−33 %), layer 636 → 571, pan 1372 → 1508,
  zoom 208 → 272 (noise), tap 75 → 70 ms. Mac (2 runs): hour steps 1392 → about 1060, drag about 1100, layer and pan
  unchanged. What's left in a step is the map's own work (the weather picture on the CPU: step 3) and the app's render
  at up to 10 a second. Not done: the graph's cursor still follows the lagged time (10 a second), which looks fine.
- 2026-12-12: steps 1 and 2 committed (b371819).
- 2026-12-12: step 4a built. The tile code moved from `analysisProtocol.ts` to `map/terrainTiles.ts` (no DOM, no
  MapLibre), which runs in `map/terrainWorker.ts`. `analysisProtocol.ts` keeps only the MapLibre protocols: before each
  tile it sends the worker what changed (scales, elevation source, the filter, danger, field and sun contexts, by
  version; the phase estimator by its id), and returns the worker's ImageBitmap to MapLibre as it is (MapLibre 6 takes
  one from a protocol), so no PNG is encoded or decoded. Offline packs: the worker asks the main thread for elevation
  bytes (it holds the pack). Point queries (terrain at a point, the horizon, wind model terrain) stay on the main
  thread with their own cache. Where there is no worker with OffscreenCanvas, the same code runs on the main thread.
  Same pictures: `whitelarkTiles.compareTile(kind, url)` (dev console) draws a tile in both and compares every pixel;
  slope, aspect, danger, field (with and without an upper layer), rain or snow on terrain, filter (first match and
  mix) and sun (light, cast shadows on the CPU, and on the GPU inside the worker) all came out identical (difference 0).
  Simulator, blocked ms against step 1's baseline: layer switch 636 → 303, time drag 3958 → 2019, hour steps 1761 →
  1292, zoom 208 → 184, pan 1372 → 1391 (unchanged: its stalls are not the overlays; to find in step 3 or later), tap
  75 → 35 ms. The Mac wasn't measured: the browser pane was hidden (no frames, slowed timers). The check no longer
  hangs there (a frame falls back to 100 ms).
  Not checked: WebGPU inside a worker on iOS (the sun's GPU path); where it is missing, the worker falls back to the
  CPU for cast shadows, which is slower but right.
- 2026-12-12: step 4a committed (25c8dc6).
- 2026-12-12: step 3 built. The spike passed: a canvas source (`animate: false`, uploaded once per change with
  `play()`/`pause()`) is draped on the 3D terrain like the image was, and updates within the frame. `map/weatherGl.ts`
  draws the picture with WebGL2 into that canvas: the hour's grid goes up as a 32-bit float texture (read with
  texelFetch, which every WebGL2 device has; 16-bit floats can't be filtered or read exactly everywhere), the scale
  as uniform arrays (the same stops and rounding as `scaleColor`, so no strip texture), bicubic as
  `sampleFieldCubic` with the same bilinear fallback by missing nodes, and the rain/snow pair in the same shader.
  No CPU fallback (confirmed 2026-12-12): MapLibre 6 itself needs WebGL2, so without it there is no map at all.
  `fieldPixels` (the old CPU code) stays only as the reference for the check. No PNG.
  Same picture: `whitelarkWeather.compare()` (dev console) draws both and compares: at most 1 of 255 per channel
  (rounding), none off by more, at 504×632 for wind and temperature. Mac: about 16 ms on the GPU including reading the
  pixels back, against 83 ms on the CPU.
  Simulator, 2 runs, blocked ms against step 4a: hour steps 1292 → 860–1110, time drag 2019 → about 1650, layer switch
  303 → about 260, zoom 184 → about 130, pan 1391 → 650–975, tap 35–86 ms (noise).
  Not done, by choice: all hours in one texture array, and blending between hours. The time moves by whole hours, so
  one upload per step is enough and the picture never shows a made-up in-between hour. Worth doing if the time ever
  moves smoothly. What's left of a time step is the app's own render and the wind arrows.
- 2026-12-12: step 3 committed (2f4d201). Correction to its numbers: those two simulator runs had particles on (a
  mis-tap in settings), while the baselines before had arrows, so they don't isolate step 3. Steps 3 and 5 are measured
  together below.
- 2026-12-12: step 5 built. `map/windGl.ts` draws the ground wind from one texture of the hour's wind (direction and
  speed per cell, 32-bit floats); a time step uploads it and nothing else.
  Arrows and barbs: a MapLibre custom layer in the old symbol layer's place, one instanced quad per grid cell, the icon
  picked and turned in the shader from an atlas of the same icons as before (`windAtlas` in `windGlyph.ts`), lying flat
  on the map like the symbols did. Replaces a GeoJSON source of about 6,300 points (1.1 MB) rebuilt and laid out at
  every hour step.
  Particles: still their own canvas over the map (so their animation doesn't redraw the whole map each frame), now
  WebGL2. Positions in a buffer the shader moves each frame (transform feedback, core WebGL2), bilinear in u, v as
  before; each draws as a streak of its last 10 frames instead of a fading trail, so they keep flowing while the map
  moves. The camera comes from the custom layer each time the map draws. Replaces 2,500 CPU particles each projected
  through `map.project` every frame (about 4 ms a frame on the Mac in 3D, several times that on a phone).
  3D: ground heights under the view from `elevationSampler` (as wind aloft), 256×256 over the view's box, reloaded
  when the view leaves it. On a flat map, height 0. No depth test: the symbols draw over the terrain, as before.
  Precision: positions relative to the wind box with the matrix composed in float64, so nothing jitters at high zoom.
  Simulator, blocked ms against step 4a (arrows, 2 runs): hour steps 1292 → 185, time drag 2019 → 105–122, layer
  switch 303 → about 250, pan 1391 → 490–680, zoom 184 → about 60, tap 35–52 ms. With particles (1 run): hour steps
  160, drag 51, pan 505 (against about 1000, 1650 and 650–975 with CPU particles in step 3's runs).
  Checked by eye in the simulator: arrows, barbs (rings, half and full feathers) and particles in 3D, the same
  directions and lengths as the symbols before. Not checked: the night theme's red and imagery's white ink on the GPU
  path; the Mac (the browser pane was hidden); the opacity under wind aloft in 3D.
- 2026-12-12: step 5 committed (571c3e9).
- 2026-12-12: step 4b built. `map/terrainGl.ts`: one WebGL2 context on an OffscreenCanvas in the tile worker, the
  elevation tiles in a texture array (96, least recently used out), one fragment shader per overlay: slope, aspect,
  filter, danger, field (height or layer against the terrain, with line and halo), rain or snow on terrain (the
  estimator's GLSL, new `PhaseEstimator.glsl` in core) and sun (twilight, light, cast shadows marched per pixel at full
  resolution). The numbers come from `renderTileGl` in `terrainTiles.ts`: scale stops, rules, each forecast's problems
  with the forecast of each 8 × 8 block, the cloud contrast row per 16 pixels, the sun table. The CPU `renderTile` stays
  as the reference for `whitelarkTiles.compareTile`, which now counts differing pixels. WebGPU is gone (`gpuSun.ts`,
  `gpu.ts`, the "cast shadows on the GPU" setting, the `g=` tile flag); the sun moves in 10-minute steps on every device.
  Checked against the CPU in the browser, tiles at zoom 9–13 over Jotunheimen: slope, danger, field (real and a made-up
  field with lines) and filter (first match) identical; filter mix within 1 of 255; aspect 1 pixel; sun light 4–6 pixels
  (band rounding); sun at night and twilight identical; cast shadows 550–1,025 pixels of 65,536 (the CPU marches every
  second pixel); layer 4 pixels in one tile; rain or snow 0–20 pixels, all on the 0.05 mm threshold or the hard snow line.
  The tiles leave the worker read back as ordinary bitmaps: handing over the GL canvas's own bitmap stalled the main
  thread on upload (drag about 540 ms) and showed colours too bright.
  Simulator, blocked ms, danger on, wind arrows (2 runs, the first after launch): hour steps 402 / 256, drag 154 / 145,
  layer switch 258 / 208, pan 753 / 585, zoom 137 / 168, tap 56 / 36. About the same as after step 5 (185, 105–122,
  250, 490–680, 60, 35–52): the overlays were already off the main thread since 4a, so 4b mainly shortens the worker's
  time per tile and makes cast shadows cheap; the worker's time per tile was not measured.
  Not checked: the sun layer and the filter on the map by eye (only by pixel compare in the browser); offline packs;
  a real phone.
- 2026-12-12: step 4b committed (1e2c4c0).
- 2026-12-12: step 6 tried and dropped. A 16-bit grid file for the bundle (the tile file's layout) was only 3 % smaller
  than the gzipped JSON; with each hour stored as its change from the one before, 21 % (950 → 752 KB for the area).
  JSON parse of the largest part took 10–16 ms on the Mac. Not worth a format nobody can read: gzipped JSON stays, so
  the data can be opened and analysed with ordinary tools. The big gains came from workers and WebGL2 (steps 2–5).
- 2026-12-12: the weather tiles moved from 16-bit files to gzipped JSON too (same reason). On four real MET Nordic tiles
  JSON is 2–15 % larger and takes 0.6–1.4 ms to unpack and parse in the worker. Hourly differences were tried: 24–40 %
  smaller for temperature and wind, larger for precipitation and cloud, and the data no longer readable: not done. A
  24-hour snapshot with differences: no gain. Brotli would be 10–20 % smaller than gzip, so compression is now one
  interface (`packages/core/src/compression.ts`) with gzip behind it, chosen in one place in the service, the app and
  ingest. Tiles are `.json`; the manifest records each model's and product's tile `format`, and the builder builds runs
  in an older format again. The app's tile cache is `whitelark-conditions-v2` (the 16-bit tiles dropped).
- 2026-12-12: JSON tiles committed (eb731d3).
- 2026-12-12: step 7 dropped after measuring. Per hour step with a point picked and its graphs open (Mac, React
  Profiler): the card 4.8 ms, of which 0.24 ms working out values; the graphs 8.0 ms, of which 0.28 ms sampling series.
  The rest is React drawing, which a worker can't take over.
- 2026-12-12: step 8 built. The point and station graphs draw their data once per input (`useMemo`) and move only the
  cursor line with the time; the point drawer keeps its inputs stable. The card built its value cells as a component
  defined inside itself, so React made them anew on every render: now a plain function. The terrain row (`memo`), the
  filter line, the forecast for this slope and the nearby observations are drawn again only when their own inputs
  change. The chart helpers use d3 (`d3-scale`, `d3-shape`, `d3-time`; about 20 KB gzipped). Mac, per hour step:
  graphs 8.0 → 0.34 ms, card 4.8 → 3.6 ms (the values and the sun bar, which do change with the time). The route
  profile is not memoized: its arrival times follow the start time.
- 2026-12-12: after the user noticed three things. (1) The graph's cursor trailed a drag (it followed the lagged
  time, 10 a second): `ui/TimeCursor.tsx` reads the exact time, and the graphs no longer take the time at all; 0 px
  behind on every frame in the browser. (2) Stations in the past blanked (grey, no label) at each new hour until its
  values came: the last hour's values now stay until then. (3) Finer weather tiles sooner: `SCREEN_TILES` 16 → 36, the
  1 km grid up to about 55 km across on a phone and 80 km on a laptop (40 and 57 before); the memory budget stays at
  100 decoded tiles. The route profile's cursor still follows the lagged time.
- 2026-12-13: the user felt the map needed a lot of zooming in for detail. Measured: going back and forth fetches
  nothing new (the map's tile memory, then the browser's disk cache: 1–4 ms, Kartverket kept 4 days, OpenTopoMap 7).
  The cause was the tile size: 256 px tiles on a 2× or 3× screen show one level less detail than the screen can. New
  device setting, map detail (`prefs.ts`): "sharp as the screen" (default) halves the tile size of the base maps and
  the analysis layers on screens of 1.5× or more (one zoom finer, about 4 times the tiles: 63 Kartverket tiles for a
  760 × 911 view), "standard" as before. The base map's text is then half size. Not yet tried on an iPhone.
- 2026-12-13: tilted, the middle of the screen mixed two levels (measured at 60–70°: 25 sample points in the middle
  40 % of the screen fell on tiles of two zoom levels). `steadyCentre` gives every tile between 0.5 and 2 times the
  centre's distance the level MapLibre picks for the centre (base maps, hillshade and the analysis layers; not the 3D
  mesh). After: one level at 50–70°; at 75° the top of that box, near the horizon, is coarser. Tiles per view about as
  MapLibre's own (77–124 against 94–103); holding the flat level instead cost 25–70 % more.
