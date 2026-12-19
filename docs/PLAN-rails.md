# Plan: two rails, one component

The left side bar (SidePanel) and the map buttons on the right (MapButtons with the layers menu, MapMenu) do the same
job in two ways. On a phone, opening the layers menu hides the left rail, and the right rail can't be swiped away.
This makes them one component, `Rail`, with a `side` setting: the same behaviour on both sides, different buttons.

## How it is today

- **Left** (`ui/SidePanel.tsx`): a rail of tabs, pinned layer buttons and settings, in the page's grid. A tab opens
  a panel beside it (`Drawer`), joined to the rail in one frame. On a phone the rail can be swiped away; a tab at the
  edge brings it back.
- **Right** (`map/MapButtons.tsx`, `MapMenu` in `map/MapView.tsx`): layers, 3D, location, sources ("i") and the
  compass, drawn inside the map's own box. The layers button opens a menu beside it. On a phone the menu is a
  drawer, the map buttons become its framed rail, and the left rail steps aside.
- On a phone only one of the two is open at a time (App).

## Decisions (confirmed 2026-12-16)

1. **One component, `ui/Rail.tsx`**, with `side: 'left' | 'right'`. It does the rail (frame, spacing, buttons that
   stay put), the panel beside it (Drawer), the swipe away and the tab at the edge that brings it back, the wider
   tap areas on a phone, and the gap above the footer. SidePanel and MapButtons/MapMenu give it their buttons and
   content, and are otherwise gone (their own logic, such as the location button's states and the compass, stays in
   small components).
2. **The right rail moves into the page's grid**, as a third column, like the left one, instead of inside the map's
   box. The map stays the whole background.
3. ~~**The layers menu becomes the right panel**~~ (changed, see Status): the same look as the left panel (joined to its rail, full height
   down to just above the footer, a header with its title). Today it is a box beside the button, as tall as it
   needs.
4. **Both rails always stay on screen**, unless swiped away. On a phone:
   - only one panel is open at a time, as today: a button on the other rail switches to its panel;
   - an open panel reaches to the other rail, which stays usable;
   - a tap on the map beside the panel or on the other rail's empty space closes it, as does a swipe towards its
     own side.
     On a computer both panels can be open at once.
5. **Swipe away on both sides, on a phone:** the right rail slides off to the right, and a tab at the right edge
   brings it back. Each side remembers this on its own.
6. **The sources ("i")** stay a small box beside their button, not a panel tab.
7. **The compass** stays the last button on the right rail; on a phone it shows (fading) only while the map is
   turned or tilted.
8. **No change to the buttons themselves**, their order, the hotkeys (P for the side panel) or views.

## Steps

1. `ui/Rail.tsx` and `ui/Rail.css` from SidePanel, with `side`; SidePanel uses it (left), looks and works as now.
2. The right rail in the grid with MapButtons' buttons; the layers menu as its panel; MapMenu and its phone rules
   go.
3. Phone: both rails stay, one panel at a time, swipe away and the edge tab on the right.
4. Check both in the browser at computer and phone widths; README, release notes, PLAN-sidebar and PLAN-mobile.

## Status

- 2026-12-16: plan written, decisions confirmed.
- 2026-12-16: built. `ui/Rail.tsx` and `ui/Rail.css` do both rails; `ui/SidePanel.tsx` gives the left rail its
  buttons, App the right one (map layers, then the map's buttons, which MapView draws into a slot on the rail).
  MapMenu, `map/MapView.css` and `ui/SidePanel.css` are gone. The page no longer scrolls sideways (`overflow: hidden`
  on html and body), so a drawer waiting off the right edge can't widen it on a phone. Checked in the browser at
  1280 and 375 px: buttons keep their places open and closed, both panels open together on a computer, one at a time
  on a phone, the gutter closes, the right rail swipes away and its tab brings it back, the sources box sits beside
  its button.
- Seen, not changed: opening the left panel blocks the page for about a second on a phone, the same before this
  change (its content renders slowly); the right one opens at once.
- 2026-12-16: the rail has no frame or background of its own when open either (it added little); the panel stands
  beside it with its own rounded frame.
- 2026-12-16, after trying it on a phone: a panel between the two rails felt cramped. Changed (the user's call):
  - decision 3 and 4 reversed: map layers is a tab of the side panel (the left rail, under the menu), and the right
    rail has no panel: settings at its top, then the map's own buttons;
  - on a phone the panel reaches the screen's far edge, and the other rail steps aside while it is open; no map
    strip beside it any more (Drawer's gutter is gone);
  - App draws the map's buttons itself (MapView hands up `MapControls`): drawn through a portal from MapView, their
    touches never reached the rail, so the right rail couldn't be swiped away;
  - the layout box clips (`.ui { overflow: clip }`), so a rail slid off the right edge can't widen the page.
