// The weather symbol (core: weatherSymbol): one icon for the hour at a point, like common forecast services, with its
// words under it (UI principle 2: never a symbol without an explanation). Drawn from Tabler's icons: a main glyph and,
// where it helps, a small badge (sun or moon behind a cloud, a snowflake for sleet); heavy precipitation draws bolder.
import {
  sampleField,
  sunPosition,
  timeIndex,
  weatherSymbol,
  weatherSymbolText,
  type WeatherGrid,
  type WeatherSymbol,
} from '@whitelark/core';
import type { IconType } from 'react-icons';
import { TbCloud, TbCloudFog, TbCloudRain, TbCloudSnow, TbMoon, TbSnowflake, TbSun } from 'react-icons/tb';
import './WeatherIcon.css';

/** The symbol at a point and time from the forecast grid; undefined outside the forecast (history has daily values). */
export function symbolAt(
  grid: WeatherGrid | undefined,
  lat: number,
  lon: number,
  time: number,
  inCloud?: boolean,
): WeatherSymbol | undefined {
  if (!grid) return undefined;
  const i = timeIndex(grid.times, time);
  if (i < 0) return undefined;
  const v = (k: 'cloudCover' | 'precipitation' | 'snowfall' | 'temperature') => {
    const a = grid.values[k]?.[i];
    return a ? sampleField(grid, a, lat, lon) : undefined;
  };
  return weatherSymbol({
    cloudCover: v('cloudCover'),
    precipitationMm: v('precipitation'),
    snowfallCm: v('snowfall'),
    temperature: v('temperature'),
    inCloud,
    sunAltitude: sunPosition(time, lat, lon).altitude,
  });
}

export function WeatherIcon({ symbol, size = 34 }: { symbol: WeatherSymbol; size?: number }) {
  const Sky = symbol.night ? TbMoon : TbSun;
  const showers = symbol.precip && symbol.sky !== 'cloudy';
  let Main: IconType,
    Badge: IconType | undefined,
    badgeAt: 'tl' | 'br' = 'tl';
  if (symbol.fog) Main = TbCloudFog;
  else if (symbol.precip) {
    Main = symbol.precip.kind === 'snow' ? TbCloudSnow : TbCloudRain;
    if (symbol.precip.kind === 'sleet') (Badge = TbSnowflake), (badgeAt = 'br');
    else if (showers) Badge = Sky;
  } else if (symbol.sky === 'clear') Main = Sky;
  else if (symbol.sky === 'fair') (Main = Sky), (Badge = TbCloud), (badgeAt = 'br');
  else if (symbol.sky === 'partly') (Main = TbCloud), (Badge = Sky);
  else Main = TbCloud;
  // Bolder than Tabler's default 2, to read as strongly as the terrain row's values; heavy bolder still.
  const stroke = symbol.precip?.amount === 'heavy' ? 3.2 : symbol.precip?.amount === 'light' ? 2.2 : 2.6;
  const text = weatherSymbolText(symbol);
  return (
    <span className="wx" title={text} role="img" aria-label={text} style={{ width: size, height: size }}>
      <Main size={size} strokeWidth={stroke} />
      {Badge && (
        <span className={`wx-badge ${badgeAt}`}>
          <Badge size={Math.round(size * 0.48)} strokeWidth={2.8} />
        </span>
      )}
    </span>
  );
}
