# Plan: avalanche insight

Skiers can hardly get enough avalanche information; trail runners in summer need none of it. One setting turns every
avalanche feature on or off. With it on, observations move from a long list in the side panel to where they matter:
the nearest, most recent ones on the point and route cards, each opening its own card. Snow profiles and stability
tests, written by professionals for professionals, are decoded into plain language.

Sources: NVE _Felthåndbok for snø- og skredobservasjoner_ (2025), and 300 recent Regobs registrations (Dec 2026),
which show what the data really looks like.

## Status (2026-12-08)

Done, steps 1–7: the switch and its gate, the domain model and parsers, the Regobs mapping, nearby observations on
the point and route cards, the observation card, the decoder and the profile graph (with IACS grain symbols). The
bundle was not split: details add ~15 KB gzipped to the core part (measured below), so they stay in it. Step 8 is
done for the README, AGENTS.md and the release notes (0.11).

Open:

- Highlight the selected observation on the map (and fly to it from the card).
- Check the observation card at phone width.
- Wet snow and glide (the handbook's other tables), after the MVP.
- Adapters for other countries' observations (the core parsers are source-neutral).

## What the data looks like

Regobs (`api.regobs.no/v5/Search`) gives a snow profile as structured fields, not just notation:

- **Layers** (`SnowProfile2.StratProfile.Layers`), top down: `DepthTop` and `Thickness` in **metres**,
  `GrainFormPrimaryTName` (`RG`, `MFcr`, `FC`, `FCxr`, `DF`, `PP`, `SH`, `RGxf`, `FCsf`, `IF`, `DH`…; sometimes a class,
  sometimes a subclass), `GrainSizeAvg`/`GrainSizeAvgMax` (×100 = mm: 0.005 is 0.5 mm, not metres), `HardnessTName` and `HardnessBottomTName`,
  `WetnessTName`, `CriticalLayerTName` (`Hele laget` = whole layer, `Øvre del` = upper part), comment.
- **Temperatures** (`SnowTemp.Layers`: depth in metres, °C), **densities** (`SnowDensity`), `IsProfileToGround`,
  `Exposition` (degrees), `SlopeAngle`, `TotalDepth` (metres).
- **Tests** (`CompressionTest[]`): `PropagationName` (`ECTP`, `ECTN`, `ECTX`, `ECTPV`, `LBT`, `CTM`, `Not given`),
  `TapsFracture`, `TapsFullPropagation`, `FractureDepth` (metres), `ComprTestFractureName` (`Q1`–`Q3`,
  `Resistant planar (RP)`, `Sudden collapse (SC)`, `Sudden planar (SP)`, `Non-planar break (BRK)`,
  `Not  specified`), `PstX`/`PstY`, `RbRelease`, `StabilityEvalName` (`Good`/`Medium`/`Poor`, the observer's own),
  `IncludeInSnowProfile`, comment.
- **The same test as notation**, in `Summaries`: `ECTP21@100cm(Q2)`, `ECTPV@48cm`, `ECTX`, `LBT@18cm(SC)`,
  `CTM11@0cm(Q2)`, `LBT(Q3)`.

The values are messier than the handbook:

- hardness like `" F-4F"` (leading space), `4F-1F`, `P-K`, `K-I`, `P+`, `4F-`;
- wetness ranges like `D-M`, `M-W`, `W-V`;
- "Not given" or "Not specified" in place of nothing.

LBT (_lille blokktest_, small block test) is the most common test.

The other parts of an observation are just as structured:

- **Danger signs** (`DangerObs`): a sign and a comment.
- **Avalanche activity** (`AvalancheActivityObs2`): number, type, size, trigger, aspects, height and time window.
- **A single avalanche** (`AvalancheObs`): start and stop points, heights, aspect, trigger and size.
- **Assessment** (`AvalancheEvaluation3`): danger level, whether the forecast was right, and a comment.
- **Problem** (`AvalancheEvalProblem2`): cause, depth, trigger, extent and size, aspects (an 8-bit string), heights,
  and the four "lemons" attributes: light, thin, soft, crystal.
- **Weather**: precipitation, wind, temperature and cloud.
- **Snow surface**: surface type, drift, wetness, new snow and ski conditions.
- **Photos** (`Attachments`): URLs in several sizes, with copyright.

## Principles

- **The domain model is ours, not Regobs'.** It follows the international standard (IACS 2009 classification, CAA/
  CAAML notation for tests) so SLF, SnowPilot or avalanche.org data can map onto it later. CAAML v6 `snowProfile` is
  the yardstick: every field we add should have a CAAML counterpart.
- **Parsing is shared, adapters are thin.** Notation and code parsing lives in core and doesn't know where the text
  came from. An adapter prefers structured fields and falls back to the notation string. Nothing throws: what
  doesn't parse is kept raw and shown as is.
- **Decoding is a separate layer from parsing.** Parsing turns `ECTP12@85cmQ1` into data; decoding turns that data
  into "a crack spread across the whole column after 12 light taps, 85 cm down: very poor stability". The decoded
  text sits next to the original notation, never replaces it.
- **Never pretend to assess.** The plain-language text explains what a professional recorded and what the handbook
  says it usually means. It is not a verdict on the slope.
- **Depth means distance from the surface,** in cm, as in the handbook's test notation. The profile carries its total
  depth, so height above the ground (how profiles are drawn) can be worked out from it.

## Phase 1: the setting

- `avalanche: boolean` in the **view state** (`views.ts`), not in device prefs: an activity is a saved view. Built-in
  views bake it in (Touring on; a new _Trail running_ view off), and a view the user saves keeps it along with its
  layers.
- **Seasonal default:** on from November to May, off from June to October, for the default state and for older saved
  views without the field.
- **Where:** a single switch under Settings → Appearance, "Avalanche insight", with a short explanation (forecast,
  danger on slopes, observations and snow profiles).
- **One gate.** An `AVALANCHE_FEATURES` list in `ui/symbols.tsx` (`danger`, `observations`, `regions`). The layers in
  effect are the view's layers AND the switch, so a view's own toggles survive the switch being off.
- **What it hides when off:**
  - the danger, observations and regions layers and their rail, layer-panel and legend entries;
  - the hotkeys D, O and R;
  - the forecast section in the side panel;
  - the forecast block ("danger here") on the point card and the avalanche problems on the route card;
  - the observation card.
- Slope angle and aspect stay: steepness matters on foot too.
- **Data still loads** (the core bundle is small), so turning the switch back on is instant.

## Phase 2: domain model (`packages/core/src/snowpack.ts`, `observation.ts`)

```ts
// Grain form: IACS class and subclass (MFcr, FCxr…); unknown codes kept raw.
type GrainClass = 'PP' | 'MM' | 'DF' | 'RG' | 'FC' | 'DH' | 'SH' | 'MF' | 'IF';
type GrainForm = { cls: GrainClass; sub?: string; raw: string };

// Hand hardness: F, 4F, 1F, P, K, I with − / + ; `index` orders them (F− = 1 … I = 18) for charts and comparison.
type Hardness = { base: 'F' | '4F' | '1F' | 'P' | 'K' | 'I'; mod: -1 | 0 | 1; index: number };
type Wetness = 'D' | 'M' | 'W' | 'V' | 'S';
type Range<T> = { from: T; to?: T }; // "4F-1F", "D-M"; top to bottom of the layer for hardness

type SnowLayer = {
  topCm: number;
  thicknessCm: number; // depth of the layer's top below the surface
  grain?: GrainForm;
  grain2?: GrainForm;
  grainSizeMm?: { avg: number; max?: number };
  hardness?: Range<Hardness>;
  wetness?: Range<Wetness>;
  critical?: 'whole' | 'upper' | 'lower'; // the observer marked it as the critical layer
  comment?: string;
};

type FractureCharacter = { quality?: 'Q1' | 'Q2' | 'Q3'; type?: 'SP' | 'SC' | 'PC' | 'RP' | 'BRK' };

type StabilityTest = {
  raw?: string;
  depthCm?: number;
  fracture?: FractureCharacter;
  observerRating?: 'good' | 'medium' | 'poor';
  comment?: string;
} & (
  | { kind: 'ECT'; result: 'PV' | 'P' | 'N' | 'X'; taps?: number; tapsPropagation?: number }
  | { kind: 'CT'; load: 'V' | 'E' | 'M' | 'H' | 'N'; taps?: number }
  | { kind: 'PST'; cutCm: number; columnCm: number; result: 'End' | 'Arr' | 'SF' }
  | { kind: 'RB'; score: 1 | 2 | 3 | 4 | 5 | 6 | 7; release?: 'wB' | 'pB' | 'eB' }
  | { kind: 'LBT' } // small block test: finds the layer, no score
  | { kind: 'ST'; load: 'V' | 'E' | 'M' | 'H' | 'N' } // shovel shear, e.g. STM55cmQ1
  | { kind: 'unknown' }
);

type SnowProfile = {
  totalCm?: number;
  toGround: boolean;
  aspectDeg?: number;
  slopeDeg?: number;
  layers: SnowLayer[]; // top down
  temperatures: { depthCm: number; c: number }[];
  densities: { topCm: number; thicknessCm: number; kgm3: number }[];
  tests: StabilityTest[];
  comment?: string;
};
```

`Observation` keeps its list fields (`id`, `time`, `position`, `kinds`, `title`) and gets optional structured parts.
Each part has `comment?`, and `raw`-or-label fallbacks wherever a code may not parse.

- `dangerSigns: { sign: string; comment?: string }[]`
- `activity: { count: string; type?: string; size?: number; trigger?: string; aspects: Aspect[]; elevation?: ElevationBand; from: string; to: string }[]`
- `avalanches: { time: string; start?: LatLon; stop?: LatLon; startM?: number; stopM?: number; aspect?: Aspect; type?: string; trigger?: string; size?: number }[]`
- `assessment: { danger?: number; forecastRight?: boolean; comment?: string }`
- `problems: (AvalancheProblem & { lemons: { light?: boolean; thin?: boolean; soft?: boolean; crystal?: boolean }; depth?: string })[]`
- `weather: { precipitation?: string; windMs?: number; windFromDeg?: number; airC?: number; cloudPct?: number }`
- `surface: { type?: string; drift?: string; wetness?: Wetness; newSnowCm?: number; skiing?: string }`
- `profile?: SnowProfile`, `tests: StabilityTest[]` (tests not tied to a profile)
- `photos: { thumb: string; large: string; credit?: string; caption?: string }[]`

`summary` stays for sources with no structured parts. Labels from the source (in English via `LangKey 2`) are kept as
they come; the model fixes structure, not vocabulary. Problem types get the same slugs as the forecast's
`AvalancheProblem.type`.

## Phase 3: parsing (`packages/core/src/snowNotation.ts`), source-neutral

Each parser returns `{ value, warnings }` and is tolerant of spacing, case, brackets, a missing `@` or `cm`, and a
stray leading space.

- **Hardness:** `parseHardness('4F-1F' | ' F-4F' | 'P+' | 'K-I')` gives a `Range<Hardness>`. A trailing `-` is a
  minus modifier unless another code follows it. The handbook's `F, 4F, 1F, P, K, I` with `+` and `−`.
- **Wetness:** `parseWetness('D-M')`.
- **Grain form:** `parseGrain('MFcr' | 'FCxr' | 'RG')`, with a dictionary of all IACS classes and subclasses from
  the handbook (pp. 15–19): codes, English and Norwegian names, and short descriptions.
- **Fracture character:** `parseFracture('Q1' | '(SC)' | 'Resistant planar (RP)' | 'Not  specified')`.
- **Tests:** `parseTest(s)` reads:
  - ECT: `ECTPV`, `ECTP12@85cmQ1`, `ECTP21@100cm(Q2)`, `ECTN21@55cmQ3`, `ECTX`;
  - CT: `CTV`, `CTE5@30cm`, `CTM12@85cmQ1`, `CTH25@…`, `CTN`;
  - PST: `PST 25/100 END 74`, `PST 45/100 (End)`, `PST 30/100 Arr 60`, `SF`;
  - RB: `RB3`, `RB2 (wB)`, `RB4-5`;
  - small block test: `LBT@27cm(Q2)`, `LBT(Q3)`;
  - shovel shear: `STM55cmQ1`;
  - anything else becomes `{ kind: 'unknown', raw }`.
- **Units:** helpers for metres to cm, since Regobs gives depths in metres.

The Regobs adapter (`packages/adapters/src/norway/regobs.ts`) maps the structured fields to the model through these parsers.
It uses `PropagationName`, `TapsFracture`, `FractureDepth` and `ComprTestFractureName`, cross-checks against the
summary notation, and falls back to `parseTest(summary)` when the structured fields are "Not given". It maps every
other registration part as well. Observer nicknames are kept as today; no other personal data.

## Phase 4: decoding to plain language (`packages/core/src/snowInsight.ts`)

Pure functions, one wording table, in English. The app never translates free text: an observer's comment in
Norwegian stays in Norwegian. Only codes and fixed labels are put into words; an adapter may map a source's own
fixed keywords (like `Hele laget`) to the model's values.

- **Layer.** Example: "Hard wind-packed snow (pencil), dry, 20 cm thick".
  - Hardness in words: F very soft (fist), 4F soft (four fingers), 1F medium (one finger), P hard (pencil),
    K very hard (knife), I ice.
  - Grain names from the dictionary, marking the persistent weak layer grains: FC, DH, SH and FCxr/DHxr/SHxr while
    they round.
  - Wetness in words: dry, moist, wet, very wet, slush.
- **Test.** What was done, what happened, how deep, and what that usually means. Uses the handbook's dry-snow
  stability classes (p. 8):

  | Stability | ECT                  | RB                     |
  | --------- | -------------------- | ---------------------- |
  | Very poor | ECTPV, ECTP < 14     | RB1 (wB, pR), RB2 (wB) |
  | Poor      | ECTP 14–22           | RB2 (pR), RB3 (wB)     |
  | Moderate  | ECTP > 22, ECTN ≤ 10 | RB3 (pR), RB4–5 (wB)   |
  | Good      | ECTN > 10, ECTX      | RB4–5 (pR), RB6–7      |
  - The handbook says what matters most in an ECT is whether the crack spreads (P), not the tap count. The wording
    leads with that.
  - Fracture character: Q1/SP/SC are "clean and sudden: a crack can spread easily"; Q2/RP are "smooth but needs
    more force"; Q3/BRK are "rough: unlikely to spread".
  - CT and ST loads: V on cutting, E light taps from the wrist, M from the elbow, H with the whole arm, N no break.
  - PST: End means the crack ran the whole column.
  - Wet snow: tests "work poorly" there (handbook p. 7), so the wording says so when the layer is wet.
- **Profile.** A headline and flags.
  - Find the weak layers: persistent grains, a layer the observer marked critical, or the layer a test broke in.
  - For each, count the handbook's small-block-test questions (p. 36), the "lemons":
    - did it break easily and cleanly;
    - is it thin (< 3 cm);
    - is the slab above it soft;
    - are its crystals large and recognisable;
    - is it shallow (< 1 m).
  - Regobs' own lemon fields (light, thin, soft, crystal) feed the same flags when the observer filled them in.
  - Headline example: "Weak layer of faceted crystals 45 cm down; a crack spread across the test column (very poor
    stability)".
  - Also notes "profile to the ground", the temperature gradient (cold surface over warm ground means facets can
    keep growing), and the wet layers.
