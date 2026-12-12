// A station over the slider's span, on the slider's own time axis (like the point's graphs): what it measured, hour
// by hour, up to now, carried on by the forecast at the station's spot. Measured: solid lines and dark bars. Forecast:
// dashed lines and the snow and rain colours; where both cover the same hours (the start of the forecast), both are
// drawn, so you see how well the model matched. Rows: temperature, wind direction, wind (gusts dotted), precipitation
// (mm of water per hour, snow and rain alike), snow depth (measured only).
import { SNOW_CM_PER_MM, sampleGrid, type StationElement, type StationSeries, type TimeRange, type WeatherGrid, type WeatherVariable } from '@snowy/core';
import { useMemo } from 'react';
import type { IconType } from 'react-icons';
import { useScales, solid } from '../scales';
import { FIELD_SYMBOLS, OVERLAY_SYMBOLS } from './symbols';
import { areaPath, finite, lin, linePath, midnights, niceCeil, scaleStops } from './chart';

const HOUR = 3600e3, DAY = 24 * HOUR;
const ROWS = { temp: [4, 56], dir: [62, 76], wind: [78, 120], prec: [126, 160], depth: [166, 198] } as const;
const H = 202, LX = 22;

type Props = {
  width: number;
  range: TimeRange;
  series?: StationSeries;
  /** The forecast at the station's spot. */
  grid: WeatherGrid;
  time: number;
  onTime: (t: number) => void;
};

