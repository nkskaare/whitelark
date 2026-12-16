# Plan: one sidebar, rail and panel together

Today the rail and the side panel are two separate boxes with a gap between them: the rail stops after its last
button, the panel runs the full height, and nothing ties the open tab's button to what the panel shows. The goal: **one
sidebar menu**. The rail is its spine, and opening a tab opens the sidebar from it. When the sidebar is closed, the
rail stays as little as possible over the map.

## Decisions (confirmed 2026-12-10)

1. **One frame when open.** The rail and the panel join into one sidebar: the rail becomes its left column, full
   height, with one border around both and none between them. The open tab's button joins the panel like a tab (its
   frame open on the panel's side). The panel's header names the tab.
2. **Closed: the rail alone, floating**, on desktop and on a phone: no frame of its own, each button on its own frame
   like the map controls. When the sidebar opens, the rail gets its frame back and joins the panel (on a phone: the
   drawer), so it is the same sidebar everywhere.
3. **Three groups on the rail, top to bottom:** the panel's tabs (layers, point, route, wind, observation, station);
   the pinned layer buttons; settings under the last button, open or closed (it was at the bottom of the screen
   when open, until 2026-12-15: the buttons now stay put).
4. **Labels on demand.** Tooltips on desktop as today; no labels on the rail itself (narrow stays narrow).
5. **Pinned layers stay on the rail**, not in the panel: they switch a layer without opening anything.
6. **Settings stays a dialog** for now (not a sidebar tab); can be revisited.
7. **Desktop and phone both.** On a phone it is the drawer from the left with the map strip on the right (unchanged).

## Steps

1. The joined frame: rail and panel as one box, the open tab joined to the panel (`ui/SidePanel.tsx`, `styles.css`).
2. Settings at the foot; the groups.
3. The floating rail when closed (desktop and phone); on a phone, joined to the drawer when open.
4. Check in the browser (desktop and phone sizes) and on the iPhone; README, release notes.

## Status

- 2026-12-16: the rail is now `ui/Rail.tsx`, shared with the map's rail on the right (`docs/PLAN-rails.md`).

- 2026-12-10: plan written; the phone's floating rail tried; decisions confirmed (the desktop rail floats too).
- 2026-12-10: built (steps 1–4). Checked in the browser on desktop and at 375 × 812, and on the iOS simulator
  (iPhone 18 Pro): floating rail when closed, one frame when open, the drawer from the top of the screen to the bottom
  with the rail as its column. Not yet tried on the real iPhone.
