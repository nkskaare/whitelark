# Plan: wind aloft for all of Norway, and a better 3D wind

Status: built, 2026-12-09 (decisions confirmed the same day). See Status at the end.

## Where it stands

- Wind aloft (3D) comes only with the area's bundle: `services/ingest` asks Open-Meteo for 5 pressure levels
  (925, 850, 700, 600, 500 hPa, about 0.8 to 5.5 km) over the area's grid. The national weather tiles have none,
  so outside the area the "3D aloft" button is greyed out.
- Our own Open-Meteo already syncs those levels for Norway (wind, height, temperature, 1000–500 hPa), so the service
  can serve them without asking anyone else.
- The app reads the levels at fixed altitudes (1–6 km) per cell (`windAloftAt` in core) and draws arrows, barbs or
  particles in a WebGL layer (`map/windAloftLayer.ts`). The ground under them comes from the elevation tiles at
  zoom 9 over the whole grid's box (`useGround`).

## Part 1: all of Norway

- **A tile group `aloft`** in the pyramid, next to `wind`: per level, the wind as east and north parts (so coarse
  levels can be fitted as vectors, as the wind group is) and the level's height. 5 levels × 3 numbers = 15 per cell
  and step, against 3 for `wind`: about 5 times the bytes, roughly 150 KB a level-0 tile. Fetched only while 3D aloft
  is on.