- **MVP is dry snow only.** The handbook's wet-snow and glide tables (pp. 6–7) come later.
- Every decoded line carries the source notation for experts, and a footnote: "What the observer recorded, as the
  handbook reads it. Not an assessment of this slope."

## Phase 5: observations on the cards

- **Side panel.** Drop the _Observations, 7 days_ list. The forecast section keeps the regional overview (danger,
  summary, problems).
- **Finding the nearest.** `nearbyObservations(obs, target, now, opts)` in core. The target is a point, or a route as
  a polyline: distance to the nearest segment, plus where along the route.
  - Keep observations within R (10 km from a point, 5 km from a route) and the last 7 days.
  - Rank by `distance / R + age / 7 days`, so a fresh one a bit further away beats an old one next door.
  - Top 5, with a "more" link.
- **Card rows.** The kind symbols (dots in the observation colours), distance ("3.2 km"; for a route, "near km 7.4"),
  age ("6 h ago"), elevation and its difference from the point ("+250 m"), and a profile mark if it has one.
- **The point card** shows them below the forecast block. **The route card** shows them below the stats, with a mark
  on the route profile where each one is nearest.

## Phase 6: the observation card

A new side-panel card, like the point and route cards: back goes to the card you came from, and the map highlights
the observation. It replaces today's modal. Tapping an observation marker on the map opens it as well.

