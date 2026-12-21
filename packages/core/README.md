# Core (`packages/core`)

Domain types, ports and pure logic, shared by the app, the services and the adapters. No DOM, no fetch, no upstream
field names. Tests in `test/` (`pnpm --filter @whitelark/core test`).

| File                                               | What                                                                                                                                                     |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `domain.ts`, `ports.ts`                            | The domain types, and the **ports** the adapters fill (`AvalancheForecastSource`, `ObservationSource`, `WeatherModelSource`, `DailyConditionsSource`, …) |
| `areas.ts`, `conditions.ts`, `daily.ts`            | Areas; the one time model (which data answers for an instant); daily values                                                                              |
| `sources.ts`, `shapes.ts`, `outlines.ts`           | The source registry: each source and its footprint, one order per port, build areas; the shapes (country outlines) footprints are made of                |
| `terrains/`                                        | Where the heights come from: one file per terrain source, used by area, and which make a tile (`docs/PLAN-terrain.md`)                                   |
| `basemaps.ts`, `tileSources.ts`                    | Base maps and terrain tiles, with coverage, credit and cache name; tiles come from a provider, one of our tile sets, or a provider's PMTiles archive     |
| `mapStack.ts`                                      | A base map as layers, and which of them draw a map tile (whole or clipped): one rule for the map online and for offline packs                            |
| `packs.ts`                                         | What an offline pack of a box holds (map tiles as the map shows them, terrain, one weather model) and its size before download (docs/PLAN-packs.md)      |
| `scales.ts`                                        | The absolute colour scales: a colour always means the same amount                                                                                        |
| `tiles.ts`, `pmtiles.ts`, `grid.ts`                | The weather tile lattice, levels and format; sampling a grid                                                                                             |
| `atmosphere.ts`, `aloft.ts`                        | Freezing level and cloud base and top from a pressure-level column; wind aloft                                                                           |
| `phase.ts`                                         | Rain or snow on the terrain (`PhaseEstimator`, with its GLSL beside the JS)                                                                              |
| `terrain.ts`                                       | Slope, aspect, danger on matching slopes, the terrain filter's rules                                                                                     |
| `sun.ts`, `weatherSymbol.ts`                       | The sun's position and exposure bands; the weather symbol for an hour                                                                                    |
| `route.ts`                                         | Routes: densify, Munter timing, stats, simplify, GPX                                                                                                     |
| `snowpack.ts`, `snowNotation.ts`, `snowInsight.ts` | Snow profiles: the model, the IACS notation, and plain-language reading from NVE's field handbook                                                        |
| `stations.ts`, `nearby.ts`                         | Weather stations; observations and stations near a point or route                                                                                        |
| `compression.ts`                                   | The one compression interface                                                                                                                            |
