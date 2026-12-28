# Plan: one menu, with views first

Today the left rail has two menus: "Weather, forecast and data" (the ☰ button) and "Map layers" (the stack button). What
the map shows is split between them, and views, which set all of it, are a section halfway down the first. The goal: one
menu for what the map shows, headed by the view it belongs to, and a menu of its own for routes. Simpler at first sight,
with the advanced choices still there, folded away.

## How it is today

- **Views** (`views.ts`, `ViewsPanel.tsx`): chips. An adjusted view gets a dot, and your own can be updated. Built-in ones
  can't be changed, only saved as a new one. Which view is picked is forgotten when the app restarts. Saving always saves the
  place on the map too. The theme is part of a view.
- **Base map** (`LayerPanel.tsx`): four kinds (Topo, Topo grey, Winter in Switzerland, Satellite), then the maps by source
  (Auto first), then "Opacity and colour".
- **Topo grey** is mostly the same map with its colour taken out: our own vector maps, OpenTopoMap and Austria's are drawn
  at saturation −1. Only Kartverket and swisstopo have grey tiles of their own.
- **Vector maps**, ours: Sweden, France and Italy at every zoom, Austria zoomed out (BEV's paper map up close). Norway's
  was built, but only picked by name, until 2026-12-27 (Q). Switzerland has none: there swisstopo's paper map is the map.
- **Drawn rock** is a trial, on the development server only, in a few small areas.
- **Routes**: "My routes" is a section of the first menu; the route card has a tab of its own only while a route is open.
  Ready-made routes are a map feature. A new route starts empty from the "+" there.

## Decisions

_Decided_: what the user asked for or confirmed (2026-12-27; B to J and S on the same day). _Proposed_: to confirm.

### The menu

- A. _Decided:_ **one menu**, under the stack icon. The ☰ button goes. From the top: views, map (Topo or
  Satellite: the layer all others lie on), weather layers, map features (moved below the weather by the user, 2026-12-28), avalanche forecast. "Advanced", by the base maps, opens the rest.
- B. _Decided:_ **Offline maps and Data sources** stay at the bottom of it, folded, until they get a better place.
- C. _Decided:_ **L** opens and closes the menu; **P** still folds whatever is open.

### Views

- D. _Decided:_ **views are tabs at the top** (pills were tried first; the user didn't like the rounded look), and changes to
  the layers are edits to the picked view. They are saved only on purpose: **Save**, **Save as new**, and **autosave**,
  switched by holding Save.
- E. _Decided:_ the tabs are one row that scrolls sideways and stays in place while the menu scrolls. Under it the picked
  view's row: Save (always there, so that it can be held), and with edits Save as new and Undo. An unsaved change is a
  `*` on the tab.
- F. _Decided:_ **a small ▾ beside Save** has autosave too, with rename, delete, export and import: nobody finds a hold by
  themselves, and a keyboard can't do it. Autosave is set per view; its Save button then says
  Autosave. It saves the view's layers and map, never the place (I). The hold is for touch, with a haptic tick.
- G. _Decided:_ **built-in views can be saved over.** Yours then replaces it, and "Reset to original" brings it back.
- H. _Decided:_ **unsaved edits stay with their view** when you pick another one, with the `*` on the tab, until you save or
  undo them. The picked view and the edits are remembered over a restart.
- I. _Decided:_ **the place on the map is no longer saved by itself.** "Go to this place" in the ▾ menu does it. Otherwise
  autosave would move the view every time the map moves. Views saved with a place keep it.
- J. _Decided:_ **the theme leaves the views.** It is a setting of its own already; else going to dark at night is an "edit". A theme may bring
  colours for the map, though, such as a night map (the user; with step 3's presets).

- W. _Decided:_ **there is always one active view** (the user, 2026-12-27). Someone new starts in "View 1",
  active but not saved, like an untitled document: Save keeps it by that name, and until then it stays as the first tab, with the `*`,
  also after picking another. The same for a look from before there were picked views that fits none. Deleting a view shows the one before it.

### Map

- K. _Decided:_ **two base maps, Topo and Satellite.** Topo has **Paper** or **Vector**, offered only where there is a choice.
- L. _Decided 2026-12-28, with Vector the default everywhere, Austria too (`PLAN-map-controls.md`, D and E). It was proposed as:_ Paper or Vector is a wish, not a demand: a country with only one of them shows that one. Vector is the default,
  except in Austria, where Auto stays as it is up close (BEV's paper map has the rock ours lacks), and Paper elsewhere is
  what the country has.
- M. _Decided:_ **grey is a colour preset**, not a map. _Proposed_ to start with: Colour, Muted, Grey, over the sliders. They work
  on every map. Views saved with Topo grey become Topo with the preset Grey. The grey editions of Kartverket and swisstopo go:
  their colour maps greyed look a little different.
- N. _Later:_ **looks only vector maps can have** (night, high contrast, winter, contour lines stronger, forest off): each is
  another set of colours in `map/vector/papers.ts`, with no new tiles. Paper maps and OpenTopoMap are pictures and can only be
  greyed, dimmed or faded, so such a look would stop at Switzerland's border.
- O. _Decided_, and since 2026-12-28 a plan of its own (`PLAN-map-controls.md`: a tab in the settings)**:** **"Advanced map"** holds picking a map by name instead of Auto, and opacity and colour. _Proposed:_ swisstopo's
  winter map, a map of its own with ski routes, goes there too.
- P. _Decided:_ **drawn rock is a map feature.** Shown only where there is some, and still on the development server
  only.
- Q. _Done 2026-12-27, but for the packs_ (the user): **Norway's vector map becomes the map of Norway** (decision G of `PLAN-norway-map.md`, which waited for a
  comparison by the user). Kartverket's tiles then leave the picker, but **the code must stay for offline packs**: they hold
  pictures only, so without it Norway has no offline map. Removing it altogether needs packs that hold vector tiles.

**For now** (the user, 2026-12-27): only Topo and Satellite, always Auto. The rows of kinds and sources under them are gone, until
a better place is found for picking a map (O, and Paper or Vector in L). With them went swisstopo's winter map. Topo in Norway
is our vector map, "Kartverket (vector)" (Q, the same day). The list of weather models is gone too: always Auto, and a layer that
model lacks comes from one that has it. Wind direction is a button beside the weather layers. A saved view with another map gets Topo or Satellite.

### Routes

- R. _Decided:_ **a routes menu of its own**, opened from Routes among the map features, with **my routes** at the top, as a list in a section of its
  own (tabs were tried first; a list has room for more about each: length, climb, time, activity, grade). New, import, ready-made, shared and
  hearted are there too. An open route has a way back to the list.
  One's own route can be given an activity on its card (2026-12-28, `withActivity` in core): it sets the line in the list, the usual season, and
  the pace unless one was typed in.
  _Changed after the user tried it_ (2026-12-28): its button is on the rail only when it is pinned there (settings, as the other map features), or
  while a route is open, as with a picked point.
  The points of one's own route are a table on its card; while it is edited, each has a bin and a pause in minutes. The avalanche forecast is last on the card.
  Which routes show on the map (activities, months, those users share, or only the ones with your heart) is a folding section of the menu, as the terrain filter; both under the weather layers
  (the user, 2026-12-28: the base map first, then the weather, then what the other layers need):
  the routes menu is for one's own list and opening a route. On screen they are "Routes", never "ready-made".
- S. _Decided:_ **Routes is a map feature**, and turning it on brings the rest. Off, there are no ready-made routes on
  the map and no route tools on the point card. A route already open stays. It is on in
  Touring and Trail running, and on by default for new users, so that drawing a route can be found.
- T. _Decided:_ **the point card** has "Draw route" in its header (on a phone an icon at the end of the time row), which opens the editor with that point as its first, and
  **routes nearby**, like observations and stations. Within 5 km, the nearest first, at most five of yours and five ready-made ones
  of the kinds the map shows.
- U. _Decided:_ **editing shows no observations or stations nearby**; looking at a route shows them, with the weather graphs.
- V. _Decided_ (the user said yes to start, 2026-12-27): on a phone the routes menu is a page of the left drawer, and the open route stays in the bottom sheet, as now.

## Steps

Each is tried in the browser at 1280 and 375 px, and by the user, before the next.

1. **One menu:** the two panels joined, in the order of A. Views as tabs on top, looking as in E, saving as today.
2. **Views:** the picked view, its edits, Save, Save as new, autosave and the ▾ menu (D to J). Tests for old saved views.
3. **Map:** Topo and Satellite, Paper or Vector, the presets, Advanced map, drawn rock (K to P).
4. **Routes:** the menu and the editor (R, S, U, V).
5. **The point card:** draw from here, routes nearby (T).

Later: **offline packs that hold vector tiles** (asked by the user). A pack's map is already a PMTiles file on the device, which can hold them,
and the text needs no font files. To build: copying our tiles for the box as they are, drawing them from the pack, and the
mix with picture maps where a pack crosses into Switzerland. Then Norway no longer needs Kartverket's tiles (Q).

## Status

- 2026-12-28: opacity and colour moved to Settings → Maps, opened from the base maps (`PLAN-map-controls.md`). Paper or Vector,
  picking a map by name and looks (L, N, O) go on there.
- 2026-12-28: an activity for one's own routes; official and shared routes became one model (`PLAN-sharing.md`).
- 2026-12-27: **step 5 built** (`route/NearbyRoutes.tsx`, `nearbyRoutes` in core): "Draw route" and routes nearby on the
  point card, both only with Routes on.
- 2026-12-27: plan written from the user's notes; the menu, the views and S confirmed the same day.
- 2026-12-27: **steps 1 and 2 built** (`ui/ViewBar.tsx`, `useViews.ts`, `viewChanges.ts` with tests). Until step 4 "My routes" is a
  section of the menu, and Routes off hides only the ready-made ones. Tried in a browser at 1280 and 375 px; the haptic tick and
  the hold not yet on a real iPhone.
- 2026-12-27: views became tabs, and the base map moved to the top, with the map features next. **Step 3 in part:** the two maps, the presets Colour, Muted and Grey,
  and drawn rock and the names over satellite as map features. Left: Paper or Vector, picking a map by name, and looks for themes.
- 2026-12-27: **step 4 built** (`route/RoutesPanel.tsx`): the routes menu, with the user's routes as a list the same day (`route/summaries.ts`
  works out climb and time once per route). What ready-made routes show moved there. The route tools on the point
  card are step 5's. Tried in a browser at 1280 and 375 px.
