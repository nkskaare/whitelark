import type { TerrainSource } from './types';

/**
 * AWS's open terrain tiles (Mapzen's, 2017): the whole world. National 10 m data in Norway and Austria, the 25 m EU-DEM
 * in much of the rest of Europe. Their sources need credit where they are used
 * (github.com/tilezen/joerd/blob/master/docs/attribution.md).
 */
export const AWS_TERRAIN: TerrainSource = {
  id: 'aws',
  name: 'Mapzen/AWS Terrarium',
  provider: { name: 'Mapzen, on AWS Open Data', url: 'https://registry.opendata.aws/terrain-tiles/' },
  attribution: 'Terrain: Mapzen/AWS, © Kartverket (Norway), Copernicus EU-DEM, USGS',
  terms: {
    licence: {
      name: "Each source's own, open",
      url: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
    },
    source: 'https://registry.opendata.aws/terrain-tiles/',
    packable: true,
  },
  tiles: {
    url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
    tileSize: 256,
    maxzoom: 15,
  },
};
