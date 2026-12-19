# Local wind model (`packages/windmodel`, `services/wind`)

A small wind solver: how the terrain bends the wind in a box of 2–12 km. In the app, the windmill on the rail opens it;
tap the map to place the box. It shows the wind ~25 m above the ground with streamlines, and re-solves as the time
slider moves.

## The solver

Pure TypeScript, no dependencies. **Mass-consistent**, like WindNinja's:

1. Start from the inflow wind everywhere: the profile by height, slowed near the ground by a log profile.
2. Correct it by the gradient of a potential so that no cell gains or loses air, with the terrain as a staircase of
   solid cells. That is a Poisson equation, solved by red-black SOR from coarse grids to fine.

Boundaries: the upwind face takes the given wind; the ground and the lid (1.5 km or more above the highest terrain)
let nothing through; the sides and back let air in or out. **Stable** air weighs vertical motion down (×0.15), so the
wind goes around and along valleys rather than over.

There is no momentum, so no lee eddies or separation: it shows speed-up over crests, channelling and convergence, not
turbulence.

## The service

```bash
pnpm wind   # http://localhost:5200; the Worker (WIND_ORIGIN) passes /api/wind on to it
```

`services/wind` runs it on a server, not on the phone. For a box it:

1. fetches the forecast wind by height at the box centre and hour (`windProfile` in the Open-Meteo adapter), keeping
   the levels 100 m and more above the model's ground as the free-air wind;
2. fetches the terrain (Terrarium tiles at zoom 12, cached in `services/wind/.cache`);
3. turns the box to face the mean wind of the lowest 1.5 km and solves it (128 × 128 × ~60 cells, ~47 m for a 6 km
   box, ~2 s; `WIND_CELLS` sets the grid), and answers with the surface wind, streamlines and the profile it used.

Wind set by hand (one direction, a speed 10 m above ground) skips the forecast. Answers are cached.