- **Header:** place, time (and age), elevation, observer, a link to Regobs. Then the kind symbols.
- **Sections,** only those with data:
  - danger signs (symbols);
  - avalanche activity, and the avalanches with their start and stop on the map;
  - the observer's problems (aspect rose, elevation band, lemons as symbols);
  - the assessment (danger level, whether the forecast was right);
  - weather and surface;
  - photos (thumbnails; tap for large; credit shown);
  - snow profile.
- **The snow profile as a graph,** following "graphs over tables":
  - depth (or height above the ground) runs down the side;
  - layers are horizontal bars whose width is their hardness (F narrow … I full width), the classic hardness profile;
  - each layer is coloured by its grain class in the IACS colours, with an absolute scale and legend entry;
  - persistent weak layers are hatched, wet layers marked;
  - the temperature curve is drawn over the bars;
  - each test sits at its depth as a symbol with its stability class as a colour;
  - tap a layer or a test to get its plain-language line.
- **Below the graph:** the decoded headline and flags, then the tests as "notation → plain language" rows.

## Phase 7: data, bundle, offline

- Ingest keeps 7 days. Structured parts make observations bigger. In the 300-registration sample about a third had a
  profile, which comes to roughly 2–5 KB each in JSON.
- **Measured (December 2026):** 40 observations over 7 days, 24 with a profile, made the core bundle grow from 14 to
  29 KB gzipped. Details stay in `core` for now; split them into their own part when areas or the time window grow.
