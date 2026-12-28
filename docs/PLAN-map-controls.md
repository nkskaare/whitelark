# Plan: advanced map controls

The menu has two base maps, Topo and Satellite, and no more to choose (`PLAN-one-menu.md`, "For now"). Someone who wants
more should get all of it, in one place out of everyone else's way: which provider's map to use, and how it looks. The place
is built; what goes in it is for a later session with the user.

## What is there now (the groundwork)

- **"Advanced"** in the menu's Base map section opens **Settings → Maps** (`ui/MapSettings.tsx`). "Opacity and colour" moved
  there from the menu.
- **The map stays in sight** while that tab is open: no dimming, the menu steps aside, and on a phone the controls take
  the lower half. A tap on the map closes it. Its top corners are round for a reason: with square ones Chromium left the map blank above it.
- In it: Topo or Satellite, the base map's colour (Colour, Muted, Grey, and sliders), opacity per layer, and **which map each
  country has** in the picked one, from the maps' own files. That list can only be read; it is where picking goes.
- Everything there is part of the view (`opacity`, `basemap`): an edit, saved or undone as any other.

## Decisions

_Decided_: what the user asked for (2026-12-28). _Proposed_: to confirm in the next session.

- A. _Decided:_ opacity and colour leave the menu, for one "advanced map controls" button by the base maps.
- B. _Decided:_ it will have full customisation of map providers and styling.
- C. _Proposed_ (the user left it open: a dialog or a settings tab): **a tab in Settings**, as built. It has the room, the
  phone layout and a way back already, and can be found without the menu.
- D. _Proposed:_ **Auto stays the default for every country**, and a choice is per country: "Norway: Kartverket's own map". The rest
  of the map stays as it is. Today a map picked by name replaces the whole stack.
- E. _Proposed:_ **Paper or Vector is that same choice**, not a switch of its own (it replaces L of `PLAN-one-menu.md`):
  Kartverket (vector) or Kartverket, BEV (vector) or BEV. swisstopo's winter map becomes one of Switzerland's.
- F. _Decided_ (the user, 2026-12-28): **all of it is per view**, as opacity is today: the choice of maps, colours and looks. The winter map in
  Touring, not in Trail running. Not for the device, and not for all views at once.
- G. _Proposed:_ **looks** (night, high contrast, winter, stronger contour lines, no forest) are sets of colours for our own vector maps
  (`map/vector/papers.ts`), with no new tiles. Paper maps are pictures and can only be greyed, dimmed or
  faded, so a look says which countries it covers.

## Questions for the user

1. **How far does styling go?** Ready looks to pick from (G), a switch per kind of thing (contour lines, forest, names, trails),
   or a colour for each? Each step is more to build and to keep working in every country.
2. **Maps of one's own**, by a tile address and perhaps a key? Open sources stay the default, and a paid one would be the user's own
   choice (AGENTS.md). To settle: a key must stay on the device, not in a synced or exported view, and such a map can't go in offline packs.
3. **Do the weather and terrain layers' opacities belong here**, or beside each layer?
4. **On a computer**, should the controls stand at the side, so that more of the map shows? The settings dialog covers its middle.
5. **"Map detail"** (Settings → Advanced) is about the map too, but a choice for the device, not the view (F): leave it there?

## Steps

1. **Done:** the button, the tab, opacity and colour in it, the list of maps.
2. Picking a map per country (D, E, F): a choice per country in the view with a default in `complete()`, a stack built from it in core
   (`maps/derive.ts` makes them once now), tests that the borders still meet (`test/maps.test.ts`), and what offline packs do with it.
3. Looks for the vector maps (G, question 1), one country first, beside the paper map.
4. Maps of one's own, if wanted (question 2).

## Status

- 2026-12-28: the user asked for the place and this plan; step 1 built. Tried in a browser at 1280 and 375 px, not on a real phone.
