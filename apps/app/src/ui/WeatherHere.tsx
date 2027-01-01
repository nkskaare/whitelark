// The model's weather at one place and the slider's time: a symbol and its words over the values, each in its layer's
// colours. On the point card, and on the station card under what the station measured.
import {
  FIELDS,
  fieldAt,
  rgbaCss,
  sampleField,
  scaleColor,
  weatherSymbolText,
  windAt,
  type FieldLayerId,
  type LatLon,
} from '@whitelark/core';
import type { WeatherAt } from '../data/conditions';
import { useScales } from '../scales';
import { InfoTip } from './InfoTip';
import { FIELD_SYMBOLS } from './symbols';
import { ValueCell } from './ValueCell';
import { symbolAt, WeatherIcon } from './WeatherIcon';
import './WeatherHere.css';

const WINDOW_TEXT: Record<number, string> = { 24: '24 h', 72: '3 d', 168: '7 d', 336: '14 d' };

export function WeatherHere({
  weather: { grid, daily, none },
  at: point,
  elevation: z,
  time,
  windowH,
  about,
}: {
  weather: WeatherAt;
  at: LatLon;
  /** The place's own height: freezing level and cloud are given against it. */
  elevation?: number;
  time: number;
  windowH: number;
  /** After the weather in words, small: whose values, where a card has others too. */
  about?: string;
}) {
  const S = useScales();
  if (!grid)
    return (
      <div className="vals-head">
        <b>Weather</b>
        <span className="about">{none}</span>
      </div>
    );
  const at = (id: FieldLayerId) => {
    const r = fieldAt(daily, id, grid, time, windowH);
    return r ? sampleField(r.grid, r.values, point.lat, point.lon) : undefined;
  };
  const wind = windAt(daily, grid, time);
  const windDir = wind ? sampleField(wind.grid, wind.dir, point.lat, point.lon) : NaN;
  const fl = at('freezingLevel');
  const past = time < Date.parse(grid.times[0]) - 3600e3;
  const cloudAt = fieldAt(daily, 'cloudBase', grid, time, windowH);
  const cb = cloudAt ? sampleField(cloudAt.grid, cloudAt.values, point.lat, point.lon) : NaN;
  const ct = cloudAt?.upper ? sampleField(cloudAt.grid, cloudAt.upper, point.lat, point.lon) : NaN;
  const inCloud = z != null && Number.isFinite(cb) && z >= cb && !(Number.isFinite(ct) && z > ct);
  const wx = symbolAt(grid, point.lat, point.lon, time, inCloud);
  /**
   * A weather value from its layer: icon, label and colour scale from the layer, the rest as ValueCell takes it. A
   * function, not a component of its own: one defined in here would be a new component on every render, and React
   * would build the cells again from scratch on every time step.
   */
  const value = (
    id: FieldLayerId,
    v: number | undefined,
    rest: Omit<React.ComponentProps<typeof ValueCell>, 'icon' | 'label' | 'color' | 'value'>,
  ) => (
    <ValueCell
      key={id}
      icon={FIELD_SYMBOLS[id].icon}
      label={FIELD_SYMBOLS[id].label}
      value={v}
      color={v != null && Number.isFinite(v) ? rgbaCss(scaleColor(S[FIELDS[id].scale], v)) : undefined}
      {...rest}
    />
  );
  return (
    <>
      {/* A summary symbol heads the values; where they come from behind the "i". */}
      <div className="vals-head">
        {wx ? (
          <>
            <WeatherIcon symbol={wx} size={20} />
            <b>{weatherSymbolText(wx)}</b>
          </>
        ) : (
          <b>Weather</b>
        )}
        {about && <span className="about">{about}</span>}
        <InfoTip>
          {past
            ? 'Past: daily values, model grid'
            : `${grid.model.name}, at the model's ground height (${grid.model.resolutionKm} km grid)`}
        </InfoTip>
      </div>
      <div className="vals">
        {value('temperature', at('temperature'), { unit: '°C', digits: 1 })}
        {value('wind', at('wind'), {
          unit: 'm/s',
          gust: at('gust'),
          direction: Number.isFinite(windDir) ? (windDir + 180) % 360 : undefined,
        })}
        {value('snow', at('snow'), {
          unit: 'cm',
          digits: 1,
          accum: WINDOW_TEXT[Math.abs(windowH)] ?? `${Math.abs(windowH)} h`,
        })}
        {value('freezingLevel', fl, { unit: 'm', diff: z != null && fl !== undefined ? fl - z : undefined })}
        {value('snowDepth', at('snowDepth'), { unit: 'cm' })}
        <ValueCell
          icon={FIELD_SYMBOLS.cloudBase.icon}
          color={null}
          unit="m"
          label={
            Number.isFinite(cb)
              ? `Lowest cloud layer: base ${Math.round(cb)} m${Number.isFinite(ct) ? `, top ${Math.round(ct)} m` : ''}`
              : 'Lowest cloud layer'
          }
          value={Number.isFinite(cb) ? cb : undefined}
          text={cloudAt ? 'no low cloud' : undefined}
          diff={inCloud || z == null ? undefined : cb - z}
          details={inCloud ? 'in cloud' : undefined}
        />
      </div>
    </>
  );
}
