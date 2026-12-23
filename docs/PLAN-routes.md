# Plan: a library of ready-made routes

Status: all decisions confirmed 2026-12-23. Steps 1 to 4 built, and more sources added.

Routes made by others (alpine clubs, mapping agencies, communities) shown on the map. Tap one and it opens as a route
in the app, with its profile, timing, weather and GPX export, like one you drew. Switzerland and Norway first, fetched
live from their official services. It replaces the sketch "Route library (later)" in `docs/ROADMAP.md`.

## What there is today

- A route is `{ id, name, points, pace }` (`packages/core/src/route.ts`), drawn by tapping or imported from GPX, and
  kept in `localStorage` (`apps/app/src/route/store.ts`). It has no activity, season, difficulty, source or licence.
- swisstopo's ski and snowshoe routes show only as a picture over the swisstopo winter map. They can't be tapped.
- Place search already asks official live services through the Worker (`docs/PLAN-search.md`). Routes can work the
  same way.

## The sources (tried live 2026-12-23)

| Source                                          | What                                                                                              | Licence                                                                   | Live service                             | Now                  |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ---------------------------------------- | -------------------- |
| **swisstopo with the Swiss Alpine Club (SAC)**  | Ski routes and snowshoe routes, in Switzerland and just over the border                           | swisstopo's open data terms: free use, also commercial; name the source   | geo.admin.ch `identify`, GeoJSON         | **Step 2**           |
| **Kartverket, Turrutebasen**                    | Marked trails and ski tracks in Norway, DNT's among them; also cycling and other                  | CC BY 4.0                                                                 | WFS, GML only                            | **Step 3**           |
| **SwitzerlandMobility**                         | Switzerland's signposted hiking, cycling and mountain bike routes, by stage, with name and number | opendata.swiss: free use, name the source                                 | geo.admin.ch, as above                   | **Built**            |
| **South Tyrol** (Province of Bolzano)           | 4610 hiking trails by number; official mountain bike routes with grade and link                   | CC0                                                                       | WFS, GeoJSON                             | **Built**            |
| **Tirol**, published by the Province of Bolzano | 1085 cycle and mountain bike routes, most with text, climb and time                               | CC0                                                                       | WFS, GeoJSON                             | **Built**            |
| **Camptocamp**                                  | About 15 700 ski tours in a box round the Alps, 369 round Norway                                  | CC BY-SA 3.0 (lines also ODbL); trip reports are CC BY-NC-ND and not used | JSON API                                 | Later: write to them |
| **OpenStreetMap** (`piste:type=skitour`)        | Ski tours; best in Austria (1850 lines, 392 routes)                                               | ODbL                                                                      | Overpass; not meant to sit behind an app | Later                |
| **UT.no** (DNT)                                 | 16 008 trip suggestions, 1400 DNT routes                                                          | Contributors' content CC BY-NC 4.0; the rest reserved                     | Only the site's own, undocumented        | Ask DNT (below)      |

What the tries showed:

- **Both are fast enough to ask live.** One map square at zoom 11 (about 13 km wide in Switzerland, 9 km in
  Jotunheimen) took 0.1–0.5 s:

  | Square                   | Answer                        | Size   | Compressed |
  | ------------------------ | ----------------------------- | ------ | ---------- |
  | Davos, ski routes        | 127 routes                    | 426 kB | 76 kB      |
  | Jotunheimen, foot trails | 20 pieces of 11 route numbers | 110 kB | 26 kB      |
  | Jotunheimen, ski tracks  | 10 pieces of 7 route numbers  | 41 kB  | 9 kB       |

- **Switzerland gives at most 200 routes an answer.** The zoom 10 square at Davos hit that limit, zoom 11 did not. The
  adapter must ask for the next page (`offset`) when it gets 200.
- **Swiss routes come back whole**, also where the square cuts them (four compared with the route asked for by id).
- **Many Swiss lines carry no information.** 38 of 70 near Davos are "No route information available": no name, grade
  or link. The others have a name, target and its height, grade, time up, metres up and down, and a link to the SAC.