export function StationTimeline({ width: W, range, series, grid, time, onTime }: Props) {
  const S = useScales();
  const { start, end, now } = range;
  const x = lin(start, end, 0, W);

  // Everything but the cursor, drawn once per station and input: an hour step only moves the cursor line.
  const body = useMemo(() => {
    const pos = series?.station.position;

    // Measured, hourly.
    const t0 = series ? Date.parse(series.from) : now;
    const mt = series ? Array.from({ length: series.hours }, (_, i) => t0 + i * HOUR) : [];
    const mx = mt.map(x);
    const m = (el: StationElement) => (series?.values[el] ?? []).map((v) => (v == null ? NaN : v));
    const mTemp = m('temperature'), mWind = m('windSpeed'), mGust = m('windGust'), mDir = m('windDirection'), mPrec = m('precipitation'), mDepth = m('snowDepth');

    // Forecast at the station.
    const ft = grid.times.map(Date.parse), fx = ft.map(x);
    const f = (v: WeatherVariable) => (pos ? grid.times.map((_, i) => sampleGrid(grid, v, i, pos.lat, pos.lon)) : []);
    const fTemp = f('temperature'), fWind = f('windSpeed'), fGust = f('windGust'), fDir = f('windDirection');
    const fSnow = f('snowfall').map((v) => v / SNOW_CM_PER_MM), fRain = f('rain');
    const step = (i: number) => (i === 0 ? HOUR : ft[i] - ft[i - 1]);
    const rate = (v: number, i: number) => (Number.isFinite(v) ? v / (step(i) / HOUR) : 0);

    const allT = finite([...mTemp, ...fTemp]);
    const tLo = Math.floor(Math.min(0, ...allT) / 5) * 5, tHi = Math.ceil(Math.max(0, ...allT) / 5) * 5 || 5;
    const yT = lin(tLo, tHi, ROWS.temp[1], ROWS.temp[0]);
    const wMax = niceCeil(Math.max(10, ...finite([...mWind, ...mGust, ...fWind, ...fGust])), 10);
    const yW = lin(0, wMax, ROWS.wind[1], ROWS.wind[0]);
    const pMax = niceCeil(Math.max(0.5, ...finite(mPrec), ...fSnow.map((v, i) => rate(v, i) + rate(fRain[i], i))), 0.5);
    const yP = lin(0, pMax, ROWS.prec[1], ROWS.prec[0]);
    const dMax = niceCeil(Math.max(50, ...finite(mDepth)), 50);
    const yD = lin(0, dMax, ROWS.depth[1], ROWS.depth[0]);
    const SNOW = solid(S.snow.stops[3][1]), RAIN = solid(S.rain.stops[3][1]);

    const hourPx = Math.max(0.5, x(start + HOUR) - x(start));
    const every = Math.max(1, Math.ceil(26 / hourPx));
    const mids = midnights(start, end + 1);
    const label = (xx: number, y: number, text: string, anchor: 'start' | 'end' = 'start') => <text x={xx} y={y} className="ax halo" textAnchor={anchor}>{text}</text>;
    const sym = (Icon: IconType, title: string, [y0, y1]: readonly [number, number]) => (
      <g className="row-sym"><title>{title}</title><rect x={1} y={(y0 + y1) / 2 - 8} width={16} height={16} rx={3} /><Icon x={3} y={(y0 + y1) / 2 - 6} size={12} /></g>
    );
    const arrow = (key: number, xx: number, y: number, dir: number, w: number) => (
      <g key={key} transform={`translate(${xx} ${y}) rotate(${dir + 180})`}><path d="M0 -5 L0 5 M-2.8 -1.8 L0 -5.5 L2.8 -1.8" className="arrow" strokeWidth={w} /></g>
    );
    const visible = (t: number) => t >= start && t <= end;
    const dirY = (ROWS.dir[0] + ROWS.dir[1]) / 2;
    const noData = !series || mt.length === 0;

    return (
      <>
        <defs>
          <linearGradient id="st-wind" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yW(0)} y2={yW(wMax)}>
            {scaleStops(S.wind, 0, wMax).map((st, i) => <stop key={i} offset={st.offset} stopColor={st.color} />)}
          </linearGradient>
          <linearGradient id="st-temp" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yT(tLo)} y2={yT(tHi)}>
            {scaleStops(S.temperature, tLo, tHi).map((st, i) => <stop key={i} offset={st.offset} stopColor={st.color} />)}
          </linearGradient>
          <linearGradient id="st-depth" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yD(0)} y2={yD(dMax)}>
            {scaleStops(S.snowDepth, 0, dMax).map((st, i) => <stop key={i} offset={st.offset} stopColor={st.color} />)}
          </linearGradient>
        </defs>
        <rect x={0} y={0} width={x(now)} height={H} className="past" />
        {mids.map((d) => <line key={d} x1={x(d)} x2={x(d)} y1={0} y2={H} className={new Date(d).getDay() === 1 ? 'grid strong' : 'grid'} />)}

        {/* temperature */}
        <rect x={0} y={ROWS.temp[0]} width={W} height={ROWS.temp[1] - ROWS.temp[0]} fill="url(#st-temp)" opacity={0.3} />
        <line x1={0} x2={W} y1={yT(0)} y2={yT(0)} className="zero" />
        <path d={linePath(fx, fTemp.map(yT))} className="main fc" />
        <path d={linePath(mx, mTemp.map(yT))} className="main" />
        {label(LX, ROWS.temp[0] + 8, `${tHi}°`)}{label(LX, yT(0) - 2, '0°')}{tLo < 0 && label(LX, ROWS.temp[1] - 1, `${tLo}°`)}

        {/* wind direction: measured up to now, forecast after */}
        {mt.map((t, i) => i % every === 0 && visible(t) && Number.isFinite(mDir[i]) && arrow(t, mx[i], dirY, mDir[i], Math.min(2.4, 0.8 + (mWind[i] || 0) / 8)))}
        {ft.map((t, i) => i % every === 0 && t > now && visible(t) && Number.isFinite(fDir[i]) && arrow(t, fx[i], dirY, fDir[i], Math.min(2.4, 0.8 + (fWind[i] || 0) / 8)))}

        {/* wind: measured as an area, forecast dashed, gusts dotted */}
        <path d={areaPath(mx, mWind.map(yW), yW(0))} fill="url(#st-wind)" />
        <path d={linePath(mx, mWind.map(yW))} className="main thin" />
        <path d={linePath(mx, mGust.map(yW))} className="dots" />
        <path d={areaPath(fx.filter((_, i) => ft[i] >= now), fWind.filter((_, i) => ft[i] >= now).map(yW), yW(0))} fill="url(#st-wind)" opacity={0.5} />
        <path d={linePath(fx, fWind.map(yW))} className="main thin fc" />
        <path d={linePath(fx, fGust.map(yW))} className="dots fc" />
        <line x1={0} x2={W} y1={yW(0)} y2={yW(0)} className="base" />
        {label(LX, ROWS.wind[0] + 8, `${wMax} m/s`)}

        {/* precipitation per hour: measured (all as water) dark, the forecast's snow and rain in their colours */}
        {ft.map((t, i) => {
          const sr = rate(fSnow[i], i), rr = rate(fRain[i], i);
          if (!(sr > 0 || rr > 0) || t < now) return null;
          const xa = x(t - step(i)), w = Math.max(0.6, x(t) - xa - 0.4);
          return (
            <g key={t}>
              {sr > 0 && <rect x={xa} y={yP(sr)} width={w} height={yP(0) - yP(sr)} fill={SNOW} />}
              {rr > 0 && <rect x={xa} y={yP(sr + rr)} width={w} height={yP(0) - yP(rr)} fill={RAIN} />}
            </g>
          );
        })}
        {mt.map((t, i) => mPrec[i] > 0 && visible(t) && (
          <rect key={t} x={x(t - HOUR)} y={yP(mPrec[i])} width={Math.max(0.6, hourPx - 0.4)} height={yP(0) - yP(mPrec[i])} className="measured-bar" />
        ))}
        <line x1={0} x2={W} y1={yP(0)} y2={yP(0)} className="base" />
        {label(LX, ROWS.prec[0] + 8, `${pMax} mm/h`)}

        {/* snow depth: measured only */}
        <path d={areaPath(mx, mDepth.map(yD), yD(0))} fill="url(#st-depth)" />
        <path d={linePath(mx, mDepth.map(yD))} className="main thin" />
        <line x1={0} x2={W} y1={yD(0)} y2={yD(0)} className="base" />
        {label(LX, ROWS.depth[0] + 8, `${dMax} cm`)}
        {!finite(mDepth).length && <text x={W / 2} y={(ROWS.depth[0] + ROWS.depth[1]) / 2 + 3} className="ax nodata" textAnchor="middle">{series ? 'no snow depth measured here' : ''}</text>}

        {noData && <text x={x(now) / 2} y={H / 2} className="ax nodata" textAnchor="middle">{series ? 'nothing measured in this span' : 'loading measurements…'}</text>}
        {start < now - 14 * DAY && <text x={x(now - 14 * DAY) / 2} y={14} className="ax nodata" textAnchor="middle">kept 14 days</text>}

        {sym(FIELD_SYMBOLS.temperature.icon, 'Temperature: measured (solid), forecast (dashed)', ROWS.temp)}
        {sym(OVERLAY_SYMBOLS.arrows.icon, 'Wind direction: where the wind blows to', ROWS.dir)}
        {sym(FIELD_SYMBOLS.wind.icon, 'Wind: measured (solid, shaded), forecast (dashed); gusts dotted', ROWS.wind)}
        {sym(FIELD_SYMBOLS.precip.icon, 'Precipitation per hour, mm of water: measured (dark), forecast snow and rain (colours)', ROWS.prec)}
        {sym(FIELD_SYMBOLS.snowDepth.icon, 'Snow depth, measured', ROWS.depth)}

        <line x1={x(now)} x2={x(now)} y1={0} y2={H} className="nowline" />
      </>
    );
  }, [W, range, series, grid, S]);

  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = start + ((e.clientX - r.left) / r.width) * (end - start);
    onTime(Math.round(Math.min(end, Math.max(start, t)) / HOUR) * HOUR);
  };

  if (W < 50) return null;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="chart flat" role="img" aria-label="Measured at the station, then the forecast there"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }} onPointerMove={(e) => e.buttons && pick(e)}>
      {body}
      {time >= start && time <= end && <line x1={x(time)} x2={x(time)} y1={0} y2={H} className="cursor" />}
    </svg>
  );
}
