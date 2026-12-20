// A coordinate typed into the search field (docs/PLAN-search.md, decision 9): the common forms only, decimal degrees
// and degrees with minutes (and seconds), with or without N/S/E/W (Ø for east). UTM, MGRS and the Swiss grid later.
import type { LatLon } from './domain';

/** `plain`: whole degrees with nothing else (no decimals, degree sign or letter). */
type Part = { value: number; axis?: 'lat' | 'lon'; plain: boolean };

const NUM = String.raw`\d+(?:[.,]\d+)?`;
const DMS = String.raw`(-?${NUM})(?:\s*°\s*(?:(${NUM})\s*'\s*)?(?:(${NUM})\s*"\s*)?)?`;
/** One half: degrees, then minutes and seconds if a degree sign came first; the hemisphere letter before ("N 61.6") … */
const LEAD = new RegExp(String.raw`([NSEWØ])?\s*${DMS}()`, 'giy');
/** … or after ("61.6 N"). A text uses one style throughout. */
const TRAIL = new RegExp(String.raw`()${DMS}(?:\s*([NSEWØ]))?`, 'giy');
const SEPARATOR = /^[\s,;/]*$/;

const num = (s: string) => Number(s.replace(',', '.'));

function parts(text: string): Part[] | undefined {
  const t = text.trim().replace(/[′’]/g, "'").replace(/[″”]/g, '"').replace(/''/g, '"');
  const out: Part[] = [],
    PART = /^[NSEWØ]/i.test(t) ? LEAD : TRAIL;
  let at = 0;
  while (at < t.length) {
    // Separators between the halves; anything else is not a coordinate.
    const sep = /^[\s,;/]*/.exec(t.slice(at))![0];
    at += sep.length;
    if (at >= t.length) break;
    PART.lastIndex = at;
    const m = PART.exec(t);
    if (!m || m[0].length === 0) return undefined;
    at = PART.lastIndex;
    const [, before, deg, min, sec, after] = m;
    if (before && after) return undefined;
    const letter = (before || after)?.toUpperCase();
    const minutes = min ? num(min) : 0,
      seconds = sec ? num(sec) : 0;
    if (minutes >= 60 || seconds >= 60) return undefined;
    let value = Math.abs(num(deg)) + minutes / 60 + seconds / 3600;
    if (deg.startsWith('-') || letter === 'S' || letter === 'W') value = -value;
    out.push({
      value,
      axis: letter === 'N' || letter === 'S' ? 'lat' : letter ? 'lon' : undefined,
      plain: !letter && !/[.,]/.test(deg) && !m[0].includes('°'),
    });
  }
  return SEPARATOR.test(t.slice(at)) ? out : undefined;
}

const valid = (p: LatLon) => Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;

/**
 * The place a text names as a coordinate, or none. Without letters the order is latitude first, as almost everyone
 * writes it; only when that can't be (the first number over 90) is it read the other way.
 */
export function parseCoordinate(text: string): LatLon | undefined {
  // Two plain numbers with a decimal comma each ("61,6364 8,3125") read as Norwegians write them.
  const p = parts(text);
  if (!p || p.length !== 2) return undefined;
  const [a, b] = p;
  // "61 8" is not a coordinate: at least one half needs decimals, a degree sign or a letter.
  if (a.plain && b.plain) return undefined;
  if (a.axis && b.axis && a.axis === b.axis) return undefined;
  const aIsLat = a.axis ? a.axis === 'lat' : b.axis ? b.axis === 'lon' : Math.abs(a.value) <= 90;
  const ll = aIsLat ? { lat: a.value, lon: b.value } : { lat: b.value, lon: a.value };
  return valid(ll) ? ll : undefined;
}

/** A coordinate as the list shows it: decimal degrees, five places (about a metre). */
export const formatLatLon = (p: LatLon) =>
  `${Math.abs(p.lat).toFixed(5)}° ${p.lat < 0 ? 'S' : 'N'}, ${Math.abs(p.lon).toFixed(5)}° ${p.lon < 0 ? 'W' : 'E'}`;
