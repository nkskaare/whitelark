# Plan: one pipeline for the maps we draw

We build five countries' topo maps (`pipeline/packs`), each with a script of its own. They were written one after another, and
each borrowed from the last. This plan brings what they share together, so that a new country, or a new use of a country's
data such as drawn rock, is one small file.

## Status

- 2026-12-22: written, after the rock builder got its data through one interface (`docs/PLAN-rock.md`, decision G). The user
  asked for it. **Nothing is built; the decisions below wait for the user.**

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

| Country | Try                           | Needs                                                                                      |
| ------- | ----------------------------- | ------------------------------------------------------------------------------------------ |
| Italy   | Aosta Valley (`AO`)           | a 0.2 GB download                                                                          |
| France  | Belfort (`090`)               | a small download; 2 minutes in all on 2026-12-22                                           |
| Norway  | the blocks round Galdhøpiggen | N50 for the whole country, 4.1 GB: **ask first**; or let the builder read one municipality |
| Austria | the box round Innsbruck       | the whole country's zips, 4.6 GB by the README: **ask first**                              |
| Sweden  | Kebnekaise and Abisko         | the order of 11 GB, no longer on disk: **the user has to download it again**               |

No country is built again or uploaded for this. The files in the live bucket stay as they are.

## The steps

Each is a pull request of its own that leaves every builder working.

1. **`compare.py`**, and the areas above built with today's code, as far as their data is there.
2. **Italy:** `sources/igmi.py` with IGMI's downloads and codes, used by its map builder, and answering bare ground, glaciers and
   outlines by province. Rock (`01`) and scree (`03`, `05`) come apart in its data, unlike France's: whether drawn rock then
   lies on rock alone is for `docs/PLAN-rock.md`.
3. **One `read` and one `download`.** Austria's reader also cuts at the border: that becomes a step after reading.
4. **`blocks.py`**, first for Norway, which does the most, then Sweden and Austria.
5. **The other agencies' files:** Lantmäteriet's and BEV's addresses, unpacking and codes to `sources/`. Kartverket's too,
   where the try of drawn rock in Jotunheimen (a session of its own, 2026-12-22) adds the first part.
6. **The docs:** `pipeline/packs/README.md` gets "Adding a country", and AGENTS.md a line on `sources/`.

Steps 1 and 2 stand on their own: Italy's drawn rock needs no more than those. If it stops there, nothing is half done.

## Decisions

All proposed, for the user to confirm:

- A. **In steps, each its own pull request,** not all at once.
- B. **Italy first,** as drawn rock will want it.
- C. **The layer tables stay per country,** and there is no single `build_map.py <country>`: the commands stay as they are.
- D. **A step whose country can't be compared waits.** Sweden's needs the order downloaded again, by the user. Until then its
  builder stays as it is.
- E. **4.1 GB for Norway and 4.6 GB for Austria** may be downloaded for the comparisons, and are deleted afterwards. Or: Norway's
  builder learns to read one municipality's file (6 to 28 MB), which also makes a try of it quicker. The second is proposed for
  Norway.

## Not known yet

- Whether Italy has open 1 m heights for the Alps. Without them there is no drawn rock there, whatever this plan does.
- How long the steps take: only the code has been read, nothing tried.
- Whether the builders give the same bytes twice from the same data. If not, `compare.py` has to compare tile by tile from the start.
