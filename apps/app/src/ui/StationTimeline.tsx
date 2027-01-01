// A station over the slider's span, on the slider's own time axis (like the point's graphs): what it measured, hour
// by hour, up to now, carried on by the forecast at the station's spot. Measured: solid lines and dark bars. Forecast:
// dashed lines and the snow and rain colours; where both cover the same hours (the start of the forecast), both are
// drawn, so you see how well the model matched. Rows: temperature, wind direction, wind (gusts dotted), precipitation
// (mm of water per hour, snow and rain alike), snow depth (measured only).
import {
  Arrow,
  arrowWeight,
  Days,
  Hint,
  Label,
  LX,
  NowLine,
  PrecipBar,
  RowSymbol,
  ScaleGradient,
  TimeChart,
} from './TimeChart';
import {
  SNOW_CM_PER_MM,
  sampleGrid,
  type StationElement,
  type StationSeries,
  type TimeScale,
  type WeatherGrid,
  type WeatherVariable,
} from '@whitelark/core';
import { useMemo } from 'react';
import { useScales, solid } from '../scales';
import { FIELD_SYMBOLS, OVERLAY_SYMBOLS } from './symbols';
import { areaPath, finite, lin, linePath, niceCeil, spaced } from './chart';

const HOUR = 3600e3,
  DAY = 24 * HOUR;
const ROWS = { temp: [4, 56], dir: [62, 76], wind: [78, 120], prec: [126, 160], depth: [166, 198] } as const;
const H = 202;

type Props = {
  width: number;
  scale: TimeScale;
  series?: StationSeries;
  /** The forecast at the station's spot, where there is one. */
  grid?: WeatherGrid;
  onTime: (t: number) => void;
};

