# Plan: one pipeline for the maps we draw

We build five countries' topo maps (`pipeline/packs`), each with a script of its own. They were written one after another, and
each borrowed from the last. This plan brings what they share together, so that a new country, or a new use of a country's
data such as drawn rock, is one small file.

## Status

- 2026-12-22: **checked against the code** by the session that carries it out: the notes on Aosta Valley's rock, on Austria's
  reader and on what lies on this computer are from that.
- 2026-12-22: written, after the rock builder got its data through one interface (`docs/PLAN-rock.md`, decision G). The user
  asked for it. The user decided the same day (below).
- 2026-12-22: **built, all steps but Kartverket's downloads** (below, "What was built").

## Why

- **The same data is described twice.** Italy's builder knows IGMI's codes for rock, scree and glaciers. Drawn rock in Italy
  needs the same ones, and today could only copy them.
- **The same code is written again.** A fault mended in one builder stays in the others.
- **A new country starts by copying** the script nearest to it.

It is not to make the maps alike. Each keeps its own data, zooms and look.

## Today

Read in the code on 2026-12-22:

| Part                      | Italy                      | France                  | Sweden                     | Austria                      | Norway                              |
| ------------------------- | -------------------------- | ----------------------- | -------------------------- | ---------------------------- | ----------------------------------- |
| Builder                   | `build_igmi_map`           | `build_ign_map`         | `build_lantmateriet_map`   | `build_bev_topo`             | `build_kartverket_map`              |
| Data comes as             | a geodatabase per province | archives per department | one order, by hand         | zips for the country         | one geodatabase, terrain in squares |
| Download                  | shared                     | shared                  | none                       | its own                      | shared                              |
| Reads a table (`read`)    | shared                     | shared                  | its own                    | its own, cut at the border   | shared                              |
| Works through the country | by region, shared          | by region, shared       | by block, its own          | by block, its own            | by block, its own                   |
| Zoomed out                | `overview.py`              | `overview.py`           | `lantmateriet_overview.py` | in the builder, KM500, KM250 | `kartverket_overview.py`            |
| Which row becomes what    | `Layer` table              | `Layer` table           | `Layer` table              | `Layer` table                | `Layer` table                       |
| Cut, written, joined      | `vector_tiles.py`          | `vector_tiles.py`       | `vector_tiles.py`          | `vector_tiles.py`            | `vector_tiles.py`                   |

So the ends are shared already: how a table becomes a layer, and how layers become tiles. The middle is not: getting the data,
reading it, and going through a country in parts.

`sources/` (IGN, Kartverket) is the start of the first of those. Only the rock builder and France's download use it.

## What it becomes

1. **`sources/<agency>.py`: what we know of an agency.** Its addresses, downloads, files, grids and codes. It answers `areas`
   and `heights` as now, and opens a region's or the country's data for the map builder.
2. **`build_<agency>_map.py`: what our map of that country shows.** The `Layer` tables with their zooms and what is special
   to it, such as Norway's contour lines from terrain. No addresses and no unpacking.
3. **Shared:** one `download`, one `read`, and two ways through a country: **by region** (`regions.py`, as today) where the data
   comes in regions, and **by block** (`blocks.py`, new) where it comes whole.

`blocks.py` takes the blocks, a function that builds one, and how many at a time. It does what the three loops now each do in part:

|                                             | Sweden | Austria | Norway |
| ------------------------------------------- | ------ | ------- | ------ |
| A run that stopped goes on where it was     | yes    | no      | yes    |
| One that fails doesn't stop the rest        | yes    | no      | yes    |
| Failed blocks are named, and nothing joined | yes    | no      | yes    |
| An empty block is remembered                | yes    | no      | yes    |

Austria would gain all four.

**What stays apart, on purpose**

- The tables of layers. They say what a map shows, and that is a choice for each country.
- The four ways of zooming out. They follow from the data: Italy and France have none for small scales, the others do.
- `build_bev_map.py`, Austria's scanned paper map: pictures, not shapes.
- Rock's drawing. It shares only `sources/` and `vector_tiles.py`.

## How we know nothing changed

A refactor must give the same map. Before each step a small area is built with the old code, after it with the new, and the two
files are compared: first byte for byte, and where that fails, tile by tile and layer by layer, with every difference explained.
`compare.py` (new) does it. The move of IGN's data was checked so: Haute-Savoie's rock came out byte for byte the same.

What an area needs, as far as it is known:

