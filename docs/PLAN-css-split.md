# Plan: split the stylesheet by component

From the user (2026-12-13): the amount of CSS is growing; should we switch to SCSS? Answer: no. Plain CSS already has
what we would use SCSS for (variables we use as `var(--…)`, and nesting), and the real trouble is that it all sits in
one file. So: split it, one file per component next to the component, with nesting.

Nothing changes on screen. Each step is checked by comparing every element's computed style before and after.

## What exists

- `apps/app/src/styles.css`, 874 lines, about 45 sections, each with a comment naming its component (buttons, side
  panel, footer, time bar, legend, scale bars, cards, value cells, sun bar, charts, settings, sections, observations,
  stations, segmented, info tip, disclaimer, wind model panel, altitude band, terrain filter, map controls, perf panel…).
- The phone rules (`@media (max-width: 720px)`) are in nine separate blocks, most of them in a long "Phone" part near
  the end, far from the rules they change. One `(min-width: 721px)` block (the big footer), one `(hover: none)`
  (tactility), one `prefers-reduced-motion`.
- 272 uses of CSS variables (`var(--…)`): themes, frame width, button and tap sizes, safe areas. They stay as they are.
- Vite 8 already minifies CSS with Lightning CSS for its default targets (Chrome 111, Safari and iOS 16.4). Tested:
  nested rules and `@media` inside a rule come out as plain CSS for Safari 16. In development, Chrome reads nesting
  as it is.

## Proposal

1. **One CSS file per component**, next to it and imported by it: `ui/Footer.css` with `ui/Footer.tsx`,
   `map/MapView.css`, `route/RouteCard.css` and so on (about 25 files). Class names stay the same; Vite bundles the
   files into one stylesheet, as today.
2. **`styles.css` keeps what is the app's, not a component's:** the themes and their variables, the base (`html`,
   `body`, frame lines, `.panel`), the page layout (`.ui` grid), reduced motion, and the phone's safe areas and
   sizes. It loads before the components (`main.tsx`), so a component's rule wins over the base at the same weight.
   Tactility on touch screens, which overrides the components on purpose, is `touch.css`, loaded last.
3. **Nesting inside each file**, one level deep, for what belongs to the rule: its parts (`.footer { .track { … } }`),
   its states (`&.max`, `&.shown`), and its phone rule (`@media (max-width: 720px) { … }`) inside it. So a component's
   phone look sits next to its computer look.
4. **Checked by computed styles:** a scratch script records every element's computed style in a set of fixed states
   (computer and 375 px; start, side panel open, layers menu open, a point picked with the big footer, a route, a
   station, settings open, the phone sheet's pages), before the split. After each step the same run must give the
   same styles. Same idea as the graph comparison in `docs/PLAN-consolidate.md`.

## Decisions (to confirm)

- **A. Plain CSS files or CSS Modules?** Modules scope each class name to its component (`styles.footer`), which
  stops one file's rule from touching another's elements, but every `className` in the app would change. Proposal:
  plain files with the class names as they are; maybe Modules later, component by component.
- **B. How much nesting?** Proposal: one level (parts, states, the phone rule); deeper only where it reads better.
  No `&`-built class names (`&-body`): a class name should be searchable in full.
- **C. Build target.** The iOS app allows iOS 16.0; Vite's default target is iOS 16.4 (for the JavaScript too).
  Proposal: set `build.target` to the app's own minimum (`ios16`, `safari16`, and the default desktop browsers), so
  nothing is built for a newer phone than the app allows.
- **D. The phone breakpoint.** CSS can't use a variable in `@media`, so 720 px is written out in each file (about 25
  places, against 9 now). A named `@custom-media --phone` would need Vite's experimental Lightning CSS mode in
  development too. Proposal: write `720px` out, and keep the note in AGENTS.md that it is the one breakpoint.
- **E. Steps and commits.** Proposal: in groups, one commit each: (1) the check script and the build target;
  (2) buttons, segmented, chips; (3) side panel, drawer, map menu and map buttons; (4) footer, time bar, sheet pages,
  graphs; (5) legend, scale bars, info tip; (6) cards (point, station, observation, route), value cells, sun bar,
  sections, nearby lists; (7) settings, disclaimer, scale editor, layer panel, wind model, terrain filter, the rest;
  (8) what is left in `styles.css`, AGENTS.md and README, a check in the iOS simulator.

## Risks

- **Order.** A later rule wins over an earlier one of the same weight. Split into files, the order becomes: MapLibre's
  CSS, `styles.css`, the components in the order they are imported, `touch.css`. Inside a file the rules keep their
  old order. The computed-style check catches any change; between components the fix is a more specific selector,
  not relying on import order.
- **Rules that span components** (the phone sheet restyling the cards inside it, `.footer .drawer-side`): they go with
  the container that changes them (the footer, the sheet), with a comment.

## Status

