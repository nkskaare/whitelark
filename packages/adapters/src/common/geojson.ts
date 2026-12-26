// Lines in GeoJSON (longitude first), as several route services answer.
import type { LatLon } from '@whitelark/core';

type Line = [number, number][];
export type LineGeometry =
  { type: 'LineString'; coordinates: Line } | { type: 'MultiLineString'; coordinates: Line[] } | null;
export type LineFeature<P> = { id: string; geometry: LineGeometry; properties: P };

/** GeoJSON's lines in our words. */
export const linesOf = (g: LineGeometry): LatLon[][] =>
  (g?.type === 'LineString' ? [g.coordinates] : (g?.coordinates ?? []))
    .filter((l) => l.length > 1)
    .map((l) => l.map(([lon, lat]) => ({ lat, lon })));

type Rings = [number, number][][];
export type PolygonGeometry =
  { type: 'Polygon'; coordinates: Rings } | { type: 'MultiPolygon'; coordinates: Rings[] } | null;
export type PolygonFeature<P> = { id: string | number; geometry: PolygonGeometry; properties: P };

const places5 = (v: number) => Math.round(v * 1e5) / 1e5;
/** GeoJSON's polygons, each its outline and then its holes, to about a metre. */
export const polygonsOf = (g: PolygonGeometry): Rings[] =>
  (g?.type === 'Polygon' ? [g.coordinates] : (g?.coordinates ?? []))
    .filter((p) => p[0]?.length > 3)
    .map((p) => p.map((ring) => ring.map(([lon, lat]) => [places5(lon), places5(lat)])));