| Country | Try                           | Needs                                                                                                           |
| ------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Italy   | Aosta Valley (`AO`)           | nothing: its zip is on this computer, as are the other 106 provinces' (17 GB)                                   |
| France  | Belfort (`090`)               | a small download; 2 minutes in all on 2026-12-22                                                                |
| Norway  | the blocks round Galdhøpiggen | N50 for the whole country, 4.1 GB, fetched for this. The terrain's lines and zooms 4 to 10 are on this computer |
| Austria | the box round Innsbruck       | the whole country's zips, 4.6 GB by the README, fetched for this                                                |
| Sweden  | Kebnekaise and Abisko         | the order of 11 GB, no longer on disk: changed without a comparison (decision D)                                |

No country is built again or uploaded for this. The files in the live bucket stay as they are.

## The steps

In this order, in one pull request (decision A).

1. **`compare.py`**, and the areas above built with today's code, as far as their data is there.
2. **Italy:** `sources/igmi.py` with IGMI's downloads and codes, used by its map builder, and answering bare ground, glaciers and
   outlines by province. Rock (`01`) and scree (`05`) have codes of their own, but **not everywhere**: Aosta Valley put both
   under `05` and used no `01` (`docs/PLAN-italy-map.md`). So bare ground takes them together, as France's does.
3. **One `read` and one `download`.** Four more read tables themselves: Sweden's two scripts, Austria's, and Norway's names.
   Austria's reader cuts at the border **before** it picks where a name stands, and gives a name in parts once: the shared
   one must leave room for a step between reading and the point, not only after.
4. **`blocks.py`**, first for Norway, which does the most, then Sweden and Austria.
5. **The other agencies' files:** Lantmäteriet's and BEV's addresses, unpacking and codes to `sources/`. Kartverket's too,
   where the try of drawn rock in Jotunheimen (a session of its own, 2026-12-22) adds the first part.
6. **The docs:** `pipeline/packs/README.md` gets "Adding a country", and AGENTS.md a line on `sources/`.

Italy's drawn rock needs no more than steps 1 and 2.

## Decisions

The user, 2026-12-22:

- A. **All at once, in one pull request.** Proposed was a pull request for each step. The steps above stay as the order of work.
- B. **Italy first,** as drawn rock will want it (not objected to; with A it is only the order).
- C. **The layer tables stay per country,** and there is no single `build_map.py <country>`: the commands stay as they are.
- D. **Sweden is changed too, without a comparison.** Its order is no longer on disk. Proposed was to wait for it. So its next
  build must be looked at with care: a fault would show only then.
- E. **Norway's 4.1 GB and Austria's 4.6 GB are downloaded** for the comparisons, and deleted afterwards. Norway's builder does
  not learn to read one municipality.

## What was built

- `compare.py`, `inputs.py` (`download`, `read`), `blocks.py`, and `sources/igmi.py`, `bev.py` and `lantmateriet.py`.
- **Left:** Kartverket's addresses and downloads are still in `build_kartverket_map.py` and `kartverket_overview.py`, as the try
  in Jotunheimen works on `sources/kartverket.py` at the same time. To move once that is merged.
- Two readers of names and heights stay in Norway's scripts: they put a name's lines together, which isn't a layer's table.
- Austria's try of a box now builds whole blocks, as they are kept. Its finished map is the same.
- **Found on the way:** GDAL finds nothing in a geodatabase when rows are picked with `where` and no column is asked for, and
  says nothing about it. `sources/igmi.py` reads the column instead.

| Country | Compared, old code and new                         | Result                                                      |
| ------- | -------------------------------------------------- | ----------------------------------------------------------- |
| Italy   | Aosta Valley, 45.8 MB                              | the same, byte for byte                                     |
| France  | Belfort, 6.3 MB                                    | the same, byte for byte                                     |
| Norway  | four blocks round Galdhøpiggen, 55.7 MB            | the same, byte for byte                                     |
| Austria | two whole blocks round Innsbruck, 98.9 MB          | the same, byte for byte                                     |
| Sweden  | **made-up data** with its tables and codes, 3.3 MB | the same, byte for byte. Its real data was not there to try |

Norway's zooms 4 to 10 for the whole country (`kartverket_overview.py`, 34.9 MB) came out byte for byte the same too. Not run
again: `build_bev_map.py`, where only the shared `download` is new. The downloads are deleted.

## Not known yet

- Whether Sweden's next real build is right: look at it with care.

Answered: the builders give the same bytes twice from the same data (Italy and France, 2026-12-22). Italy's heights:
`docs/PLAN-rock.md`, "Later".
