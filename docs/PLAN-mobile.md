# Plan: Whitelark on a phone

On a phone today Whitelark uses the desktop layout: the side panel covers most of the screen, the rail and the map
controls sit under the status bar and the notch, icons are small for a thumb, and there is room between things that a
phone can't spare. The goal: **as much map as possible**, everything else out of the way until asked for.

Applies below 720 px wide (phones, and narrow windows on a computer, so it can be tried in the browser). Desktop stays
as it is.

## Decisions (revised 2026-12-10 after feedback; confirmed 2026-12-10)

1. **The footer becomes a bottom sheet**: the time track, the legend and the graphs, in three heights: **slim**
   (play, the time and the track on one line, and the weather layer's colours), **normal** (today's footer: the
   controls and the full legend lines), and **graphs** (the graphs for the picked point, station or route, up to
   about 60 % of the screen). Drag its handle or swipe it up and down; it follows the finger and snaps, instead of
   jumping between modes as today.
2. **The time track must follow the finger.** Today the thumb and the arrow lag when dragged back and forth. While
   dragging, the thumb and the arrow move at once (drawn straight from the pointer, every frame); the map and the
   cards follow at most once per frame, and the heavy layers (sun, tiles) catch up when the finger rests. Measured
   before and after on the iPhone.
3. **The side panel becomes a drawer from the left** that covers most of the screen: it slides in from left to right
   next to the rail, leaving a small gutter on the right (about 48 px) where the map shows; tapping the gutter or
   swiping the panel left closes it. Picking a point opens its card the same way.
4. **The rail stays on the side**, and **can be swiped away**: swipe it left to hide it; a slim tab at the screen's
   left edge brings it back with a tap or a swipe right. Hidden or shown is remembered.
5. **Clear of the notch and the status bar.** The rail, the map controls on the right, the drawer and the footer
   start inside the safe area (clear of the status bar, the rounded corners and the home bar), in both orientations.
6. **Bigger icons, less air.** On a phone: buttons at least 40 × 40 px with 20 px icons; gaps, padding and margins
   about half of today's; secondary text one size smaller. The values live in a few CSS variables, tuned in one
   place.
7. **Map controls on the right:** zoom buttons hidden (pinch zooms), compass only when rotated or tilted; 3D, layers
   and location stay. The altitude slider for wind aloft sits under them.
8. **Only below 720 px wide**, so it can be tried in a narrow browser window too; desktop stays as it is. No new
   features. Landscape works but is not tuned beyond the safe areas.

## Steps

1. Safe areas and sizes: CSS variables for the phone, safe-area insets on the layout, rail and map controls. (Fixes
   the collision on its own.)
2. The time track: measure the lag, make the thumb and the arrow follow the finger, throttle the rest.
3. The footer as a bottom sheet: three heights, drag and swipe with snapping.
4. The side panel as a drawer from the left with a gutter.
5. The rail: swipe it away, the edge tab to bring it back.
6. The map controls on a phone.
7. Check in the browser at phone sizes and on the iPhone (simulator and real phone); README, release notes.

## Status

- 2026-12-10: plan written; revised after feedback (the footer is the bottom sheet, the panel a drawer from the
  left, the time track's lag); waiting for the decisions to be confirmed.
- 2026-12-10: decisions confirmed; built (steps 1–7). Checked in the browser at 375 × 812 and on desktop. The time
  track's thumb now moves within one frame (about 18 ms on the Mac, was about 60 ms per step, up to 100 ms); the map
  follows in a React transition. On the iOS simulator (iPhone 18 Pro): clear of the status bar and the home bar,
  the drawer and its gutter, the rail swipe and its edge tab. A swipe that starts on a rail button no longer presses
  it. Still to try on the real iPhone: the feel of the sheet and the swipes, and the time track's lag.
- 2026-12-16: both rails stay on screen when a panel opens, and the right rail swipes away too (`docs/PLAN-rails.md`).
