# Plan: phone bottom sheet, history setting, help, tactility

From testing on a phone (2026-12-12). The quick fixes are done (see Status); this plan covers the larger changes,
which need decisions first. The principle behind all of it: on a phone, show only what is relevant, nothing else.

## What exists

- On a phone the footer is already a bottom sheet (`ui/Footer.tsx`): a handle, the time row, the legend, and the
  graphs (`drawer`) when a point or route is picked. Three sizes: `min`, `normal`, `open`.
- Point, route, station, observation and wind cards open in the side panel (`SidePanel`, a drawer from the left on a
  phone), and their graphs open in the footer's drawer. So one pick is split over two places.
- The time track runs from the bundle's history start to the end of the forecast (`timeRange`). History is often
  more than half of it.
- Explanations sit on screen as small grey lines (`.hint`, `.note`, `.muted`) and behind "i" helpers (`InfoTip`).

## Proposal

1. **Every card goes into the bottom sheet on a phone**: picked point, route, station, observation, wind model. From
   the top: the time track, the terrain row (height, slope, aspect), the value cells, then the graph, and at the foot
   the map legend and the graph's legend. The side panel on a phone keeps only what is not about a pick: weather
   layers, routes list, views, the regional forecast.
2. **Sheet sizes follow the content:** `min` (time track + legend), `normal` (card head: terrain row and value cells),
   `open` (graphs too). Picking opens it at `normal`; dragging works as now. Closing the card (× or Esc) goes back
   to `min`. One menu at a time still holds: opening the side panel or the map menu sets the sheet to `min`.
3. **The graph's legend runs across, not down**, on a phone: one line of symbols that wraps, as little height as
   possible.
4. **History on the time track becomes a setting**, "Show history on the time track" (settings, and saved in views).
   Off: the track starts a little before now (6 h) and the forecast gets the width. Turning avalanche insight on
   turns history on (old snow and weather matter for the snowpack).
5. **A Help section in the settings** collects the explanations. On a phone the small grey explainer lines go away;
   the "i" helpers stay only where a symbol would otherwise be unexplained (UI principle 2), and their text is also
   in Help. On a computer nothing is removed.
6. **Tactility on a phone:** every button shows a clear pressed state at the touch (inverted colours while pressed,
   no hover-only feedback), and in the iOS app a light haptic tick on presses that change something (toggles, tabs,
   the time marker snapping to a day), through Capacitor's Haptics plugin (`@capacitor/haptics`, a new dependency).
   In the browser there is no vibration on iOS, so the pressed state carries it there.

## Decisions (A–E confirmed 2026-12-12)

- **A.** All cards in the bottom sheet on a phone; the side panel keeps layers, routes, views and the forecast. On a
  computer nothing changes.
- **B.** History setting: off by default; avalanche insight on turns it on (turning insight off leaves it as it is).
  Off shows 6 h before now.
- **C.** A Help section in settings, scaffolded now and filled later (not everything moves at once). The legend
  details (the `?` key's panel on a computer) move into it, so Help is where charts and legends are explained. Small
  explainer lines on a phone go there over time; "i" helpers stay where a symbol needs one.
- **D.** Haptics through `@capacitor/haptics` (adds a dependency; installing it fetches it from npm), light ticks
  only, plus a pressed state everywhere.
- **E.** Build order: B and the graph legend first (small), then A (the big one), then C, then D.

## Steps

1. History setting (B) and the horizontal graph legend.
2. Bottom sheet: a sheet body that takes the card (point first, then station, observation, route, wind); sizes; the
   side panel stops showing cards on a phone.
3. Help section; hide explainer lines on a phone.
4. Pressed states; haptics in the iOS app.
5. Check on the phone (the iOS simulator and the user's device); README, release notes, this status.

## Status

- 2026-12-12: quick fixes done before this plan: map buttons from the top layers, 3D, location, attribution, compass
  last (its coming and going moves nothing); no zoom buttons anywhere (pinch, scroll, + and −); frame lines 1.5 px on a
  phone (`--bw`); on a phone the small footer's time track takes the full width with play and time under it, a fatter
  time marker, and a taller grab area on the sheet's handle that ends before the track.
- 2026-12-12: A–E confirmed. The user: scaffold Help now and build on it later; move the `?` legend details into it.
- 2026-12-12: built. B: view field `history` (default follows `avalanche`, so old views keep their history in
  season), insight on turns it on, off starts the track 6 h before now; setting under Appearance. Graph legend runs
  across on a phone. A: `card` slot in the footer; on a phone `show()` sends picks there (sheet to `normal`, side
  panel and map menu closed), the rail keeps layers and wind only, the side panel has its own tab (`phoneSide`) so it
  never empties the sheet, and closing the card sets the sheet to `min`. The wind model stays in the side panel (a
  tool, not a pick). Sheet order by grid rows: time, card (scrolls, 34 dvh; 26 with graphs), graphs, map legend, graph
  legend; the graph's explainer line is hidden on a phone. C: Help tab first in settings: `LegendNow` (the old `?`
  panel, which is gone), a Graphs section, links to the legend, hotkeys and disclaimer; `?` and a tap on the legend
  open it. D: pressed states for touch (`hover: none`), haptics on presses in the native app. Checked at 375 px:
  point, station and route cards in the sheet, close, full sheet with graphs, Help; desktop unchanged.
- 2026-12-12: after the user's look: no × on cards in the sheet; settings tabs under the safe area (status bar);
  card sections fold (`Section`, now with `info` and `className`): avalanche forecast, nearby observations and
  stations, each part of an observation, and on a phone the legend. New: a weather symbol beside the terrain row
  (core `weatherSymbol`, tested; `ui/WeatherIcon.tsx`).
- 2026-12-12: the weather symbol leads the terrain row at its icons' size, bold, its words beside it. Buttons cleaned
  up: one `Button` and `ButtonGroup` (`ui/Button.tsx`); `Segmented`, the rail, the layer panel's groups and the map's
  buttons (`map/MapButtons.tsx`, replacing MapLibre's controls) are built on them.
  Then every other icon button (cards, panels, footer, time row, settings: 34) moved onto `Button`; AGENTS.md says to
  use it.
- 2026-12-12: the weather symbol moved from the terrain row to a heading over the value cells, with the model note behind
  an "i". `ValueCell` rebuilt with props for gust, direction, accum, diff and details; point and station cards use it.
