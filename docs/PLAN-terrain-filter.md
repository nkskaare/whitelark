# Plan: terrain filter

Highlight the slopes that match your own terrain rules: a steepness range, the way they face, a height band. From the
roadmap (`docs/ROADMAP.md`, "Terrain filter"): an editable version of the danger overlay that can start from the
forecast's problems and then be changed. Uses:

- **The forecast in the terrain, as you read it:** the problems' aspects and heights, from 30°, then widened or
  narrowed ("I add 25–30° under cornices").
- **Your own rules:** "nothing over 30° facing north to east above 1 400 m" — highlight it to see what to avoid.
- **Finding snow:** shaded north slopes of 25–35° for powder; east to south-east of 25–35° on spring mornings for corn.
- **Summer too:** steep ground to avoid on a trail run (no avalanche season needed).

## What exists

- `apps/app/src/map/analysisProtocol.ts`: each terrain tile is analysed once (elevation, slope, aspect per pixel,
  `analyse`), online or from an offline pack. The danger layer (`whitelark-danger://`) matches each pixel against the
  forecast's problems with `matchingProblems` (core, `terrain.ts`), per forecast region.
- Map features are toggles in the view state (`layers`), with opacity sliders; views save the whole state and
  `complete()` gives new fields their default.
- The point card already says which forecast problems match the picked point.

## Proposal

1. **A filter is a list of rules, any of which may match** (at most 4). A rule: slope from–to (°), aspects (any of the
   8 sectors), height from–to (m, either end open). A pixel is highlighted when it matches any rule. One rule is
   enough for most uses; several are needed to copy a forecast with problems on different aspects or heights.
2. **A map feature of its own**, "Terrain filter", next to slope, aspect and danger: its own toggle (and hotkey E, for "exposure"; F and H are taken),
   pinnable to the rail, its own opacity slider. The danger layer stays as it is: the forecast's reading, not yours.
3. **Drawn in one colour**, the same everywhere (principle 3): a strong magenta that none of the slope, aspect or
   danger scales use, so it reads on top of any of them. Opacity as the user sets it. No colour per rule.
4. **The editor sits in the side panel** under the map features while the filter is on: per rule a compass rose of 8
   sectors to tap (like the forecast's), a two-handled slope slider (0–60°, steps of 1°, marks at 30/35/40/45) and a
   height range (two number fields with steps of 100 m). "+ Rule", remove, and **"From the forecast"**: the forecast
   at the map centre, one rule per problem (its aspects and height band, slopes 30–60°); shown only with avalanche
   insight on and a forecast there.
5. **Saved in views:** a new view field `terrainFilter: { rules }` (the toggle stays in `layers`), with an empty default
   in `complete()`.
6. **Offline and everywhere:** it only uses the terrain tiles, so it works from packs and in every region.
7. **Point card:** "Matches your terrain filter (rule 1)" next to the forecast matches, when the filter is on.
8. **The "i" helper** says: the terrain model is coarser than real slopes (a short steep roll or a narrow gully reads
   gentler than it is; online about 20–40 m, packs 10 m in Norway and about 6 m in Switzerland), so the highlight means
   "terrain to look at", never "safe outside it", and it is not an assessment of a slope (as `INSIGHT_NOTE`).

## Decisions (A–D confirmed 2026-12-11; E not taken)

- **A.** A separate map feature next to the danger layer (not replacing or editing it). "From the forecast" copies
  the forecast into the filter, after which the two are independent.
- **B.** Rules that any may match, at most 4 (not one rule only, not and/or logic).
- **C.** ~~One fixed highlight colour for all rules (magenta).~~ Changed by the user the same day: each rule has a
  name, its own colour (defaults magenta, violet, teal, black) and an on/off toggle.
- **D.** Not tied to avalanche insight: usable all year; only "From the forecast" needs it.
- **E.** ~~A built-in Powder view.~~ Not taken: no built-in view for now.

## Steps

1. Core: the rule type, `matchesFilter(cell, rules)` with tests (edges: sector borders, open height ends, flat ground).
2. Overlay: `whitelark-filter://` in `analysisProtocol.ts`, re-rendered when the rules change (a version in the URL, like
   danger); the layer, toggle, opacity and hotkey.
3. Editor in the side panel; "From the forecast".
4. View field, default in `complete()`.
5. Point card line; the "i" text; legend entry (a swatch and "your terrain filter").
6. Browser check online and from a pack; README, release note, this plan's status.

## Status

- 2026-12-11: plan written. A–D confirmed, E (a built-in Powder view) not taken. The user's view: the danger layer is
  a shortcut, the forecast's own filter; "From the forecast" turns it into rules to edit.
- 2026-12-11: built. Core: `TerrainRule`, `matchesRule`, `matchingRule`, `rulesFromProblems` with tests, one of them
  checking "From the forecast" against the danger layer's `matchingProblems` over 37 200 cells (same result up to 60°;
  the danger layer has no upper slope limit). Overlay `whitelark-filter://`, the toggle (E), opacity slider, legend entry,
  point card line, view field `terrainFilter` (default empty in `complete()`). The editor went into the map-layers
  menu under its toggle instead of the side panel: nearer the toggle. Turned on with no rules, it starts with one
  (30–60°, any aspect). Checked in the browser: the rose and height fields narrow the highlight (north, above 1 400 m),
  From the forecast gives Jotunheimen's two problems as two rules, a tapped steep east slope says "rule 1", and the
  Davos pack draws it with no network requests.
- 2026-12-11: names, colours and on/off per rule (the user's request, replacing decision C). `name`, `color`, `off`
  on `TerrainRule`; `ruleName` and `ruleColor` give the defaults; a rule that is off never matches. The overlay
  paints each pixel in the first matching rule's colour. "From the forecast" names rules after the problems (merged
  rules get both names). Legend and point card show name and colour. Checked in the browser: rename, recolour, turn
  off, and the forecast's names.
- 2026-12-11: from the user's review: the eye icon instead of a checkbox; a choice where rules overlap (view field
  `filterMix`: the top rule's colour, default, or the colours mixed; shown with two or more rules on); the legend as a
  bar of colour boxes in the scale bar's layout (no names; on hover and in the details); slope and height as a
  number at each end plus a two-handled slider between (`RangeField`; height slider 0–4 500 m in 50 m steps, an end
  at its limit means open). The rose moved to its own row under the ranges, so the sliders get the full width.
  Checked in the browser: drag, typed value, mix (magenta and green gave grey-brown where both match), the eye.
