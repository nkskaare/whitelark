// Forecast at a point as one compact graph: wind direction, temperature, precipitation, wind, freezing level.
// Same time axis for all rows; the cursor is the time slider's time, and tapping the graph moves it.
import { useRef } from 'react';
import { DEFAULT_SCALES, sampleGrid, type WeatherGrid, type WeatherVariable } from '@snowy/core';
import { areaPath, dayLabel, finite, lin, linePath, midnights, niceCeil, scaleStops } from './chart';

const HOUR = 3600e3;
const W = 316, L = 30, R = 4;
const SNOW = DEFAULT_SCALES.snow.stops[3][1].slice(0, 7), RAIN = DEFAULT_SCALES.rain.stops[3][1].slice(0, 7);

type Props = {
  grid: WeatherGrid;
  /** Other models, drawn thin and grey: their spread is the forecast's uncertainty. */
  others: WeatherGrid[];
  point: { lat: number; lon: number };
  elevation?: number;
  time: number;
  onTime: (t: number) => void;
};

export function Meteogram({ grid, others, point, elevation, time, onTime }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const times = grid.times.map(Date.parse);
  const t0 = times[0] - HOUR, t1 = times[times.length - 1];
  const x = lin(t0, t1, L, W - R);
  const s = (g: WeatherGrid, v: WeatherVariable) => g.times.map((_, i) => sampleGrid(g, v, i, point.lat, point.lon));
  const xs = times.map(x);
  const step = (i: number) => (i === 0 ? HOUR : times[i] - times[i - 1]);

  // Rows, top to bottom.
  const rows = { dir: [0, 14], temp: [18, 76], prec: [82, 116], wind: [122, 168], fl: [174, 222] } as const;
  const H = 236;

  const temp = s(grid, 'temperature');
  const otherTemps = others.map((g) => ({ g, v: s(g, 'temperature') }));
  const allT = finite([...temp, ...otherTemps.flatMap((o) => o.v)]);
  const tLo = Math.floor(Math.min(0, ...allT) / 5) * 5, tHi = Math.ceil(Math.max(0, ...allT) / 5) * 5 || 5;
  const yT = lin(tLo, tHi, rows.temp[1], rows.temp[0]);

  const snow = s(grid, 'snowfall'), rain = s(grid, 'rain');
  const rate = (a: number, i: number) => (Number.isFinite(a) ? a / (step(i) / HOUR) : 0);
  const pMax = niceCeil(Math.max(...snow.map(rate), ...rain.map(rate)), 1);
  const yP = lin(0, pMax, rows.prec[1], rows.prec[0]);

  const wind = s(grid, 'windSpeed'), gust = s(grid, 'windGust'), dir = s(grid, 'windDirection');
  const wMax = niceCeil(Math.max(10, ...finite(gust), ...finite(wind)), 10);
  const yW = lin(0, wMax, rows.wind[1], rows.wind[0]);

  const fl = s(grid, 'freezingLevel');
  const fMax = niceCeil(Math.max(...finite(fl), elevation ?? 0, 500) + 100, 500);
  const yF = lin(0, fMax, rows.fl[1], rows.fl[0]);

  const pick = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const t = t0 + ((px - L) / (W - R - L)) * (t1 - t0);
    onTime(Math.round(Math.min(t1, Math.max(times[0], t)) / HOUR) * HOUR);
  };

  const days = midnights(t0, t1);
  const cursor = time >= t0 && time <= t1 ? x(time) : undefined;
  const label = (y: number, text: string, anchor: 'start' | 'end' = 'end') =>
    <text x={anchor === 'end' ? L - 3 : L + 2} y={y} className="ax" textAnchor={anchor}>{text}</text>;

  return (
    <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Forecast graph"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }}
      onPointerMove={(e) => e.buttons && pick(e)}>
      <defs>
        <linearGradient id="mg-wind" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yW(0)} y2={yW(wMax)}>
          {scaleStops(DEFAULT_SCALES.wind, 0, wMax).map((st, i) => <stop key={i} offset={st.offset} stopColor={st.color} />)}
        </linearGradient>
        <linearGradient id="mg-temp" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yT(tLo)} y2={yT(tHi)}>
          {scaleStops(DEFAULT_SCALES.temperature, tLo, tHi).map((st, i) => <stop key={i} offset={st.offset} stopColor={st.color} />)}
        </linearGradient>
      </defs>

      {/* days */}
      {days.map((d) => <line key={d} x1={x(d)} x2={x(d)} y1={0} y2={H - 12} className="grid" />)}
      {[t0, ...days].map((d, i, all) => {
        const end = all[i + 1] ?? t1; // first and last days are partial
        return x(end) - x(d) > 22 && <text key={d} x={(x(d) + x(end)) / 2} y={H - 2} className="ax" textAnchor="middle">{dayLabel((d + end) / 2)}</text>;
      })}
      {times.length > 72 && <rect x={x(times[72])} y={0} width={W - R - x(times[72])} height={H - 12} className="coarse" />}

      {/* wind direction: an arrow every 12 h, pointing where the wind blows */}
      {times.map((tm, i) => new Date(tm).getUTCHours() % 12 === 0 && Number.isFinite(dir[i]) && (
        <g key={tm} transform={`translate(${xs[i]} 7) rotate(${dir[i] + 180})`}>
          <path d="M0 -5 L0 5 M-2.8 -1.8 L0 -5.5 L2.8 -1.8" className="arrow" strokeWidth={Math.min(2.4, 0.8 + (wind[i] || 0) / 8)} />
        </g>
      ))}

      {/* temperature: absolute colours behind, 0 °C line, other models grey */}
      <rect x={L} y={rows.temp[0]} width={W - R - L} height={rows.temp[1] - rows.temp[0]} fill="url(#mg-temp)" opacity={0.35} />
      <line x1={L} x2={W - R} y1={yT(0)} y2={yT(0)} className="zero" />
      {otherTemps.map(({ g, v }) => <path key={g.model.id} d={linePath(g.times.map((t) => x(Date.parse(t))), v.map(yT))} className="ghost" />)}
      <path d={linePath(xs, temp.map(yT))} className="main" />
      {yT(0) - rows.temp[0] > 12 && label(rows.temp[0] + 7, `${tHi}°`)}{label(yT(0) + 3, '0°')}{tLo < 0 && label(rows.temp[1], `${tLo}°`)}

      {/* precipitation: rate per hour, so wider 3-hourly bars keep the same area for the same amount */}
      {times.map((tm, i) => {
        const xa = x(tm - step(i)) + 0.3, w = Math.max(0.6, x(tm) - x(tm - step(i)) - 0.6);
        const sr = rate(snow[i], i), rr = rate(rain[i], i);
        return (sr > 0 || rr > 0) && (
          <g key={tm}>
            {sr > 0 && <rect x={xa} y={yP(sr)} width={w} height={yP(0) - yP(sr)} fill={SNOW} />}
            {rr > 0 && <rect x={xa} y={yP(sr + rr)} width={w} height={yP(0) - yP(rr)} fill={RAIN} />}
          </g>
        );
      })}
      <line x1={L} x2={W - R} y1={yP(0)} y2={yP(0)} className="base" />
      {label(rows.prec[0] + 7, `${pMax}`)}{label(rows.prec[1], '/h')}

      {/* wind: area in the absolute wind colours, gusts dotted */}
      <path d={areaPath(xs, wind.map(yW), yW(0))} fill="url(#mg-wind)" />
      <path d={linePath(xs, wind.map(yW))} className="main thin" />
      <path d={linePath(xs, gust.map(yW))} className="dots" />
      <line x1={L} x2={W - R} y1={yW(0)} y2={yW(0)} className="base" />
      {label(rows.wind[0] + 7, `${wMax}`)}{label(rows.wind[1], 'm/s')}

      {/* freezing level vs. this point: blue above the line = below 0 °C, as on the map */}
      <path d={areaPath(xs, fl.map(yF), rows.fl[0])} className="frozen" />
      <path d={linePath(xs, fl.map(yF))} className="main thin" />
      {elevation != null && <>
        <line x1={L} x2={W - R} y1={yF(elevation)} y2={yF(elevation)} className="here" />
        <text x={W - R - 2} y={yF(elevation) - 2} className="ax" textAnchor="end">{elevation} m</text>
      </>}
      <line x1={L} x2={W - R} y1={yF(0)} y2={yF(0)} className="base" />
      {label(rows.fl[0] + 7, `${fMax}`)}{label(rows.fl[1], '0 m')}

      {cursor !== undefined && <line x1={cursor} x2={cursor} y1={0} y2={H - 12} className="cursor" />}
    </svg>
  );
}