export function StationTimeline({ width: W, scale, series, grid, onTime }: Props) {
  const S = useScales();
  const { start, end, now } = scale.range;
  const x = (t: number) => scale.at(t) * W;

  // Everything but the cursor, drawn once per station and input: an hour step only moves the cursor line.
  const body = useMemo(() => {
    const pos = series?.station.position;

    // Measured, hourly.
    const t0 = series ? Date.parse(series.from) : now;
    const mt = series ? Array.from({ length: series.hours }, (_, i) => t0 + i * HOUR) : [];
    const mx = mt.map(x);
    const m = (el: StationElement) => (series?.values[el] ?? []).map((v) => (v == null ? NaN : v));
    const mTemp = m('temperature'),
      mWind = m('windSpeed'),
      mGust = m('windGust'),
      mDir = m('windDirection'),
      mPrec = m('precipitation'),
      mDepth = m('snowDepth');

    // Forecast at the station.
    const ft = (grid?.times ?? []).map(Date.parse),
      fx = ft.map(x);
    const f = (v: WeatherVariable) =>
      pos && grid ? grid.times.map((_, i) => sampleGrid(grid, v, i, pos.lat, pos.lon)) : [];
    const fTemp = f('temperature'),
      fWind = f('windSpeed'),
      fGust = f('windGust'),
      fDir = f('windDirection');
    const fSnow = f('snowfall').map((v) => v / SNOW_CM_PER_MM),
      fRain = f('rain');
    const step = (i: number) => (i === 0 ? HOUR : ft[i] - ft[i - 1]);
    const rate = (v: number, i: number) => (Number.isFinite(v) ? v / (step(i) / HOUR) : 0);

    const allT = finite([...mTemp, ...fTemp]);
    const tLo = Math.floor(Math.min(0, ...allT) / 5) * 5,
      tHi = Math.ceil(Math.max(0, ...allT) / 5) * 5 || 5;
    const yT = lin(tLo, tHi, ROWS.temp[1], ROWS.temp[0]);
    const wMax = niceCeil(Math.max(10, ...finite([...mWind, ...mGust, ...fWind, ...fGust])), 10);
    const yW = lin(0, wMax, ROWS.wind[1], ROWS.wind[0]);
    const pMax = niceCeil(Math.max(0.5, ...finite(mPrec), ...fSnow.map((v, i) => rate(v, i) + rate(fRain[i], i))), 0.5);
    const yP = lin(0, pMax, ROWS.prec[1], ROWS.prec[0]);
    const dMax = niceCeil(Math.max(50, ...finite(mDepth)), 50);
    const yD = lin(0, dMax, ROWS.depth[1], ROWS.depth[0]);
    const SNOW = solid(S.snow.stops[3][1]),
      RAIN = solid(S.rain.stops[3][1]);

    // Arrows at least 26 px apart.
    const mArrowAt = spaced(mx, 26),
      fArrowAt = spaced(fx, 26);
    const visible = (t: number) => t >= start && t <= end;
    const dirY = (ROWS.dir[0] + ROWS.dir[1]) / 2;
    // What is not measured is said in the middle of the past, or of the graph where the past is too narrow for it.
    const pastMid = x(now) > 200 ? x(now) / 2 : W / 2;
    const noData = !series || mt.length === 0;

    return (
      <>
        <defs>
          <ScaleGradient id="st-wind" scale={S.wind} lo={0} hi={wMax} y0={yW(0)} y1={yW(wMax)} />
          <ScaleGradient id="st-temp" scale={S.temperature} lo={tLo} hi={tHi} y0={yT(tLo)} y1={yT(tHi)} />
          <ScaleGradient id="st-depth" scale={S.snowDepth} lo={0} hi={dMax} y0={yD(0)} y1={yD(dMax)} />
        </defs>
        <Days x={x} scale={scale} pastEnd={now} height={H} />

        {/* temperature */}
        <rect
          x={0}
          y={ROWS.temp[0]}
          width={W}
          height={ROWS.temp[1] - ROWS.temp[0]}
          fill="url(#st-temp)"
          opacity={0.3}
        />
        <line x1={0} x2={W} y1={yT(0)} y2={yT(0)} className="zero" />
        <path d={linePath(fx, fTemp.map(yT))} className="main fc" />
        <path d={linePath(mx, mTemp.map(yT))} className="main" />
        <Label x={LX} y={ROWS.temp[0] + 8} text={`${tHi}°`} />
        <Label x={LX} y={yT(0) - 2} text="0°" />
        {tLo < 0 && <Label x={LX} y={ROWS.temp[1] - 1} text={`${tLo}°`} />}

        {/* wind direction: measured up to now, forecast after */}
        {mt.map(
          (t, i) =>
            mArrowAt[i] &&
            visible(t) &&
            Number.isFinite(mDir[i]) && (
              <Arrow key={t} x={mx[i]} y={dirY} dir={mDir[i]} weight={arrowWeight(mWind[i])} />
            ),
        )}
        {ft.map(
          (t, i) =>
            fArrowAt[i] &&
            t > now &&
            visible(t) &&
            Number.isFinite(fDir[i]) && (
              <Arrow key={t} x={fx[i]} y={dirY} dir={fDir[i]} weight={arrowWeight(fWind[i])} />
            ),
        )}

        {/* wind: measured as an area, forecast dashed, gusts dotted */}
        <path d={areaPath(mx, mWind.map(yW), yW(0))} fill="url(#st-wind)" />
        <path d={linePath(mx, mWind.map(yW))} className="main thin" />
        <path d={linePath(mx, mGust.map(yW))} className="dots" />
        <path
          d={areaPath(
            fx.filter((_, i) => ft[i] >= now),
            fWind.filter((_, i) => ft[i] >= now).map(yW),
            yW(0),
          )}
          fill="url(#st-wind)"
          opacity={0.5}
        />
        <path d={linePath(fx, fWind.map(yW))} className="main thin fc" />
        <path d={linePath(fx, fGust.map(yW))} className="dots fc" />
        <line x1={0} x2={W} y1={yW(0)} y2={yW(0)} className="base" />
        <Label x={LX} y={ROWS.wind[0] + 8} text={`${wMax} m/s`} />

        {/* precipitation per hour: measured (all as water) dark, the forecast's snow and rain in their colours */}
        {ft.map((t, i) => {
          const sr = rate(fSnow[i], i),
            rr = rate(fRain[i], i);
          if (t < now) return null;
          const xa = x(t - step(i));
          return (
            <PrecipBar
              key={t}
              x={xa}
              w={Math.max(0.6, x(t) - xa - 0.4)}
              snow={sr}
              rain={rr}
              y={yP}
              snowColor={SNOW}
              rainColor={RAIN}
            />
          );
        })}
        {mt.map(
          (t, i) =>
            mPrec[i] > 0 &&
            visible(t) && (
              <rect
                key={t}
                x={x(t - HOUR)}
                y={yP(mPrec[i])}
                width={Math.max(0.6, mx[i] - x(t - HOUR) - 0.4)}
                height={yP(0) - yP(mPrec[i])}
                className="measured-bar"
              />
            ),
        )}
        <line x1={0} x2={W} y1={yP(0)} y2={yP(0)} className="base" />
        <Label x={LX} y={ROWS.prec[0] + 8} text={`${pMax} mm/h`} />

        {/* snow depth: measured only */}
        <path d={areaPath(mx, mDepth.map(yD), yD(0))} fill="url(#st-depth)" />
        <path d={linePath(mx, mDepth.map(yD))} className="main thin" />
        <line x1={0} x2={W} y1={yD(0)} y2={yD(0)} className="base" />
        <Label x={LX} y={ROWS.depth[0] + 8} text={`${dMax} cm`} />
        {!finite(mDepth).length && (
          <text x={pastMid} y={(ROWS.depth[0] + ROWS.depth[1]) / 2 + 3} className="ax nodata" textAnchor="middle">
            {series ? 'no snow depth measured here' : ''}
          </text>
        )}

        {noData && (
          <text x={pastMid} y={H / 2} className="ax nodata" textAnchor="middle">
            {series ? 'nothing measured in this span' : 'loading measurements…'}
          </text>
        )}
        <Hint x0={0} x1={x(now - 14 * DAY)} y={14} text="kept 14 days" />

        <RowSymbol
          icon={FIELD_SYMBOLS.temperature.icon}
          title="Temperature: measured (solid), forecast (dashed)"
          row={ROWS.temp}
        />
        <RowSymbol icon={OVERLAY_SYMBOLS.arrows.icon} title="Wind direction: where the wind blows to" row={ROWS.dir} />
        <RowSymbol
          icon={FIELD_SYMBOLS.wind.icon}
          title="Wind: measured (solid, shaded), forecast (dashed); gusts dotted"
          row={ROWS.wind}
        />
        <RowSymbol
          icon={FIELD_SYMBOLS.precip.icon}
          title="Precipitation per hour, mm of water: measured (dark), forecast snow and rain (colours)"
          row={ROWS.prec}
        />
        <RowSymbol icon={FIELD_SYMBOLS.snowDepth.icon} title="Snow depth, measured" row={ROWS.depth} />

        <NowLine x={x(now)} height={H} />
      </>
    );
  }, [W, scale, series, grid, S]);

  return (
    <TimeChart
      width={W}
      height={H}
      scale={scale}
      label="Measured at the station, then the forecast there"
      onTime={onTime}
    >
      {body}
    </TimeChart>
  );
}
