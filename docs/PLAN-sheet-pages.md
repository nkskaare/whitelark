# Plan: pages in the phone sheet, swiped sideways

From the user (2026-12-12): now that the point, station and route cards sit in the bottom sheet, the sheet has become
one long scroll: card, avalanche forecast, nearby, graphs, then the legends. Instead, swipe sideways between pages.

On a computer nothing changes. With nothing picked, the sheet stays as it is: the time track and the legend.

## What exists

- `ui/Footer.tsx` is the sheet on a phone. Grid rows from the top: handle, time track, the card (`footer-card`,
  scrolls, 34 dvh, or 26 with graphs), the graphs (`drawer`), the map legend, the graph's key (`drawer-side`).
- Three sizes: `min` (time track and a small legend), `normal` (card), `open` (card and graphs).
- The point card holds: the terrain row, the weather heading and value cells, the sun bar, the terrain filter line,
  then folding sections: avalanche forecast, nearby observations, stations nearby.
- The station card: terrain row, the station's values, stations nearby. The route card: name, tools, climb and
  descent, timing, legs. Each has its graphs in the drawer.

## Proposal

1. **The time track stays on top**, outside the pages: time drives every page (UI principle 4).
2. **Under it, a row of tabs**: one icon and a short word each, the current one marked. Tapping a tab goes there;
   swiping the page area sideways goes to the next or previous page. The tabs say what each page is, so a swipe is
   never a guess.
3. **Pages for a point:**
   - **Here:** the terrain row, the weather heading, the value cells, the sun bar, the terrain filter line.
   - **Graphs:** the point's graphs, with their key under them, across.
   - **Avalanche:** the forecast for this slope (only while avalanche insight is on).
   - **Nearby:** observations and stations nearby (observations only with avalanche insight on).

   For a station: Here (terrain and values), Graphs, Nearby stations. For a route: Route (climb, timing, legs,
   tools), Profile (its graph), Avalanche, Nearby. An observation: its card alone, no tabs.
   The map legend is one line along the sheet's foot, under every page (C); a tap on it opens Help with the details.
4. **Sheet sizes:** `min` shows the time track and the tabs; pulled up, the sheet shows the page. A page taller than
   the sheet scrolls inside itself. Pulling the sheet down to `min` keeps the page; tapping a tab at `min` opens the
   sheet on that page.
5. **The page you were on is kept** between picks when the new pick has it: on Graphs, tapping another point shows
   that point's graphs. Otherwise it opens on Here.
6. **Built on the browser's own sideways scrolling** (CSS scroll snap): the swipe follows the finger and snaps, with
   the phone's own momentum, at no cost in our code. The tabs follow the scroll position.

## Decisions (confirmed 2026-12-12)

- **A. Pages and their order.** Point: Here, Graphs, Avalanche, Nearby, Legend. Or fewer: avalanche forecast and
  nearby on one page ("Around")?
- **B. Swiping on the graphs.** A sideways drag on a graph moves the time today. Proposal: on the graphs a drag keeps
  moving the time; to change page there, swipe under the graphs (on their key) or tap a tab. Other pages swipe
  everywhere.
- **C. The legend:** one line, sticky at the sheet's foot under every page (the user's choice over a page of its
  own); a tap opens Help with the full legend.
- **D. The sheet's height.** One fixed height for every page (no jumps when swiping; short pages leave space), or
  each page's own height (the sheet grows and shrinks as you swipe)? Proposal: fixed, about half the screen.
- **E. Kept page** between picks (5 above), or always start on Here?

## Steps

1. A `SheetPages` component: tabs, a scroll-snapped row of pages, the current page reported back; pressed states and
   a haptic tick on page change (as the other tabs).
2. Point: split the card into its pages (PointCard renders by page on a phone; the computer's side panel keeps the
   whole card). Graphs and their key move into a page; the legend into its page.
3. Station, route and observation the same way.
4. Sheet sizes (`min` with tabs; one open size), kept page between picks.
5. Check in the browser at 375 px and in the iOS simulator; README, release notes, this status.

## Status

- 2026-12-12: plan written. A, B, D, E confirmed as proposed; C changed: the legend is a one-line sticky foot.
- 2026-12-12: built (steps 1–5). `ui/SheetPages.tsx` (Segmented tabs, a scroll-snapped row, the page reported once a
  swipe settles, a haptic tick in the iOS app); PointCard and RouteCard take a `pages` render prop and hand over their
  parts; the station's pages are its card, its graphs and stations nearby. Pages 36 dvh. The footer's handle tap was
  broken (the release landed on the footer, which captures the pointer): it now remembers where the press began.
  Checked at 375 × 812 in the browser (swipe, tabs, kept page across point, route and station, small sheet with tabs,
  the legend line) and on the computer (unchanged).
- 2026-12-12: the user asked for an avalanche page on routes too. `route/RouteAvalanche.tsx`: the forecast per region
  and day along the route, and the stretches (matching samples less than ~75 m apart joined) where a slope ≥ 30° meets
  a problem at the hour you pass; a tap sets the profile cursor. `conditionsAlong` now keeps each sample's forecast
  and matching problems. Also a folding section in the route card on a computer. Checked at 375 px and on the
  computer (Route 1: two forecast days, four stretches).
- 2026-12-12: the tabs became one thin line (28 px): the page's name with its icon on the left, a dot per page on the
  right (the one in view filled; a 22 × 28 px tap area each), at the user's request for something more minimal; the
  name keeps UI principle 2. Fixed on the way: a jump to a page further away could be undone by the row's own scroll
  events as it slid past the pages between; they are now ignored until it arrives (with a fallback after 0.7 s).
- 2026-12-12: calmer taps (the user: picking was too eager on a phone, where a tap outside a menu closes it). On a
  phone a map tap first closes the side panel or map menu, else lowers a sheet with a card; the next tap picks. A tap
  within 12 px of the open route's line opens the route (`onRouteTap` in `map/MapView.tsx`). Start-up: the manifest
  and core files are asked for as the app's code loads (`startConditions`), not after the map is made: the manifest
  request moved from 0.9–3.2 s to 0.2 s after load. The bundle is still built three times at start (empty, the area's
  own data, then with the national forecasts): by design, not repeated downloads.
- 2026-12-13: the footer has two sizes, `min` and `max` (the user: no in-between). On a phone `max` is the old
  `normal` (the pages); on a computer `max` shows the time track and the graphs across the whole width, the time and
  its controls under the track, and at the foot the graphs' key (left) and the map legend (right corner). The switch
  slides: the height (held a couple of frames until the graphs have drawn, then eased), and the track from its old
  place and width to the new. Saved `normal` and `open` load as `max`. The G key is gone (F does it).
- 2026-12-14: the small sheet on a phone is the time track and one row: play, the time and the legend. The line of
  page name and dots is gone from it (the user: hide it); the pin on the map shows what is picked, and the pages are
  in the big sheet. `SheetPages` lost its tabs-only mode.
- 2026-12-23: one header (the user: the page's name over the card's name was a double header). The picked thing's name
  is in the line, from the card's own head (`SheetHead` in `ui/CardHead.tsx`), and the page's name is in grey beside it.
  It stays while swiping, so the graphs and nearby pages say what they are of.
