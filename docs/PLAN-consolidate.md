# Plan: gather components that do the same job

From the user (2026-12-13): go through the front end and find components doing double duty that could become one
shared component.

Nothing changes on screen: the same looks and behaviour, with less code and one place to fix each thing. Each step is
checked in the browser on the computer and at 375 px before the next.

## What exists (the overlaps found)

1. **The two time graphs.** `ui/PointTimeline.tsx` (236 lines) and `ui/StationTimeline.tsx` (166) are drawn on the
   time track's own axis and repeat the same frame: the `svg` with tap and drag to set the time, the cursor
   (`TimeCursor`), the "now" line, the day lines, the row symbols at the left edge with their tooltips (`sym`), the
   value labels (`label`), the "no data" hints (`hint`), and the stacked snow and rain bars. Only the rows' data differ.
   `route/RouteProfile.tsx` is on a distance axis and stays apart.
2. **The three graph drawers.** `PointDrawer.tsx`, `route/RouteDrawer.tsx` and the station's drawer inside
   `StationCard.tsx` each build the same thing: a chart at the measured width (`useWidth`), and beside it a note or
   readout and a key of swatches and line samples (`<span><i className="sw …" />snow</span>`), written out by hand
   three times.
3. **The cards' heads.** Point, station, observation and route cards each write their own `<header>`: an icon or a
   Back button, a title, extra buttons, Close. Same layout, four copies.
4. **Nearby lists.** `ui/NearbyObservations.tsx` and `NearbyStations` (in `StationCard.tsx`) are both a folding
   section of rows sorted by distance, with a count, opening the row on a tap.
5. **The sliding drawers.** The side panel's body (`ui/SidePanel.tsx`) and the layers menu (`MapMenu` in
   `map/MapView.tsx`) both: fade and slide with `useFade`, keep their last content while leaving, set `inert`, follow
   a swipe (`useSwipe`, which lives in `SidePanel.tsx`), and on a phone have a strip of map beside them that closes
   them (`side-gutter`, `map-menu-gutter`, two copies of the same CSS).
6. **Chips.** `<button className="chip">` is written by hand in seven files (App, ViewsPanel, Settings, LayerPanel,
   ScaleEditor, WindModelPanel, TerrainFilter); some set `aria-pressed`, some don't. Tiles the same, in two.
7. **A pick's parts in `App.tsx`** (1004 lines). For each kind of pick (point, station, route), App lays out its parts
   twice: once as the side-panel card on a computer, once as the phone's sheet pages (here, graphs, avalanche,
   nearby).

## Proposal

1. `ui/TimeChart.tsx`: the frame for graphs on the time axis (svg, tap and drag, cursor, now line, day lines) and the
   row helpers (row symbol, label, hint, snow and rain bars). PointTimeline and StationTimeline keep only their rows.
2. `ui/GraphDrawer.tsx`: chart at full width plus the side column, taking `chart(width)`, a note or readout, and the
   key as a list (`{ swatch | line, text }`). The three drawers become short calls.
3. `ui/CardHead.tsx`: icon or Back, title, actions, Close.
4. `ui/NearbyList.tsx`: the folding section of nearby rows; observations and stations give their rows.
5. `ui/Drawer.tsx`: one sliding drawer (left or right) with the fade, kept content, `inert`, swipe and gutter;
   `useSwipe` moves to `ui/useSwipe.ts`. The side panel and the layers menu use it; one gutter rule in the CSS.
6. `Chip` (and `Tile`) beside `Button` in `ui/Button.tsx`, with `on` giving `aria-pressed` everywhere; AGENTS.md says
   to use them.
7. A pick describes its parts once (`here`, `graphs`, `avalanche`, `nearby`, with their words and labels); the side
   panel stacks them on a computer and `SheetPages` pages them on a phone.

## Decisions (to confirm)

- **A. Which steps.** All seven, or some? Proposal: 1–6. Step 7 touches App's wiring the most; do it last and only if
  the others went smoothly.
- **B. Order.** Proposal: low risk first: 6 (chips), 3 (card heads), 4 (nearby), 2 (drawers), 1 (time graphs),
  5 (sliding drawers), then 7.
- **C. Commits.** One commit per step (easy to undo one), or one at the end?
- **D. Behaviour fixes on the way.** Where the copies differ by accident (a missing `aria-pressed`, a tooltip on one
  graph's row symbols but not the other's), make them the same. Proposal: yes, and list each one here.
