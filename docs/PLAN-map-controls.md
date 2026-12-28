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
- D. _Decided_ (the user, 2026-12-28; it replaces a choice per country): **one choice, Vector or Paper**, for which kind of map to prefer. Vector is
  the default. A country with only one kind shows that one.
- E. _Decided_ (the same day): **we build vector maps for every country, and offer the agency's paper map beside it** where there is one.
  Before, the paper map came first up close. In Austria this changes what most people see: the vector map at every zoom, without the
  paper map's drawn rock, scree and coloured trails, which are a tap away. Switzerland's is step 6.
- F. _Decided_ (the user, 2026-12-28): **all of it is per view**, as opacity is today: the kind of map, colours and looks. Not for the
  device, and not for all views at once.
- G. _Decided_ (the user, 2026-12-28): **ready looks to start with**: Standard, Winter, High contrast and Night. No switches or colour pickers yet.
- H. _Decided:_ **a view stores a look's name, never colours.** What shows is worked out in three steps, each only over what it has a say in:
  1. the country's own colours, after its paper map (`papers.ts`): that is Standard;
  2. the view's look (`looks.ts`): the same ground, forest, water and contour lines in every country, over the country's own lettering, signs
     and zooms;
  3. the night theme, which lays Night over it while it is on. The view doesn't change, and has no `*` for it.
- I. **Paper maps are pictures** and can't take a look: Winter leaves them as they are, Night turns their light and dark round, and dims imagery.
- K. _Decided_ (the user, 2026-12-28): **the paper map is the benchmark** for how a country's vector map should look and what it should hold.
- J. _Proposed_, for later: a change of one's own is stored as the difference ("forest off", "contour lines: strong"), not as a colour, so
  that it fits every country's map. An exact colour would be for one country.

## Questions for the user

1. **Should Touring start in Winter**, and Trail running in Standard? All built-in views are in Standard now.
2. **Maps of one's own**, by a tile address and perhaps a key? Open sources stay the default, and a paid one would be the user's own
   choice (AGENTS.md). To settle: a key must stay on the device, not in a synced or exported view, and such a map can't go in offline packs.
3. **Do the weather and terrain layers' opacities belong here**, or beside each layer?
4. **On a computer**, should the controls stand at the side, so that more of the map shows? The settings dialog covers its middle.
5. **"Map detail"** (Settings → Advanced) is about the map too, but a choice for the device, not the view (F): leave it there?

## Steps

1. **Done:** the button, the tab, opacity and colour in it, the list of maps.
2. **Done:** Vector or Paper (D, E): `paperMaps` in the view, a second Auto stack `topo-paper` in core (`maps/derive.ts`), so the test that walks the
   borders covers it too. Offline packs hold the kind picked (`PLAN-offline-vector.md`).
3. **Done:** the looks Standard, Winter and Night (G, H, I): `mapLook` in the view.
4. **Done:** High contrast: white ground, black names, darker and wider contour lines and paths.
5. Maps of one's own, if wanted (question 2).
6. **Done:** a vector map of Switzerland (E), the whole country: `PLAN-switzerland-map.md`. It must be on the live bucket before the release.
7. **Vector maps as detailed as the paper maps** (K): Austria's rock and scree (`PLAN-austria.md`, "Rock and scree"), then the other countries.

## Status

- 2026-12-28: the user asked for the place and this plan; step 1 built. Tried in a browser at 1280 and 375 px, not on a real phone.
- 2026-12-28: steps 2 and 3 built. Tried in a browser at 1280 px: Norway (on a patch of our tiles built for it, as whitelark.app doesn't serve
  Norway's set yet) and Switzerland's paper map in Night, Winter in Italy and Sweden, Night in France, Vector and Paper in Austria. At
  375 px: Norway in Winter and with the Night theme. Not on a real phone.
- 2026-12-28: High contrast built, Switzerland's vector map for one area (`PLAN-switzerland-map.md`), and Austria's rock and scree for two (`PLAN-austria.md`).
  Tried in a browser at 1280 to 1400 px: all four looks at Zermatt, High contrast in Norway; at 375 px High contrast at Zermatt. Not on a real phone.
