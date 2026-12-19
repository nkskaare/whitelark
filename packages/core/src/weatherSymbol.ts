// One weather symbol for a point and an hour, as common forecast services show (sun, cloud, cloud with snow): an
// overview at a glance, made from the values we already have. Pure: the app draws it (ui/WeatherIcon.tsx).

/** How much of the sky is covered, in four steps (like eighths: 0–1, 2–3, 4–6, 7–8). */
export type SkyCover = 'clear' | 'fair' | 'partly' | 'cloudy';
export type PrecipKind = 'rain' | 'sleet' | 'snow';
export type PrecipAmount = 'light' | 'moderate' | 'heavy';

export type WeatherSymbol = {
  sky: SkyCover;
  /** Falling now (this hour), and what. */
  precip?: { kind: PrecipKind; amount: PrecipAmount };
  /** The point is inside the lowest cloud layer: fog / whiteout. */
  fog: boolean;
  /** The sun is below the horizon: a moon instead of a sun. */
  night: boolean;
};

export type WeatherSymbolInput = {
  /** Total cloud cover, %. */
  cloudCover?: number;
  /** Precipitation this hour, mm (water). */
  precipitationMm?: number;
  /** Snowfall this hour, cm (Open-Meteo: 0.7 cm per mm of water), to tell snow from rain. */
  snowfallCm?: number;
  /** 2 m temperature, °C: tells snow from rain when snowfall is missing. */
  temperature?: number;
  /** The point is inside the lowest cloud layer. */
  inCloud?: boolean;
  /** Sun altitude, degrees. */
  sunAltitude?: number;
};

/** Below this an hour counts as dry (mm). */
export const PRECIP_MIN_MM = 0.1;
const CM_PER_MM = 0.7;

const ok = (v: number | undefined): v is number => v != null && Number.isFinite(v);

export function weatherSymbol(i: WeatherSymbolInput): WeatherSymbol {
  const c = ok(i.cloudCover) ? i.cloudCover : 0;
  const sky: SkyCover = c <= 12.5 ? 'clear' : c <= 37.5 ? 'fair' : c <= 75 ? 'partly' : 'cloudy';
  let precip: WeatherSymbol['precip'];
  const mm = ok(i.precipitationMm) ? i.precipitationMm : 0;
  if (mm >= PRECIP_MIN_MM) {
    let snowShare: number | undefined;
    if (ok(i.snowfallCm)) snowShare = Math.min(1, i.snowfallCm / CM_PER_MM / mm);
    else if (ok(i.temperature)) snowShare = i.temperature <= 0.5 ? 1 : i.temperature >= 2.5 ? 0 : 0.5;
    const kind: PrecipKind =
      snowShare == null ? 'rain' : snowShare >= 0.8 ? 'snow' : snowShare <= 0.2 ? 'rain' : 'sleet';
    const amount: PrecipAmount = mm < 0.5 ? 'light' : mm < 2.5 ? 'moderate' : 'heavy';
    precip = { kind, amount };
  }
  return { sky, precip, fog: !!i.inCloud, night: ok(i.sunAltitude) && i.sunAltitude < -0.83 };
}

/** The symbol in words: "Partly cloudy, light snow", "Fog". */
export function weatherSymbolText(s: WeatherSymbol): string {
  const sky = { clear: s.night ? 'Clear' : 'Sunny', fair: 'Fair', partly: 'Partly cloudy', cloudy: 'Cloudy' }[s.sky];
  const p = s.precip && `${s.precip.amount === 'moderate' ? '' : `${s.precip.amount} `}${s.precip.kind}`;
  if (s.fog) return p ? `Fog, ${p}` : 'Fog';
  if (!p) return sky;
  return s.sky === 'cloudy' ? p[0].toUpperCase() + p.slice(1) : `${sky}, ${p}`;
}
