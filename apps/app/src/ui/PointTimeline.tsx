// The conditions at a point over the time slider's whole span, drawn on the slider's own time axis: it sits right
// under the track, so the thumb, "now" and the days line up. Past = daily history (bars per day), future = the
// hourly forecast (lines). Rows: wind direction, temperature, wind, precipitation, then snow depth (past) and the
// freezing level against this point's elevation (future). Tap or drag to move the time.
import {
  dayStart, rgbaCss, sampleField, sampleGrid, scaleColor,
  type DailyGrid, type DailyVariable, type TimeRange, type WeatherGrid, type WeatherVariable,
} from '@snowy/core';
import { useScales, solid } from '../scales';
import { areaPath, finite, lin, linePath, niceCeil, scaleStops } from './chart';

const HOUR = 3600e3, DAY = 24 * HOUR;
export const POINT_ROWS = { dir: [0, 14], temp: [18, 70], wind: [76, 120], prec: [126, 156], low: [162, 204] } as const;
const H = 208;

type Props = {
  width: number;
  range: TimeRange;
  grid: WeatherGrid;
  /** Other models, thin and grey: their spread is the forecast's uncertainty. */
  others: WeatherGrid[];
  daily: DailyGrid[];
  point: { lat: number; lon: number };
  elevation?: number;
  time: number;
  onTime: (t: number) => void;
};

