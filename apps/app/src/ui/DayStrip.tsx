// The last two weeks at a point, day by day: what the snowpack remembers. New snow and rain, snow depth, the
// strongest wind and where it blew from, and the day's temperature range. Tapping a day moves the time slider there.
import { DEFAULT_SCALES, dayStart, rgbaCss, sampleField, scaleColor, type DailyGrid, type DailyVariable } from '@snowy/core';
import { areaPath, finite, lin, linePath, niceCeil, scaleStops } from './chart';

const W = 316, L = 30, R = 4;
const SNOW = DEFAULT_SCALES.snow.stops[3][1].slice(0, 7), RAIN = DEFAULT_SCALES.rain.stops[3][1].slice(0, 7);

export function DayStrip({ daily, point, time, onTime }: {
  daily: DailyGrid[];
  point: { lat: number; lon: number };
  time: number;
  onTime: (t: number) => void;
}) {
  const days = [...new Set(daily.flatMap((g) => g.days))].sort();
  if (!days.length) return null;
  const at = (v: DailyVariable) => {
    const g = daily.find((d) => d.values[v]);
    return days.map((d) => {
      const i = g?.days.indexOf(d) ?? -1;
      return g && i >= 0 ? sampleField(g, g.values[v]![i], point.lat, point.lon) : NaN;
    });
  };
  const bw = (W - R - L) / days.length;
  const x = (i: number) => L + i * bw;
  const xc = (i: number) => x(i) + bw / 2;
  const rows = { prec: [2, 40], depth: [46, 80], wind: [86, 124], temp: [130, 170] } as const;
  const H = 184;

  const snow = at('snowfallSum'), rain = at('rainSum');
  const pMax = niceCeil(Math.max(...finite(snow.map((s, i) => (s || 0) + (rain[i] || 0)))), 5);
  const yP = lin(0, pMax, rows.prec[1], rows.prec[0]);

  const depth = at('snowDepth');
  const dMax = niceCeil(Math.max(...finite(depth), 50), 50);
  const yD = lin(0, dMax, rows.depth[1], rows.depth[0]);

  const wind = at('windSpeedMax'), dir = at('windDirectionDominant');
  const wMax = niceCeil(Math.max(...finite(wind), 10), 10);
  const yW = lin(0, wMax, rows.wind[1], rows.wind[0] + 8);

  const tmin = at('temperatureMin'), tmax = at('temperatureMax');
  const allT = finite([...tmin, ...tmax]);
  const tLo = Math.floor(Math.min(0, ...allT) / 5) * 5, tHi = Math.ceil(Math.max(0, ...allT) / 5) * 5 || 5;
  const yT = lin(tLo, tHi, rows.temp[1], rows.temp[0]);

  const today = new Date().toLocaleDateString('sv');
  const sel = days.indexOf(new Date(time).toLocaleDateString('sv'));
  const forecastFrom = days.findIndex((d) => d > today);
  const label = (y: number, text: string) => <text x={L - 3} y={y} className="ax" textAnchor="end">{text}</text>;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Recent days graph"
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const i = Math.floor((((e.clientX - r.left) / r.width) * W - L) / bw);
        if (i >= 0 && i < days.length) onTime(dayStart(days[i]) + 12 * 3600e3);
      }}>
      <defs>
        <linearGradient id="ds-depth" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yD(0)} y2={yD(dMax)}>
          {scaleStops(DEFAULT_SCALES.snowDepth, 0, dMax).map((st, i) => <stop key={i} offset={st.offset} stopColor={st.color} />)}
        </linearGradient>
      </defs>
      {sel >= 0 && <rect x={x(sel)} y={0} width={bw} height={H - 12} className="selday" />}
      {forecastFrom > 0 && <rect x={x(forecastFrom)} y={0} width={W - R - x(forecastFrom)} height={H - 12} className="coarse" />}
      {days.map((d, i) => {
        const wd = new Date(`${d}T12:00`);
        return (
          <g key={d}>
            {wd.getDay() === 1 && <line x1={x(i)} x2={x(i)} y1={0} y2={H - 12} className="grid" />}
            {(i % 2 === days.length % 2 || d === today) &&
              <text x={xc(i)} y={H - 2} className={d === today ? 'ax today' : 'ax'} textAnchor="middle">{wd.getDate()}</text>}
          </g>
        );
      })}

      {/* new snow and rain per day */}
      {days.map((d, i) => {
        const s = snow[i] || 0, r = rain[i] || 0;
        return (
          <g key={d}>
            {s > 0 && <rect x={x(i) + 1} y={yP(s)} width={bw - 2} height={yP(0) - yP(s)} fill={SNOW} />}
            {r > 0 && <rect x={x(i) + 1} y={yP(s + r)} width={bw - 2} height={yP(0) - yP(r)} fill={RAIN} />}
          </g>
        );
      })}
      <line x1={L} x2={W - R} y1={yP(0)} y2={yP(0)} className="base" />
      {label(rows.prec[0] + 7, `${pMax}`)}{label(rows.prec[1], 'cm')}

      {/* snow depth (seNorge), coloured by the absolute snow-depth scale */}
      <path d={areaPath(days.map((_, i) => xc(i)), depth.map(yD), yD(0))} fill="url(#ds-depth)" />
      <path d={linePath(days.map((_, i) => xc(i)), depth.map(yD))} className="main thin" />
      <line x1={L} x2={W - R} y1={yD(0)} y2={yD(0)} className="base" />
      {label(rows.depth[0] + 7, `${dMax}`)}{label(rows.depth[1], 'cm')}

      {/* strongest wind: bar in the wind colour, arrow showing where it blew */}
      {days.map((d, i) => Number.isFinite(wind[i]) && (
        <g key={d}>
          <rect x={x(i) + 1} y={yW(wind[i])} width={bw - 2} height={yW(0) - yW(wind[i])}
            fill={rgbaCss(scaleColor(DEFAULT_SCALES.wind, wind[i]))} stroke="var(--fg)" strokeWidth={0.4} />
          {Number.isFinite(dir[i]) && wind[i] >= 5 && (
            <g transform={`translate(${xc(i)} ${rows.wind[0] + 4}) rotate(${dir[i] + 180})`}>
              <path d="M0 -4 L0 4 M-2.4 -1.4 L0 -4.4 L2.4 -1.4" className="arrow" strokeWidth={1.2} />
            </g>
          )}
        </g>
      ))}
      <line x1={L} x2={W - R} y1={yW(0)} y2={yW(0)} className="base" />
      {label(rows.wind[0] + 12, `${wMax}`)}{label(rows.wind[1], 'm/s')}

      {/* temperature range per day */}
      <line x1={L} x2={W - R} y1={yT(0)} y2={yT(0)} className="zero" />
      {days.map((d, i) => Number.isFinite(tmin[i]) && Number.isFinite(tmax[i]) && (
        <rect key={d} x={xc(i) - Math.min(3, bw / 3)} y={yT(tmax[i])} width={Math.min(6, (2 * bw) / 3)}
          height={Math.max(1, yT(tmin[i]) - yT(tmax[i]))}
          fill={rgbaCss(scaleColor(DEFAULT_SCALES.temperature, (tmin[i] + tmax[i]) / 2))} stroke="var(--fg)" strokeWidth={0.6} />
      ))}
      {yT(0) - rows.temp[0] > 12 && label(rows.temp[0] + 7, `${tHi}°`)}{label(yT(0) + 3, '0°')}{tLo < 0 && label(rows.temp[1], `${tLo}°`)}
    </svg>
  );
}