- **E. The route profile** (distance axis) stays out of TimeChart. Proposal: yes; it shares only the label helper.

## Status

- 2026-12-13: overlaps surveyed, plan written; waiting for A–E.
- 2026-12-13: A–E confirmed as proposed (all seven steps, 7 last; one commit per step; accidental differences made
  the same and listed here).
- 2026-12-13: step 6 built. `Chip` and `Tile` in `ui/Button.tsx` replace 15 hand-made buttons in nine files; AGENTS.md
  names them. Made the same on the way: every chip or tile that is a choice now tells screen readers whether it is
  picked (`aria-pressed`): the view chips, route chips and the scale editor's mode chips did not. Checked in the
  browser: the layers menu (map tiles, source chips, filter chips) and the theme tiles, same look, same states.
- 2026-12-13: step 3 built. `ui/CardHead.tsx` (icon or Back, title, the card's own buttons, Close) heads the point,
  station, observation and route cards; one CSS rule for the title instead of four. Made the same on the way: the
  point card's "Back to the route" moved from after the coordinates to the left, in place of the pin, as the
  observation card's Back already was; long station names now end in "…" like observation titles. Checked in the
  browser: point, station (Juvvasshøe), route (rename field full width) and a point opened from a route. The
  observation card was not opened (no observations on the map today).
- 2026-12-13: step 4 built. `ui/NearbyList.tsx` (the folding section, rows with mark, name, elevation and its
  difference, distance or place along the route, one note line; `km` for distances) carries both "Observations
  nearby" and "Stations nearby"; one `km` helper instead of two. Made the same on the way: along a route, station rows
  now show their latest values after "… off", as observation rows show their age. Checked in the browser: a point
  near Juvflye (four stations, +218 m and so on), Route 1 (stations along it, observations empty).
- 2026-12-13: step 2 built. `ui/GraphDrawer.tsx` (the graph at the measured width; beside it a note or a readout and
  the key, given as a list of `{ mark, text }`) carries the point, station and route drawers; the key's swatches and
  line samples are written once. No differences found to make the same. Checked in the browser, big footer: point
  (graph, note, seven key entries), station (Juvvasshøe), Route 1 (readout follows the touch).
- 2026-12-13: step 1 built. `ui/TimeChart.tsx`: the frame of a graph on the time axis (`TimeChart`: tap or drag sets
  the time, the cursor) and the pieces both graphs draw with (`ScaleGradient`, `Days`, `NowLine`, `Label`, `Hint`,
  `RowSymbol`, `Arrow`, `PrecipBar`). PointTimeline 236 → 184 lines, StationTimeline 166 → 132. Checked in the
  browser by swapping the old and new code in place on the same page (same point, same station, same time): the
  station graph's markup is identical, the point graph's is identical but for a plain `<g>` wrapper around each
  day's bars; a tap on the graph still sets the time. No differences found to make the same.
- 2026-12-13: step 5 built. `ui/Drawer.tsx` is the panel that slides from one side (fade and slide, kept content and
  `inert` while it goes, swipe to close, the gutter on a phone, and an optional class on the page while shown); the
  side panel's body and the layers menu use it. `useSwipe` moved to `ui/useSwipe.ts`. One `.drawer-gutter` rule
  instead of `side-gutter` and `map-menu-gutter`. MapView no longer fades the menu itself, and the menu's fit above the
  footer is a ref callback with its cleanup (React 19). No differences found to make the same. Checked in the browser:
  on the computer, both slide in and out with the same classes in the same order (`map-menu-open`, then `-closing`);
  at 375 px, each gutter sits on the open side and closes its drawer, the left rail steps aside for the menu, and a
  touch swipe closes the side drawer.
- 2026-12-13: step 7 built, smaller than planned. The cards already hold their parts and either stack them (computer)
  or hand them to the sheet's pages (phone, their `pages` prop); what App repeated was each card's long list of props,
  written once for the side panel and again for the phone. App now builds each card in one place (`pointCard`,
  `routeCard`), with the phone passing its pages, and the avalanche page is made by one helper. Checked in the
  browser: at 375 px a point (Here, Graphs, Avalanche, Nearby) and Route 1 (Route, Profile, Avalanche, Nearby; the
  kept page carried over); on the computer the route card and a point opened from it.
- 2026-12-13: done. README (Buttons, Shared parts) and release notes (0.48) updated.
