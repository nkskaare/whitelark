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