- **Real routes join well** (`joinParts`, 747 routes from four places in Switzerland and one in Jotunheimen). All 443
  Swiss lines without information and 228 of the 242 named ones are one plain line; the other 14 have branches, and none
  has a gap. In Norway 53 of 62 route numbers join whole, 3 branch and 6 have gaps. How close ends must lie (1, 5 or
  15 m) made no difference.
- **Norway gives pieces, not routes.** A piece can belong to several routes. Pieces of one route share a number
  (`jot12`) and can be asked for by that number. `jot12`'s 14 pieces in one box
  join into one line with two ends.
- **Norway's metadata is thin.** The number, who looks after it, whether it is marked and whether a ski track is
  groomed are usually there. Season and grade were empty in the records read, and most ski tracks near Jotunheimen
  are named "Ukjent" (unknown).
- **Norway's data are trails, not summit tours.** We found no open official set of Norwegian summit ski tours.
  Camptocamp is the best open one so far: 156 of its 369 have a line.

### UT.no

The list at `ut.no/utforsker/norge/turforslag` comes from a GraphQL service at `ut.no/api/graphql`, on the site's own
address, and each trip's page carries its details as JSON. DNT's old open API, Nasjonal Turbase, is gone
(`api.nasjonalturbase.no` answers 404). So the data could technically be read, but we don't:

- The service is the site's own: undocumented, and it can change with any release.
- The terms say content is for personal use. Contributors' content is CC BY-NC, and the rest is reserved. A hosted
  Whitelark paid for by sponsors, and others hosting it for whatever they like, don't fit safely under that.
- `robots.txt` asks robots to stay away from the GPX files and the maps.

**The way in is to ask DNT** (post@ut.no): may an open-source, free app show the trips' lines, name and grade, with
credit and a link to UT.no for the rest? DNT's marked routes are in Turrutebasen already, openly.

Their fields are a good check on ours: activities (one of them the main one), season as a list of months, grade,
duration, distance, metres up and down, direction (there and back, round trip, one way), and a field `kast`, which
looks like the avalanche terrain class.

## How it works for the user

