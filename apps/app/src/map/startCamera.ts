// Where the map opens: where it was last time (saved on this device), else a guess from the time zone (core
// guessStartPlace). If the device already lets us read its position, the map then moves there once, quietly: no
// prompt is ever shown at start, only after a tap on "my location".
import { guessStartPlace } from '@whitelark/core';
import type { Camera } from './MapView';

const KEY = 'whitelark.camera';

/** The camera to open with, and whether it is only a guess (then the device's position may replace it). */
export function startCamera(): { camera: Camera; guess: boolean } {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Camera | null;
    if (c && Array.isArray(c.center) && c.center.every(Number.isFinite) && Number.isFinite(c.zoom))
      return { camera: { center: c.center, zoom: c.zoom, pitch: c.pitch ?? 0, bearing: c.bearing ?? 0 }, guess: false };
  } catch {
    /* fall through to the guess */
  }
  const g = guessStartPlace(Intl.DateTimeFormat().resolvedOptions().timeZone, -new Date().getTimezoneOffset());
  return { camera: { center: [g.lon, g.lat], zoom: g.zoom, pitch: 0, bearing: 0 }, guess: true };
}

let timer: ReturnType<typeof setTimeout> | undefined;
/** Remember the camera for the next start (after the map has settled a moment). */
export function saveCamera(c: Camera) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    const { center, zoom, pitch, bearing } = c;
    try {
      localStorage.setItem(KEY, JSON.stringify({ center, zoom, pitch, bearing }));
    } catch {
      /* full or private */
    }
  }, 500);
}

/**
 * The device's position, if location is already allowed for the app; otherwise nothing (and no prompt). Rough and
 * possibly a few minutes old is fine: it only picks where the map opens.
 */
export async function quietPosition(): Promise<{ lat: number; lon: number } | undefined> {
  if (!('geolocation' in navigator) || !navigator.permissions) return undefined;
  try {
    if ((await navigator.permissions.query({ name: 'geolocation' })).state !== 'granted') return undefined;
  } catch {
    return undefined;
  }
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      () => resolve(undefined),
      { enableHighAccuracy: false, maximumAge: 30 * 60e3, timeout: 8000 },
    ),
  );
}
