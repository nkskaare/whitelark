# Plan: LiDAR terrain in Norway, and straight from the agencies

Norway's terrain in the app was Kartverket's 10 m data (in AWS's set). Kartverket has since scanned the country with laser: a
1 m model, CC BY 4.0. Is it too much for the app, and where should it come from?

## Status

- 2026-12-22: **Norway is on Mapterhorn for everyone** (the user). The agencies' own services can be tried on a
  development server: add `?terrain=direct` to the address.

## Findings (2026-12-22)

**It isn't too much for the app.** The map asks for a fixed number of height points per screen, about 2.4 m apart at the
finest in Norway. A finer survey makes those points truer, not more.

**Mapterhorn already has it.** Heights at zoom 14 against Kartverket's own service, half of the points within:

| Place                | Before (AWS, 10 m) | Mapterhorn |
| -------------------- | ------------------ | ---------- |
| Galdhøpiggen         | 4.0 m              | 0.6 m      |
| Store Skagastølstind | 7.7 m              | 1.6 m      |
| Besseggen            | 1.9 m              | 1.0 m      |
| Skogshorn, Hemsedal  | 1.2 m              | 0.1 m      |
| Trollveggen          | 12.7 m             | 0.3 m      |
| Jiehkkevárri, Lyngen | 5.5 m              | 0.3 m      |
| Oslo                 | 1.4 m              | 0.2 m      |

One view of Skagastølstind in 3D, from nothing:

| Terrain               | Tiles | Sent    | A tile, typically |
| --------------------- | ----- | ------- | ----------------- |
| Before (AWS)          | 29    | 3.5 MB  | 1.1 s             |
| Now (Mapterhorn)      | 16    | 2.0 MB  | 0.06 s            |
| `direct` (Kartverket) | 14    | 15.1 MB | 1.1 s             |

In France, Mapterhorn is typically within 0.04 to 0.2 m of IGN's LiDAR HD (six places), so the app has that already.

In Switzerland it is made from swissALTI3D and matches it (six places, 2026-12-28; `PLAN-switzerland-map.md`).

**Coast, islands and borders** (20 places, 2026-12-22): Mapterhorn has tiles at all of them.

- Mainland and islands, zoom 14: within 0.4 to 2 m of the old set, sea at 0. At the Russian border 3.7 m; which of the two is
  right there wasn't checked.
- Svalbard and Jan Mayen: coarser (to zoom 12 or 13 at four of the five places). The old set stands 30 to 60 m higher
  there. The sea is 0 in the new one (Ny-Ålesund, where the old one has 36 m), so the old one is wrong.
- Norway's outline lacks the small islands, up to 45 km out (Røst, Træna, Utsira), and the inner fjords. A shape drawn by
  hand along the coast covers them (`NORWAYS_COAST` in `packages/core/src/terrains/mapterhorn.ts`).

## What `?terrain=direct` gives

Kartverket's height service in Norway, IGN's in France, the app's own elsewhere and from far out
(`packages/core/src/terrains/direct.ts`). They send plain numbers, which `tileFetch.ts` makes into height pictures. A tile
with a hole in it is left to the next source. Packs always take the app's own terrain.

## Decisions

- A. The agencies' services are for comparing only: they work out each tile when asked, and send five to nine times as much.
- B. Mapterhorn for Norway for everyone (the user, 2026-12-22).