export function PointTimeline({ width: W, range, grid, others, daily, point, elevation, time, onTime }: Props) {
  const S = useScales();
  const { start, end, now, forecastStart } = range;
  const x = lin(start, end, 0, W);
  const rows = POINT_ROWS;

  // Forecast, hourly then 3-hourly.
  const times = grid.times.map(Date.parse);
  const xs = times.map(x);
  const step = (i: number) => (i === 0 ? HOUR : times[i] - times[i - 1]);
  const s = (g: WeatherGrid, v: WeatherVariable) => g.times.map((_, i) => sampleGrid(g, v, i, point.lat, point.lon));
  const temp = s(grid, 'temperature'), wind = s(grid, 'windSpeed'), gust = s(grid, 'windGust'), dir = s(grid, 'windDirection');
  const snow = s(grid, 'snowfall'), rain = s(grid, 'rain'), fl = s(grid, 'freezingLevel');
  const otherTemps = others.map((g) => ({ g, v: s(g, 'temperature') }));
  const rate = (a: number, i: number) => (Number.isFinite(a) ? a / (step(i) / HOUR) : 0);

  // History: whole days before the forecast starts (the last one cut where the forecast takes over).
  const hist = [...new Set(daily.flatMap((g) => g.days))].sort()
    .map((d) => ({ d, a: dayStart(d), b: Math.min(dayStart(d) + DAY, forecastStart) }))
    .filter((h) => h.a < forecastStart && h.b > start);
  const at = (v: DailyVariable) => {
    const g = daily.find((d) => d.values[v]);
    return hist.map(({ d }) => {
      const i = g?.days.indexOf(d) ?? -1;
      return g && i >= 0 ? sampleField(g, g.values[v]![i], point.lat, point.lon) : NaN;
    });
  };
  const tmin = at('temperatureMin'), tmax = at('temperatureMax'), wmax = at('windSpeedMax'), wdir = at('windDirectionDominant');
  const dsnow = at('snowfallSum'), drain = at('rainSum'), depth = at('snowDepth');

  // Shared value axes: the same temperature is at the same height in the past and the future.
  const allT = finite([...temp, ...tmin, ...tmax, ...otherTemps.flatMap((o) => o.v)]);
  const tLo = Math.floor(Math.min(0, ...allT) / 5) * 5, tHi = Math.ceil(Math.max(0, ...allT) / 5) * 5 || 5;
  const yT = lin(tLo, tHi, rows.temp[1], rows.temp[0]);
  const wMax = niceCeil(Math.max(10, ...finite(gust), ...finite(wind), ...finite(wmax)), 10);
  const yW = lin(0, wMax, rows.wind[1], rows.wind[0]);
  // Precipitation as a rate per hour, so a day's bar and an hour's bar of the same area hold the same amount.
  const dayRate = (v: number, k: number) => (Number.isFinite(v) ? v / ((hist[k].b - hist[k].a) / HOUR) : 0);
  const pMax = niceCeil(Math.max(0.5, ...snow.map(rate), ...rain.map(rate), ...hist.map((_, k) => dayRate(dsnow[k], k) + dayRate(drain[k], k))), 0.5);
  const yP = lin(0, pMax, rows.prec[1], rows.prec[0]);
  const dMax = niceCeil(Math.max(50, ...finite(depth)), 50);
  const yD = lin(0, dMax, rows.low[1], rows.low[0]);
  const fMax = niceCeil(Math.max(500, ...finite(fl), elevation ?? 0) + 100, 500);
  const yF = lin(0, fMax, rows.low[1], rows.low[0]);
  const xf = x(forecastStart);

  const SNOW = solid(S.snow.stops[3][1]), RAIN = solid(S.rain.stops[3][1]);

  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const t = start + ((e.clientX - r.left) / r.width) * (end - start);
    onTime(Math.round(Math.min(end, Math.max(start, t)) / HOUR) * HOUR);
  };

  // Direction arrows at least 26 px apart.
  const arrowEvery = Math.max(1, Math.ceil(26 / Math.max(1, x(times[0] + HOUR) - x(times[0]))));
  const mids: number[] = [];
  for (let d = new Date(start); d.getTime() <= end; d.setDate(d.getDate() + 1)) {
    d.setHours(0, 0, 0, 0);
    if (d.getTime() > start) mids.push(d.getTime());
  }
  const label = (xx: number, y: number, text: string, anchor: 'start' | 'end' = 'start') =>
    <text x={xx} y={y} className="ax halo" textAnchor={anchor}>{text}</text>;
  const bar = (k: number) => {
    const a = x(hist[k].a), b = x(hist[k].b);
    return { a: a + 1, w: Math.max(1, b - a - 2), c: (a + b) / 2, narrow: Math.min(8, (b - a) / 3) };
  };

  if (W < 50) return null;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="chart flat" role="img" aria-label="Conditions at the point over time"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }}
      onPointerMove={(e) => e.buttons && pick(e)}>
      <defs>
        <linearGradient id="pt-wind" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yW(0)} y2={yW(wMax)}>
          {scaleStops(S.wind, 0, wMax).map((st, i) => <stop key={i} offset={st.offset} stopColor={st.color} />)}
        </linearGradient>
        <linearGradient id="pt-temp" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yT(tLo)} y2={yT(tHi)}>
          {scaleStops(S.temperature, tLo, tHi).map((st, i) => <stop key={i} offset={st.offset} stopColor={st.color} />)}
        </linearGradient>
        <linearGradient id="pt-depth" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yD(0)} y2={yD(dMax)}>
          {scaleStops(S.snowDepth, 0, dMax).map((st, i) => <stop key={i} offset={st.offset} stopColor={st.color} />)}
        </linearGradient>
      </defs>

      {/* the past hatched like the track; days; the 3-hourly part shaded */}
      <rect x={0} y={0} width={xf} height={H} className="past" />
      {mids.map((d) => <line key={d} x1={x(d)} x2={x(d)} y1={0} y2={H} className={new Date(d).getDay() === 1 ? 'grid strong' : 'grid'} />)}
      {times.length > 72 && <rect x={xs[72]} y={0} width={W - xs[72]} height={H} className="coarse" />}

      {/* temperature: colours behind, 0 °C dashed */}
      <rect x={0} y={rows.temp[0]} width={W} height={rows.temp[1] - rows.temp[0]} fill="url(#pt-temp)" opacity={0.3} />
      <line x1={0} x2={W} y1={yT(0)} y2={yT(0)} className="zero" />
      {hist.map((h, k) => Number.isFinite(tmin[k]) && Number.isFinite(tmax[k]) && (
        <rect key={h.d} x={bar(k).c - bar(k).narrow / 2} y={yT(tmax[k])} width={bar(k).narrow} height={Math.max(1, yT(tmin[k]) - yT(tmax[k]))}
          fill={rgbaCss(scaleColor(S.temperature, (tmin[k] + tmax[k]) / 2))} stroke="var(--fg)" strokeWidth={0.6} />
      ))}
      {otherTemps.map(({ g, v }) => <path key={g.model.id} d={linePath(g.times.map((t) => x(Date.parse(t))), v.map(yT))} className="ghost" />)}
      <path d={linePath(xs, temp.map(yT))} className="main" />
      {label(3, rows.temp[0] + 8, `${tHi}°`)}{label(3, yT(0) - 2, '0°')}{tLo < 0 && label(3, rows.temp[1] - 1, `${tLo}°`)}

      {/* wind direction (where it blows to) and speed: day maxima as bars, then the forecast as an area, gusts dotted */}
      {hist.map((h, k) => Number.isFinite(wdir[k]) && wmax[k] >= 5 && (
        <g key={h.d} transform={`translate(${bar(k).c} 7) rotate(${wdir[k] + 180})`}>
          <path d="M0 -5 L0 5 M-2.8 -1.8 L0 -5.5 L2.8 -1.8" className="arrow" strokeWidth={1.3} />
        </g>
      ))}
      {times.map((tm, i) => i % arrowEvery === 0 && Number.isFinite(dir[i]) && (
        <g key={tm} transform={`translate(${xs[i]} 7) rotate(${dir[i] + 180})`}>
          <path d="M0 -5 L0 5 M-2.8 -1.8 L0 -5.5 L2.8 -1.8" className="arrow" strokeWidth={Math.min(2.4, 0.8 + (wind[i] || 0) / 8)} />
        </g>
      ))}
      {hist.map((h, k) => Number.isFinite(wmax[k]) && (
        <rect key={h.d} x={bar(k).a} y={yW(wmax[k])} width={bar(k).w} height={yW(0) - yW(wmax[k])}
          fill={rgbaCss(scaleColor(S.wind, wmax[k]))} stroke="var(--fg)" strokeWidth={0.4} />
      ))}
      <path d={areaPath(xs, wind.map(yW), yW(0))} fill="url(#pt-wind)" />
      <path d={linePath(xs, wind.map(yW))} className="main thin" />
      <path d={linePath(xs, gust.map(yW))} className="dots" />
      <line x1={0} x2={W} y1={yW(0)} y2={yW(0)} className="base" />
      {label(3, rows.wind[0] + 8, `${wMax} m/s`)}

      {/* precipitation rate: snow below, rain on top; day totals written over the history bars */}
      {hist.map((h, k) => {
        const sr = dayRate(dsnow[k], k), rr = dayRate(drain[k], k), b = bar(k);
        return (
          <g key={h.d}>
            {sr > 0 && <rect x={b.a} y={yP(sr)} width={b.w} height={yP(0) - yP(sr)} fill={SNOW} />}
            {rr > 0 && <rect x={b.a} y={yP(sr + rr)} width={b.w} height={yP(0) - yP(rr)} fill={RAIN} />}
            {dsnow[k] >= 1 && b.w > 16 && <text x={b.c} y={Math.min(yP(sr + rr), rows.prec[1]) - 2} className="ax" textAnchor="middle">{Math.round(dsnow[k])}</text>}
          </g>
        );
      })}
      {times.map((tm, i) => {
        const xa = x(tm - step(i)), w = Math.max(0.6, x(tm) - xa - 0.4);
        const sr = rate(snow[i], i), rr = rate(rain[i], i);
        return (sr > 0 || rr > 0) && (
          <g key={tm}>
            {sr > 0 && <rect x={xa} y={yP(sr)} width={w} height={yP(0) - yP(sr)} fill={SNOW} />}
            {rr > 0 && <rect x={xa} y={yP(sr + rr)} width={w} height={yP(0) - yP(rr)} fill={RAIN} />}
          </g>
        );
      })}
      <line x1={0} x2={W} y1={yP(0)} y2={yP(0)} className="base" />
      {label(3, rows.prec[0] + 8, `${pMax} /h`)}

      {/* past: snow depth (snow model); future: freezing level, blue above it = below 0 °C, against this point */}
      <path d={areaPath(hist.map((_, k) => bar(k).c), depth.map(yD), yD(0))} fill="url(#pt-depth)" />
      <path d={linePath(hist.map((_, k) => bar(k).c), depth.map(yD))} className="main thin" />
      {label(3, rows.low[0] + 8, `${dMax} cm snow`)}
      <path d={areaPath(xs, fl.map(yF), rows.low[0])} className="frozen" />
      <path d={linePath(xs, fl.map(yF))} className="main thin" />
      {elevation != null && <>
        <line x1={xf} x2={W} y1={yF(elevation)} y2={yF(elevation)} className="here" />
        {label(W - 3, yF(elevation) - 2, `here ${Math.round(elevation)} m`, 'end')}
      </>}
      <line x1={0} x2={W} y1={rows.low[1]} y2={rows.low[1]} className="base" />
      {label(xf + 3, rows.low[0] + 8, `${fMax} m · 0 °C level`)}

      <line x1={x(now)} x2={x(now)} y1={0} y2={H} className="nowline" />
      {time >= start && time <= end && <line x1={x(time)} x2={x(time)} y1={0} y2={H} className="cursor" />}
    </svg>
  );
}