- Later, if needed, split the bundle: list fields stay in `core`, details go to a new `observations` part. It stays optional like the
  other parts, and is included in offline packs. Photos are only links; offline shows "photo not available offline".
- Wider areas and other countries later: another `ObservationSource` adapter that produces the same model.

## Phase 8: tests and checks

- Use `node:test` with `--experimental-strip-types` in core and adapters: no new dependencies, matching how the
  scratch checks already run.
- **Parser tables:** every notation and code seen in the sample (the messy ones above), plus the handbook's examples.
  Each should round-trip or end as `unknown` with its `raw` kept.
- **Decoder tables:** the stability classes at their edges (ECTP13, 14, 22, 23; ECTN10, 11; RB with wB and pR).
- **Adapter fixtures:** a few real Regobs registrations saved as JSON, with observer names removed. Snapshot-test the
  mapped observations.
- **In the browser:**
  - setting off: no avalanche UI anywhere, saved views unchanged;
  - nearest lists on point and route cards;
  - observation card with a full profile;
  - narrow and phone width.

## Order and size

| Step | What                                                                       | Rough size   |
| ---- | -------------------------------------------------------------------------- | ------------ |
| 1    | Setting and gate (phase 1)                                                 | small        |
| 2    | Domain model, parsers and their tests (phases 2–3)                         | medium       |
| 3    | Regobs adapter mapping, bundle split, ingest (phases 3, 7)                 | medium       |
| 4    | Nearby observations on point and route cards, side panel trimmed (phase 5) | small–medium |
| 5    | Observation card without the profile (phase 6)                             | medium       |
| 6    | Decoder (phase 4)                                                          | medium       |
| 7    | Snow profile graph and decoded profile (phase 6)                           | medium–large |
| 8    | Docs, release notes, roadmap                                               | small        |

Steps 1, 2 and 4 don't depend on each other. Step 3 needs 2. Steps 5–7 need 3, and 7 needs 6.

## Decisions

- **The switch:** one, under Appearance, kept in the view state. Activities are saved views; built-in views bake in
  their configuration.
- **Seasonal default:** on from November to May.
- **No translation of free text.** Adapters may map fixed keywords.
- **Wet snow and glide:** after the MVP.