- A **Routes** layer. Lines load and show from zoom 11 (so a view never asks for many squares), one style per activity. Zoomed out, a short hint says to zoom in.
- **Filters:** activity and season. The view sets them, so a ski view shows ski tours and a hiking view trails.
- **Tap a line:** a card with name, activity, season, grade (in the source's own scale, explained), length, metres up
  and down, credit, and a link to the source. Where several lines meet, the card lists them.
- **Export GPX** on the card: the source's whole line with its credit, for every route, without saving a copy. Side
  branches and parts across a gap go in a second track.
- **One card for every route:** a tapped line opens as the active route, with profile, timing and weather along it.
  Nothing is saved until you choose to; saving, or editing, makes a copy of your own, which keeps the credit.
- A route is information, not advice. The card says that it is a line on a map, and that conditions decide.

## One type for every source

New in `packages/core/src/routeLibrary.ts`: pure, no field names from upstream.

```ts
/** What you do on it. A route may suit several; the first is the main one. */
export type Activity =
  | 'ski-tour' //   on skins, off the tracks
  | 'ski-track' //  marked or groomed cross-country
  | 'snowshoe'
  | 'hike'
  | 'run'
  | 'bike'
  | 'paddle'
  | 'climb'
  | 'other';

export type RouteMeta = {
  activities: Activity[];
  /** Months it is meant for, 1–12, only where the source (or the user) says so. */
  months?: number[];
  /** The source's own grade, never converted. The scale's name and what it means come from the adapter: core knows no
   *  source's scale. */
  grade?: { value: string; scale: string; about?: string };
  shape?: 'one-way' | 'there-and-back' | 'loop';
  marked?: boolean;
  groomed?: boolean;
  target?: { name: string; elevation?: number };
  /** What the source says. The app works out its own from the terrain. */
  stated?: { ascent?: number; descent?: number; upHours?: number; downHours?: number };
  description?: string;
};

/** Where a route comes from, and what may be done with it. */
export type RouteCredit = {
  /** The source registry's id, or 'user' for one a person made. */
  source: string;
  /** Its id there, to ask for it again. */
  sourceId?: string;
  author?: string;
  licence: string;
  attribution: string;
  /** The page about this route. */
  url?: string;
};

export type LibraryRoute = {
  /** `<source>:<id there>`. */
  id: string;
  /** Absent when the source has none ("Ukjent", "No route information available"): the app says "Unnamed route". */
  name?: string;
  /** In parts, as the source gives it; joinParts() makes the line to follow. */
  lines: LatLon[][];
  /** Asked for by box, these are only the parts near it: `byId` has them all. */
  partial?: true;
  meta: RouteMeta;
  credit: RouteCredit;
};
```

The user's own `Route` gets two optional fields, `meta?: RouteMeta` and `from?: RouteCredit`. Old saved routes load
unchanged. It also gives drawn and imported routes an activity and a season, which sharing needs later.

- **Season from the activity** where the source is silent: ski tours, ski tracks and snowshoeing December to May;
  hiking, running, cycling and paddling June to October. The card says "usual season" then, not "season". These months
  are a guess for the filter, never a statement that a route is open or safe.
- **`joinParts`** makes the line to follow. Plain lines, loops and loops with a way in are followed whole. With branches,
  the line runs between the two ends farthest apart, and the branches are still drawn. If a real gap remains, we don't
  bridge it: the card says that the line has gaps, and opens the longest part.

## Where it runs

- **Port** `RouteSource` in core, `routes` in the source registry's `Port` list, and one adapter each:
  `switzerland/routes.ts` and `norway/turrutebasen.ts`.

  ```ts
  export interface RouteSource {
    readonly id: string;
    /** Every route that touches the box. */
    inBox(q: { box: BBox; signal?: AbortSignal }): Promise<LibraryRoute[]>;
    /** One whole route (Norway: every piece of its number). */
    byId(q: { id: string; signal?: AbortSignal }): Promise<LibraryRoute | undefined>;
  }
  ```

- **Through the Worker**, as place search does: `/api/routes/<source>/11/<x>/<y>` and
  `/api/routes/<source>/route/<id>`. Both services allow calls straight from the browser, but the Worker turns 426 kB
  or GML into small JSON, shares its cache between users, sends a User-Agent with a contact, and keeps one address in
  the app if we later build the data ourselves.
- **Fixed squares** at zoom 11, so that everyone asks for the same ones and the cache works. Cached for a day, 5 minutes
  when a source failed. The app joins squares by the route's id and asks for a few at a time.
- **Lines for the map are simplified** to about 10 m; opening a route asks for the whole line by its id.
- **Building it ahead later** changes only what stands behind these addresses. The reasons to do so would be offline
  packs, showing routes zoomed out, searching by name, or a service that is slow or down. swisstopo's files are 20 MB
  and 5 MB, and Turrutebasen has a download too.
- **Offline:** routes you saved work, since they are your own copies. The layer does not: it shows what the app already
  has and says that the rest needs a connection. In pack mode nothing is asked for.

## How it is drawn

MapLibre's own line layers, so WebGL, in the map we have: no second canvas and no HTML over the map.

- **One GeoJSON source** for all library routes, cut into tiles by MapLibre in its own worker. New squares are added to
  it with `updateData` (only what is new), not by sending everything again.
- **Turning on and off sends no data.** Each activity has its own line layer on that source, and its `line-opacity` goes
  to 0 or back with MapLibre's transition: a value on the graphics card, so nothing is computed again. When the fade is
  over the layer's `visibility` goes to `none`, and it costs nothing. (An opacity read from each route's data would not
  fade, which is why each activity has a layer.)
- **Through `sync` in `MapView.tsx`**, as every layer: the view state (`ViewState`) says what is on, `sync` compares keys
  and touches only what changed. The routes themselves never go through React state that redraws with the time slider.
- **Squares in the app's query client** (`data/query.ts`), a query each: shared, kept in memory, asked for once. They are
  fetched only while the layer is on and the map is close enough, after the map has come to rest.
