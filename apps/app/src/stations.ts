// Weather stations in the app: loading them (list, latest values, a past hour) and turning them into map points that
// show what the weather layer shows, in the same colours.
import { useEffect, useMemo, useState } from 'react';
import {
  scaleColor,
  type Scale, type ScaleId, type Station, type StationElement, type StationLatest, type StationValues,
} from '@whitelark/core';
import { getStations, getStationsAt, getStationsLatest } from './data/stations';
import type { StationLayer, StationPoint } from './map/MapView';
import type { WeatherLayerId } from './ui/symbols';

const HOUR = 3600e3;
/** A latest value older than this is drawn hollow: it may no longer hold. */
export const STALE_H = 3;

/** What a station shows under each weather layer, and in which colours. Layers not listed: a plain dot. */
export const STATION_SHOWS: Partial<Record<WeatherLayerId, { el: StationElement; scale: ScaleId }>> = {
  wind: { el: 'windSpeed', scale: 'wind' },
  gust: { el: 'windGust', scale: 'wind' },
  temperature: { el: 'temperature', scale: 'temperature' },
  freezingLevel: { el: 'temperature', scale: 'temperature' },
  precip: { el: 'precipitation', scale: 'rainRate' },
  precipTerrain: { el: 'precipitation', scale: 'rainRate' },
  rain: { el: 'precipitation', scale: 'rainRate' },
  radar: { el: 'precipitation', scale: 'rainRate' },
  snow: { el: 'snowDepth', scale: 'snowDepth' },
  snowDepth: { el: 'snowDepth', scale: 'snowDepth' },
  wetness: { el: 'snowDepth', scale: 'snowDepth' },
};

/** A value as the map and the card write it. */
export function stationText(el: StationElement, v: number): string {
  switch (el) {
    case 'temperature': return `${v.toFixed(Math.abs(v) < 10 ? 1 : 0)}°`;
    case 'windSpeed': case 'windGust': return `${Math.round(v)}`;
    case 'windDirection': return `${Math.round(v)}°`;
    case 'precipitation': return v === 0 ? '0' : v < 10 ? v.toFixed(1) : v.toFixed(0);
    case 'snowDepth': return `${Math.round(v)} cm`;
    case 'snowWater': return `${Math.round(v)}`;
    case 'humidity': return `${Math.round(v)} %`;
  }
}

const opaque = (s: Scale, v: number) => {
  const [r, g, b, a] = scaleColor(s, v);
  return a < 0.2 ? '#ffffff' : `rgb(${r},${g},${b})`; // the transparent low end of a scale: white
};
const NO_VALUE = '#9aa0a6';

/** Stations, their latest values, and every station's values at the slider's hour when it is in the past. */
export function useStations(on: boolean, offline: boolean, t: number) {
  const [list, setList] = useState<Station[]>();
  const [latest, setLatest] = useState<StationLatest>();
  const [at, setAt] = useState<{ t: number; values: Record<string, StationValues> }>();
  useEffect(() => {
    if (!on) return;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      getStations().then((r) => r && setList((old) => (old && old.length === r.stations.length ? old : r.stations)), () => undefined);
      if (!offline) getStationsLatest().then((r) => r && setLatest(r), () => undefined);
    };
    load();
    const id = setInterval(load, 5 * 60e3);
    return () => clearInterval(id);
  }, [on, offline]);
  const past = t <= Date.now() - HOUR;
  useEffect(() => {
    if (!on || !past || offline) return;
    let live = true;
    // Many stations report only every few hours: each value holds until the next, up to STALE_H hours (as a latest
    // value does), so a station doesn't blink grey on the hours between while playing.
    const hours = Array.from({ length: STALE_H + 1 }, (_, i) => t - i * HOUR);
    Promise.all(hours.map((h) => getStationsAt(h).catch(() => undefined))).then((vs) => {
      if (!live) return;
      const values: Record<string, StationValues> = {};
      for (const v of vs.slice().reverse()) for (const id in v) values[id] = { ...values[id], ...v[id] };
      setAt(vs[0] || Object.keys(values).length ? { t, values } : undefined);
    });
    return () => { live = false; };
  }, [on, past, t, offline]);
  // While the next hour loads, the last hour's values stay: dragging the time doesn't blank every station (grey, no
  // label) between hours.
  return { list, latest, at: past ? at?.values : undefined, past };
}

/**
 * The map points: in the past, the station's value in the slider's hour; from now on, its latest value (hollow when
 * it is older than STALE_H, and in the future, where it is only what was last measured).
 */
export function stationLayer(list: Station[] | undefined, latest: StationLatest | undefined, at: Record<string, StationValues> | undefined,
  past: boolean, field: WeatherLayerId | null, scales: Record<ScaleId, Scale>, t: number): StationLayer | undefined {
  if (!list) return undefined;
  const shows = field ? STATION_SHOWS[field] : undefined, now = Date.now();
  const points: StationPoint[] = list.map((s) => {
    const p: StationPoint = { id: s.id, lon: s.position.lon, lat: s.position.lat, color: '#ffffff', label: '', old: false };
    if (!shows) return p;
    let v: number | undefined, dir: number | undefined, when = t;
    if (past) {
      v = at?.[s.id]?.[shows.el];
      dir = at?.[s.id]?.windDirection;
    } else {
      const l = latest?.[s.id]?.[shows.el];
      v = l?.v;
      dir = latest?.[s.id]?.windDirection?.v;
      when = l ? Date.parse(l.time) : t;
    }
    if (v === undefined || !s.elements.includes(shows.el)) return { ...p, color: NO_VALUE };
    p.color = opaque(scales[shows.scale], v);
    p.label = stationText(shows.el, v);
    p.old = !past && (now - when > STALE_H * HOUR || t > now + HOUR);
    if (shows.el === 'windSpeed' && dir !== undefined && v >= 1) p.dir = (dir + 180) % 360;
    return p;
  });
  // The key is what is drawn: a new key, new data for the map.
  return { key: `${field}|${points.map((p) => `${p.color}${p.label}${p.old ? 'o' : ''}${p.dir ?? ''}`).join(',')}`, points };
}

export const useStationLayer = (...a: Parameters<typeof stationLayer>) =>
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useMemo(() => stationLayer(...a), a);