- 2026-12-13: plan written; A–E confirmed as proposed.
- 2026-12-13: step 1 done. `build.target` set to Vite's default browsers with iOS and Safari 16.0 (the iOS app's
  minimum, `IPHONEOS_DEPLOYMENT_TARGET = 16.0`). The style check is a scratch script (not committed): it records the
  computed style (87 properties) of every element in eight states (start, side panel open, layers menu, settings and
  its legend tab, a point with the big footer, Route 1, the small footer) at 1280 × 800 and 375 × 812, into IndexedDB,
  and compares two runs. Two runs of the same code agree once the clock's own movement is set aside (the "now" mark
  and the day marks on the track, the segmented highlight's brief transition). The station card is not in it: no
  station data in the session today.
- 2026-12-13: step 2 done: `ui/Button.css` (buttons, groups, the button bar, chips, tiles) and `ui/Segmented.css`.
  The button sizes (`--btn`…) stay in `styles.css` with the phone's finger sizes. Same computed styles at both sizes.
  Found on the way: the last day label on the time track could stick out past the screen's edge, and the phone page
  zoomed out to fit it (fixed in its own commit). The check now waits for the map to load.
- 2026-12-13: step 3 done: `ui/SidePanel.css`, `ui/Drawer.css`, `map/MapButtons.css`, `map/MapView.css` (the layers
  menu), `ui/LayerPanel.css`. MapLibre's CSS is now imported first, in `main.tsx` (our rules override some of its own at
  the same weight). The check caught two order changes, both fixed: the side panel's empty part would have caught taps
  meant for the map (`.ui > .side`), and the open drawer's corners on a phone. Three unused rules dropped
  (`.layers-ctrl`, `.snowy-ctrl`, `.wind-style`).
- 2026-12-13: step 4 done: `ui/Footer.css`, `ui/TimeSlider.css`, `ui/SheetPages.css`, `ui/GraphDrawer.css` (and the
  key's marks), `ui/chart.css` (imported by `chart.ts`). The footer lost its own frame to `.panel` from `styles.css`,
  which loaded after it: so `styles.css` now loads first, before every component, and the touch tactility moved to
  `touch.css`, loaded last. The side panel's `.ui > .side` from step 3 is back to plain `.side`. Same computed styles
  at both sizes (on the computer one route statistic was missing from the run: data, not style).
- 2026-12-13: step 5 done: `ui/Legend.css` (the legend, the lean legend, the map scale, keys and swatches, the sleet
  key), `ui/ScaleBar.css`, `ui/InfoTip.css`. Help, the hotkeys list and `kbd` are drawn by Settings, so they go in
  step 7. A fresh baseline (`b5`) from step 4's commit: the forecast had moved on since the first one, and data-set
  values (swatch colours, wind arrows, the sun bar) showed as differences. Same computed styles at both sizes, apart
  from data and the fade caught mid-way.
- 2026-12-13: step 6 done: `ui/card.css` (what every card shares, imported by `CardHead.tsx`), `ui/ValueCell.css`,
  `PointCard.css` (with the terrain filter's line), `StationCard.css`, `ui/SunDay.css`, `route/RouteCard.css` (with the
  route's points on the map), `ui/Section.css`, `ui/NearbyList.css` (shared with the route's avalanche list),
  `ui/ObservationCard.css`, `ui/SnowProfileGraph.css`, `ui/GrainSymbol.css`, `ui/WeatherIcon.css`. The check now also
  has a style-only comparison that leaves out sizes and places (they follow the data). Same styles at both sizes,
  apart from data (danger levels, swatch colours) and the footer folding while the side panel is open (a change in
  `App.tsx` from other work).
- 2026-12-13: step 7 done: `ui/Settings.css` (with help, hotkeys and `kbd`, the themes, the legend tab's marks and the
  release notes), `ui/ScaleEditor.css`, `ui/WindModelPanel.css`, `ui/AltitudeBand.css` (with `.fade`),
  `ui/TerrainFilter.css`, `ui/Disclaimer.css`, `perf/PerfPanel.css`, `OfflinePanel.css`, `DataPanel.css`,
  `ViewsPanel.css`, and `App.css` for `App.tsx`'s own parts (imported in `main.tsx`, right after `App`). The station
  dot went to `ui/Legend.css`. Shared bits stay in the base: `details`/`summary`, the danger `.level`, tables, `.dot`,
  `.check`. Dropped as unused: `.modal`, `.obs`. Same styles at both sizes, apart from data; the footer's inline
  `overflow: hidden` (set by script while it changes height) is not CSS. The wind model, terrain filter, offline and
  data panels are not among the check's states: their rules moved as they were, with no order change against other files.
- 2026-12-13: step 8 done. `styles.css` is the base only (93 lines, from 874): themes and variables, the page, `.panel`,
  the `.ui` grid, elements, a few small parts many components share (`.row`, `select`, `.btn`, `details`, `.level`,
  tables, `.dot`, `.check`), the phone sizes in one block, reduced motion. README and release notes 0.50. The
  production CSS has no `&` left. Checked in the iOS simulator (iPhone 18 Pro, iOS 27.2): the map, rail, sheet and its
  pages, legend and settings look as before. Still to do: a note in AGENTS.md (one CSS file per component, the load
  order, 720 px as the one breakpoint), which this session was not allowed to edit.
