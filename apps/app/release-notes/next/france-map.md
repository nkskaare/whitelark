---
infra:
  note: France uses a new tile set, ign-topo. Build it with pipeline/packs/build_ign_map.py and upload it with pnpm tilesets:upload ign-topo (pipeline/packs/README.md). Without it, OpenTopoMap shows there.
---
- France: a new vector topo map of the whole country, based on data from IGN. Contour lines every 10 m, glaciers with crevasses, signed walking routes, huts, springs, avalanche barriers and lifts. It replaces Plan IGN.
