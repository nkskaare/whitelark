// The local wind model on the map: its box (dashed, the upwind edge solid), the wind just above the ground coloured by
// speed (the wind scale, so it reads like the forecast's wind layer), and streamlines with arrows where it goes.
import type { GeoJSONSource, ImageSource, Map as MlMap } from 'maplibre-gl';
import { scaleColor, type Scale } from '@whitelark/core';
import type { WindModelResult } from '../windModel';

const EMPTY = { type: 'FeatureCollection' as const, features: [] };
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

export function addWindModelLayers(m: MlMap) {
  m.addSource('cfd-img', {
    type: 'image',
    url: BLANK,
    coordinates: [
      [0, 1],
      [1, 1],
      [1, 0],
      [0, 0],
    ],
  });
  m.addLayer(
    {
      id: 'cfd-img',
      type: 'raster',
      source: 'cfd-img',
      layout: { visibility: 'none' },
      paint: { 'raster-fade-duration': 0, 'raster-resampling': 'linear' },
    },
    'regions-fill',
  );
  m.addSource('cfd-lines', { type: 'geojson', data: EMPTY });
  m.addLayer({
    id: 'cfd-lines-casing',
    type: 'line',
    source: 'cfd-lines',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#fff', 'line-width': 2.6, 'line-opacity': 0.8 },
  });
  m.addLayer({
    id: 'cfd-lines',
    type: 'line',
    source: 'cfd-lines',
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#000', 'line-width': 1 },
  });
  m.addLayer({
    id: 'cfd-arrows',
    type: 'symbol',
    source: 'cfd-lines',
    layout: {
      'symbol-placement': 'line',
      'symbol-spacing': 90,
      'icon-image': 'arrow',
      'icon-rotate': 90,
      'icon-size': 0.45,
      'icon-allow-overlap': true,
      'icon-rotation-alignment': 'map',
    },
  });
  m.addSource('cfd-box', { type: 'geojson', data: EMPTY });
  m.addLayer({
    id: 'cfd-box',
    type: 'line',
    source: 'cfd-box',
    paint: {
      'line-color': '#000',
      'line-width': ['case', ['get', 'inflow'], 3, 1.5],
      'line-dasharray': ['case', ['get', 'inflow'], ['literal', [1, 0]], ['literal', [3, 2]]],
    },
  });
}

/** Show a solved box, or nothing. */
export function setWindModel(
  m: MlMap,
  r: WindModelResult | undefined,
  scale: Scale,
  show: { speed: boolean; lines: boolean },
) {
  if (!m.getSource('cfd-box')) return;
  const c = r?.box.corners;
  (m.getSource('cfd-box') as GeoJSONSource).setData(
    c
      ? {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { inflow: false },
              geometry: { type: 'LineString', coordinates: [c[0], c[1], c[2], c[3]] },
            },
            {
              type: 'Feature',
              properties: { inflow: true },
              geometry: { type: 'LineString', coordinates: [c[3], c[0]] },
            },
          ],
        }
      : EMPTY,
  );
  (m.getSource('cfd-lines') as GeoJSONSource).setData(
    r
      ? {
          type: 'FeatureCollection',
          features: r.lines.map((l) => ({
            type: 'Feature' as const,
            properties: { speed: l.speed },
            geometry: { type: 'LineString' as const, coordinates: l.path },
          })),
        }
      : EMPTY,
  );
  for (const id of ['cfd-lines', 'cfd-lines-casing', 'cfd-arrows'])
    m.setLayoutProperty(id, 'visibility', r && show.lines ? 'visible' : 'none');
  m.setLayoutProperty('cfd-img', 'visibility', r && show.speed ? 'visible' : 'none');
  if (r && c)
    (m.getSource('cfd-img') as ImageSource).updateImage({
      url: speedImage(r, scale),
      coordinates: c as [[number, number], [number, number], [number, number], [number, number]],
    });
}

/** Speed near the ground as an image: column = along the wind (upwind left), row 0 = the box's left side. */
function speedImage(r: WindModelResult, scale: Scale) {
  const n = r.grid.n,
    speed = r.surface.speed;
  const cv = document.createElement('canvas');
  cv.width = cv.height = n;
  const img = new ImageData(n, n);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [R, G, B, A] = scaleColor(scale, speed[j * n + i]);
      img.data.set([R, G, B, Math.min(255, A * 1.4)], 4 * ((n - 1 - j) * n + i));
    }
  cv.getContext('2d')!.putImageData(img, 0, 0);
  return cv.toDataURL();
}
