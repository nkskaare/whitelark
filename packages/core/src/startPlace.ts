// Where the map starts on a first visit, before we know anything: a guess from the device's time zone. It needs no
// permission and no network, and says only roughly where someone is (a country, or a strip of longitude). The app
// moves on to the last place the map showed, or to the device's position when location is already allowed.

/** A place to start: centre and zoom (the whole country, or a wider view for a guess from the clock alone). */
export type StartPlace = { lon: number; lat: number; zoom: number };

// Time zones in the countries we cover first, pointed at their mountains; then a few others, at the zone's city.
const ZONES: Record<string, StartPlace> = {
  'Europe/Oslo': { lon: 8.8, lat: 61.6, zoom: 6 },
  'Arctic/Longyearbyen': { lon: 15.6, lat: 78.2, zoom: 6 },
  'Europe/Stockholm': { lon: 16, lat: 63, zoom: 4.8 },
  'Europe/Zurich': { lon: 8.2, lat: 46.75, zoom: 7 },
  'Europe/Vaduz': { lon: 9.55, lat: 47.15, zoom: 8 },
  'Europe/Vienna': { lon: 13.3, lat: 47.45, zoom: 6.8 },
  'Europe/Helsinki': { lon: 25, lat: 64, zoom: 4.8 },
  'Europe/Copenhagen': { lon: 10, lat: 56, zoom: 6 },
  'Atlantic/Reykjavik': { lon: -19, lat: 64.9, zoom: 5.8 },
  'Europe/Berlin': { lon: 10.5, lat: 51, zoom: 5.5 },
  'Europe/Paris': { lon: 2.5, lat: 46.5, zoom: 5.2 },
  'Europe/Rome': { lon: 12.5, lat: 42.8, zoom: 5.2 },
  'Europe/Madrid': { lon: -3.7, lat: 40.3, zoom: 5.2 },
  'Europe/Ljubljana': { lon: 14.8, lat: 46.1, zoom: 7.5 },
  'Europe/Warsaw': { lon: 19.4, lat: 52, zoom: 5.5 },
  'Europe/Prague': { lon: 15.4, lat: 49.8, zoom: 6.5 },
  'Europe/Bratislava': { lon: 19.5, lat: 48.7, zoom: 6.8 },
  'Europe/London': { lon: -3, lat: 54.5, zoom: 5 },
  'Europe/Dublin': { lon: -8, lat: 53.4, zoom: 6 },
  'Europe/Amsterdam': { lon: 5.3, lat: 52.2, zoom: 6.5 },
  'Europe/Brussels': { lon: 4.5, lat: 50.6, zoom: 6.8 },
  'Europe/Luxembourg': { lon: 6.1, lat: 49.7, zoom: 8 },
  'Europe/Monaco': { lon: 7.4, lat: 43.7, zoom: 8 },
  'Europe/Andorra': { lon: 1.55, lat: 42.55, zoom: 9 },
};

/** The equator-to-mid-latitude band most people live in: where a guess from the clock alone is put. */
const WIDE = { lat: 45, zoom: 3 };

/**
 * A first guess at where the user is, from an IANA time zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`) and
 * the current offset from UTC in minutes east (−`Date.getTimezoneOffset()`). A zone we know gives its country; any
 * other gives the longitude the clock implies, zoomed far out.
 */
export function guessStartPlace(timeZone: string | undefined, offsetMinutesEast: number): StartPlace {
  const known = timeZone ? ZONES[timeZone] : undefined;
  if (known) return known;
  const lon = Math.max(-170, Math.min(170, (offsetMinutesEast / 60) * 15));
  return { lon, lat: WIDE.lat, zoom: WIDE.zoom };
}