- **Heights per cell, not one per grid.** Today a level has one height per time (the area's mean). Over Norway it
  varies by a few hundred metres between a low and a high: `WindAloft.height` gets a per-cell form; the old form
  still reads.
- **The ground under the view, not the grid.** `useGround` loads zoom-9 elevation for the grid's whole box; for the
  national grid that is far too much. It moves to the view's box, with a margin, loaded again as the view moves.
- **Levels shown:** 3D aloft is drawn from level 0 and 1 tiles (a valley to a region). Zoomed out to all of Norway,
  the button says to zoom in. (The arrows at 36 km cells say little about a mountain.)
- **MET Nordic** has no levels of its own; Open-Meteo fills them from ECMWF/ICON, as in the area today. The card says
  so.
- The service builds the group like the others: level 0 from our Open-Meteo, coarser levels fitted.

## Part 2: the 3D arrows (review)

What I see in 3D over Jotunheimen with arrows on:

1. **Walls of arrows.** Every cell gets one arrow per altitude (up to 8, 1–6 km), stacked straight above each other.
   From the side they form columns where you can't tell which arrow is at which height.
2. **They vanish into the map.** Arrows use the wind colours, and so does the wind field under them: a yellow arrow
   over a yellow area is hard to see. No edge separates them from the ground.
3. **No sense of height.** Nothing ties an arrow to the ground: an arrow at 1.5 km over a valley and one at 3 km over a
   ridge look alike.
4. **Blocky shapes.** Each arrow is a flat shape and a standing one crossed along its axis. Seen at an angle it looks
   thick and boxy; barbs show their feathers twice.
5. **Clutter on the ground.** The 10 m wind arrows or particles stay on under the 3D ones.

Proposals:

- **Fewer heights at a time:** three altitudes by default, spread over the band (e.g. 1.5, 3, 5 km), and a thinner
  pattern for the higher ones; more with the band slider.
- **A dark edge** around each arrow (as the 2D arrows have), so it reads over any colour.
- **A height cue:** a thin dotted line from each arrow's tail down to the terrain, and the altitude in its tooltip.
- **A single shape facing the camera** (rotated about its own axis towards the viewer), shaded a little lighter on
  top, instead of two crossed shapes; barbs drawn once.
- **The ground wind dimmed** (or off) while 3D aloft is on.

## Part 3: particles (bugs found in the code)

1. **Speed depends on the frame rate.** Each frame moves a particle ~0.12 px per m/s: on a 120 Hz screen the wind
   looks twice as strong as on 60 Hz, and slower on a busy phone. Fix: move by the time since the last frame.
2. **Pop in, pop out.** A new particle appears at full strength, and one that reaches the terrain or the edge of the
   view disappears with its whole trail at once. Fix: fade in at birth; let a dying particle's trail fade out.
3. **Crowded at the horizon.** New particles start anywhere in the view's box, which in a tilted view reaches far
   towards the horizon: most land far away as specks, few near the camera. Fix: start them evenly over the screen,
   not over the map's box.
4. **Edge-on trails.** Trails are flat ribbons lying level; looked at from low down they turn edge-on and thin out.
   Fix: turn the ribbon to face the camera.
5. **Two kinds at once.** The 10 m particles (black) move under the 3D ones (coloured): busy, and they read as one
   cloud.
6. **Trails at old heights.** A trail keeps the height it was built at when the terrain's exaggeration changes.
   (Small.)

## Decisions (confirmed 2026-12-09)

1. Part 1 as above: a new `aloft` tile group, heights per cell, ground under the view, levels 0–1 only.
2. Arrows: three altitudes by default, dark edge, height line, one camera-facing shape, ground wind dimmed.
3. Particles: fix 1–6.
4. Order: particles and arrows first (they show in the area already), then all of Norway.

## Steps

1. Particles: time-based, fade in and out, even spawning on screen, camera-facing trails.
2. Arrows: edge, one camera-facing shape, height line, three altitudes by default, ground wind dimmed.
3. Service: `aloft` tile group (encode, fetch, fit), per-cell heights.
4. App: aloft tiles into the merged grid; ground under the view; levels 0–1; button text when zoomed out.
5. Docs, release notes; browser check in and outside the area.

## Status

- 2026-12-09, built:
  - Particles: fixes 1–4 and 6 in `map/windAloftLayer.ts`; 5 by fading the ground wind to 30 % under 3D aloft (the
    2D particles' canvas and the arrow layer).
  - Arrows: one camera-facing shape with a dark edge (1.2 px), a dashed height line, at most three altitudes from
    those with wind (`symbolAltitudes`), staggered a third of the gap per altitude. Barb lines thicker (0.07).
  - Service: tile group `aloft` (15 variables: `aloftU/V/Z<level>`), fetched on request only (`PREBUILT_GROUPS`
    leaves it out of the builder and the point card). Open-Meteo's `points` takes `aloft` levels. A level-0 tile is
    about 140 KB over the wire (the wind group's 90 KB).
  - App: `aloftInView`/`loadAloft` fetch only the tiles in view at levels 0–1; `aloftFromValues` (core) turns them
    into `WindAloft` with heights per cell (`heightCell`). The terrain under the wind loads for the view, at the finest
    zoom within the elevation reader's 25 tiles. The 3D layer's key includes the grid and the terrain, so a new place
    redraws.
  - Checked in the browser: Jotunheimen, Lyngen, Lofoten, Finnmark and Sunnmøre, with arrows, barbs and particles.
- 2026-12-09, after review: the arrows became wind profiles, as in fluid dynamics: one dashed line per column from the
  terrain to the highest symbol, each arrow starting from the line (tail at the column, tip downwind; barbs' staff
  upwind), drawn as thin ink lines (1.6 px, the map's ink) with a 2.2 px halo in the wind's colour. The stagger is
  gone (the profile wants the altitudes over each other).
- 2026-12-09, lift: the 3D columns stand on the ground arrows' cells (`useAloft` takes the ground arrows; the wind
  aloft is read there bilinearly), so turning 3D aloft on lifts each ground arrow up its column: height, direction,
  length and colour go from the ground arrow's to each altitude's over 0.9 s, eased in and out; off sinks them back.
  About 3 ms a frame for ~900 symbols while it runs.
- 2026-12-09, one look: `map/windGlyph.ts` holds the arrow and barb shapes for both the ground icons (drawn per m/s
  and per 5 kt, no icon scaling, so line widths stay the same at every length) and the 3D symbols. The halo is only
  aloft (on the ground it could disagree with the field under it) and fades in during the lift. The lift starts at
  the ground icon's px length, centred as on the ground: the whole column (line and tails) is offset by half the
  ground arrow and slides to the point, so the tails stay on the line.
- 2026-12-09, smoother ends: symbols fade over the quarter of the lift nearest the ground (smoothstep), so they
  cross-fade with the ground arrows instead of shrinking away, and depth testing is off while they move (near the
  ground they dipped into slopes and seemed to vanish).
- Not done: aloft tiles for kept places (offline outside the area); the button doesn't say when tiles are still
  being made (the first view of a new region takes a few seconds per tile).