- **The tapped route** is marked with feature state, not with new data.
- **Under the user's own route**, points and names; over the base map and the terrain layers.
- **Measured** in step 2 (2026-12-23, on the maintainer's Mac, not a phone), a phone-sized window over Davos in 3D with 122
  lines drawn: a frame takes 5.5 ms with the layer on and 5.3 ms with it off, 6.3 ms during a fade. Turning an activity
  off and on, and ten steps of the time slider, send the map no route data and ask the Worker for nothing.
- **Fades over 3D terrain** need help: MapLibre 6.21 keeps draped lines in textures and doesn't draw them again for the
  frames of a transition, so a fade stayed at its first frame. While one runs, a feature state is set each frame, which
  counts as a change (`redrape` in `map/libraryRoutes.ts`).

## Decisions

1. **Live first, no store of our own** (the maintainer, 2026-12-23). Confirmed.
2. **Switzerland and Norway first** (the maintainer, 2026-12-23). Confirmed.
3. **Tapping opens a normal route; the layer can be turned off and belongs to views** (the maintainer, 2026-12-23).
   Confirmed.
4. **Metadata for activity and season on every route, drawn ones too** (the maintainer, 2026-12-23). Confirmed; the
   fields above are the proposal.
5. **Through the Worker, not straight from the app** (2026-12-23). Confirmed.
6. **Swiss lines without information** are drawn thinner, since they are real variants on the official map, and open as
   "Unnamed route" (2026-12-23). Confirmed.
7. **On at the start** in the built-in Touring view, with ski tours and snowshoeing, and in Trail running with trails;
   off in the others (2026-12-23). Confirmed.
8. **UT.no:** we don't read their service; the maintainer asks DNT (2026-12-23). Confirmed.
9. **An overlay of line data, not tiles** (2026-12-23). Confirmed. See "How it is drawn".
10. **One Routes button, and a switch per activity** under it, saved in the view. The user's own routes are apart from it
    and never hidden by it (2026-12-23). Confirmed.
11. **A smooth fade** when routes, or one activity, are turned on or off (2026-12-23). Confirmed.

## Steps

Each one can ship alone, is checked in the browser, and has its release note.

1. **Core:** the types, `joinParts`, months from activity, the port, `meta` and `from` on `Route` (GPX export writes
   the credit). Tests: joining parts in any order and direction, branches, a gap, a loop. The registry's `routes` port
   comes with the first adapter, in step 2.
2. **Switzerland, end to end:** the adapter with saved answers (a graded route, one without information, a snowshoe
   route, a full page of 200), the Worker's `routes.ts`, the layer with its button, the
   activity switches and the fade, the card, open as route. Checked at Davos and on the
   Italian border. A route with branches says so on its card
   (of "Rundtour von Täsch" the line holds 54 %).
3. **Norway:** the GML adapter (foot trails and ski tracks), pieces grouped by route number (654 pieces in the
   Jotunheimen box have a blank one: they are not one route, and must stay apart), the whole route by its
   number. A piece in several routes belongs to each of them. Checked in Jotunheimen and Hemsedal. The built-in Trail
   running view turns its hikes on.
4. **The season filter**, saved in the view. (The activities are, from step 2, with defaults in `complete()`.)
5. **The swisstopo winter map:** its picture of ski routes goes when ours is on, so that no route is drawn twice.
6. **Docs:** the READMEs of the app, the adapters and the Worker, and `docs/ROADMAP.md`.

## Improvements to routes in general

Collected here; the maintainer wants to go through them in this round. Known gaps from the roadmap: no snapping to
trails, no separate pace on flat ground or on foot. New ones:

- Edit a route's activity and season, and let the activity choose the pace (Munter's method has one for walking).
- A list with search and filters: chips don't hold many routes.
- Imported and ready-made lines are cut to at most 300 points, which is coarse for a long one: Innradweg Tirol (217 km)
  comes out at 1824 m of climb, where the source says 560 m.
- Waypoints and descriptions in a GPX file are dropped.

## Later: routes shared by users

The maintainer's aim: users upload routes publicly for others to use. Not in this plan, but the types are made for it: a
shared route is a `LibraryRoute` with source `user`, an author and a licence, served from our own store behind the same
addresses. It needs a plan of its own, for:

- **Accounts** ("Accounts and device sync" in the roadmap) and somewhere to store routes: the first data only we have.
- **A licence chosen at upload.** An open one (CC BY 4.0 or CC0) keeps the library free. Routes copied from closed
  sources must not come in.
- **Safety and moderation:** reporting, taking down, who answers, and avalanche terrain in particular.
- **Privacy:** recorded tracks start at people's homes. Leave out times, and offer to trim the ends.
- **Closed areas:** wildlife zones and seasonal bans. swisstopo's routes are checked for this; a user's are not.
- **Self-hosting:** whether each stack has its own library or they can share.

## Status

- 2026-12-23: all routes open in one card, points can be moved, put in between and removed one by one, with a real Undo,
  and the phone's sheet has one header. Bugs found by switching between routes, now fixed: a route could keep the
  distance, climb and time of the one open before it (its profile was stored under the new route's key); the open line
  took the taps meant for another route beside it; a slow route could take over the card of one opened after it; two
  open tabs undid each other's saved routes.
- 2026-12-23: step 4 built, the season filter: any, winter (December to April) or summer (June to October), saved in the
  view (`routeSeason`). A route is in a season when some of its months are, the source's or else the usual ones
  (`inSeason` in core). A change fades the old season out and the new one in.
- 2026-12-23: seven more sources, all live. `switzerland/mobility.ts` (three), `italy/bolzanoroutes.ts` (South Tyrol two,
  Tirol one) and Norway's cycle routes in `norway/trails.ts`. Mountain biking is an activity of its own (`mtb`). Found on
  the way:
  - **Tirol's closed routes are left out** (40 of 1085 say `gesperrt`): bikes may ride only the open ones.
  - **A pace for bikes:** Munter's method has none. The 65 routes in two squares of Tirol with a climb and time give a
    middle of 8.2 units an hour, so mountain bikes get 8 up. The rest are our guesses, to be changed on the route card.
  - **Looked at and left out:** Tirol's own path network (nameless pieces of path, no routes); South Tyrol's long
    cycleways (we did not find their licence stated); Sweden (Naturvårdsverket's server refused us, the county boards'
    did not answer in 40 s: look for the address they publish). France has no national set, only one per département,
    many under the open Licence Ouverte. Trentino's search found no open trail set.
  - **An idea:** Switzerland also publishes closed and diverted routes on foot, by bike and by mountain bike, live and
    open: a warning on the card of such a route.
- 2026-12-23: step 3 built: `norway/trails.ts`, one adapter for two sources, foot trails and ski tracks. Two, because
  the service takes 12 to 26 s for a square of foot trails in Oslo (3.5 MB) and well under a second for ski tracks; the
  Worker waits up to 45 s and keeps the answer a day, and the app asks each source in a queue of its own. Hikes are on in
  Trail running. Not measured: the time the hosted Worker needs to read the largest answers. Found on the way:
  - **Numbers are not all unique.** DNT's (`jot23`) and dated ones with a serial (`F_20170215_43`) are, as far as
    checked. A bare `1` is 36 routes, so it goes with its keeper; a date alone (`F_20170606`) is three routes in Lom, so it
    goes with its name. Thousands of pieces have only an area's letters (`osl`): each stays a line of its own.
  - **A square holds a part of a long trail** (`partial`): the map joins the parts as squares come in, and the card asks for
    the whole route before it gives a length. The longest, Rondanestien (751 pieces), takes the service 14 s.
  - The winter routes from DNT often have no name: they go by their number (`ron18v`).
- 2026-12-23: step 2 built: `switzerland/snowroutes.ts`, `/api/routes`, the Routes button with its switches, the card, and
  opening one as a route. On by default in the built-in Touring view. Found on the way: the source draws every ski line
  from the valley up, descents too, so the adapter turns descents round (all 27 checked afterwards run down). Tours
  from one valley to the next can still run backwards: the numbers don't tell, and "Reverse" turns them round.
- 2026-12-23: step 1 built: `packages/core/src/routeLibrary.ts` with its tests, credit and activity in `Route` and in GPX,
  and a walking pace (`MUNTER_FOOT`). Nothing shows in the app yet. All decisions confirmed.
- 2026-12-23: sources tried live, first draft.
