// The conditions at a point over the time slider's whole span, drawn on the slider's own time axis: it sits right
// under the track, so the thumb, "now" and the days line up. Past = daily history (bars per day), future = the
// hourly forecast (lines). Each row holds one quantity on both sides, marked by its symbol at the left edge (named on
// hover): temperature, wind direction right above wind speed, precipitation, snow depth (the snow model's days; it has
// no forecast past them) and the freezing level against this point's elevation (forecast only: no history). Tap or
// drag to move the time.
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
  dayStart,
  rgbaCss,
  sampleField,
  sampleGrid,
  scaleColor,
  type DailyGrid,
  type DailyVariable,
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
export const POINT_ROWS = {
  temp: [4, 56],
  dir: [62, 76],
  wind: [78, 120],
  prec: [126, 156],
  depth: [162, 194],
  fl: [200, 240],
} as const;
const H = 244;

type Props = {
  width: number;
  scale: TimeScale;
  grid: WeatherGrid;
  /** Other models, thin and grey: their spread is the forecast's uncertainty. */
  others: WeatherGrid[];
  daily: DailyGrid[];
  point: { lat: number; lon: number };
  elevation?: number;
  onTime: (t: number) => void;
};

export function PointTimeline({ width: W, scale, grid, others, daily, point, elevation, onTime }: Props) {
  const S = useScales();
  const { start, end, now, forecastStart } = scale.range;
  const x = (t: number) => scale.at(t) * W;

  // Everything but the cursor, drawn once per point and input: an hour step only moves the cursor line.
  const body = useMemo(() => {
    const rows = POINT_ROWS;

    // Forecast, hourly then 3-hourly.
    const times = grid.times.map(Date.parse);
    const xs = times.map(x);
    const step = (i: number) => (i === 0 ? HOUR : times[i] - times[i - 1]);
    const s = (g: WeatherGrid, v: WeatherVariable) => g.times.map((_, i) => sampleGrid(g, v, i, point.lat, point.lon));
    const temp = s(grid, 'temperature'),
      wind = s(grid, 'windSpeed'),
      gust = s(grid, 'windGust'),
      dir = s(grid, 'windDirection');
    const snow = s(grid, 'snowfall'),
      rain = s(grid, 'rain'),
      fl = s(grid, 'freezingLevel');
    const otherTemps = others.map((g) => ({ g, v: s(g, 'temperature') }));
    const rate = (a: number, i: number) => (Number.isFinite(a) ? a / (step(i) / HOUR) : 0);

    // History: whole days before the forecast starts (the last one cut where the forecast takes over).
    const hist = [...new Set(daily.flatMap((g) => g.days))]
      .sort()
      .map((d) => ({ d, a: dayStart(d), b: Math.min(dayStart(d) + DAY, forecastStart) }))
      .filter((h) => h.a < forecastStart && h.b > start);
    const at = (v: DailyVariable) => {
      const g = daily.find((d) => d.values[v]);
      return hist.map(({ d }) => {
        const i = g?.days.indexOf(d) ?? -1;
        return g && i >= 0 ? sampleField(g, g.values[v]![i], point.lat, point.lon) : NaN;
      });
    };
    const tmin = at('temperatureMin'),
      tmax = at('temperatureMax'),
      wmax = at('windSpeedMax'),
      wdir = at('windDirectionDominant');
    const dsnow = at('snowfallSum'),
      drain = at('rainSum');
    // Snow depth: every day the snow model has, its own days ahead included.
    const depthGrid = daily.find((d) => d.values.snowDepth);
    const depthDays = (depthGrid?.days ?? [])
      .map((d, i) => ({
        c: dayStart(d) + DAY / 2,
        v: sampleField(depthGrid!, depthGrid!.values.snowDepth![i], point.lat, point.lon),
      }))
      .filter((d) => d.c > start && d.c < end && Number.isFinite(d.v));
    const depth = depthDays.map((d) => d.v);
    const depthEnd = depthDays.length ? depthDays[depthDays.length - 1].c + DAY / 2 : start;

    // Shared value axes: the same temperature is at the same height in the past and the future.
    const allT = finite([...temp, ...tmin, ...tmax, ...otherTemps.flatMap((o) => o.v)]);
    const tLo = Math.floor(Math.min(0, ...allT) / 5) * 5,
      tHi = Math.ceil(Math.max(0, ...allT) / 5) * 5 || 5;
    const yT = lin(tLo, tHi, rows.temp[1], rows.temp[0]);
    const wMax = niceCeil(Math.max(10, ...finite(gust), ...finite(wind), ...finite(wmax)), 10);
    const yW = lin(0, wMax, rows.wind[1], rows.wind[0]);
    // Precipitation as a rate per hour, so a day's bar and an hour's bar of the same area hold the same amount.
    const dayRate = (v: number, k: number) => (Number.isFinite(v) ? v / ((hist[k].b - hist[k].a) / HOUR) : 0);
    const pMax = niceCeil(
      Math.max(
        0.5,
        ...snow.map(rate),
        ...rain.map(rate),
        ...hist.map((_, k) => dayRate(dsnow[k], k) + dayRate(drain[k], k)),
      ),
      0.5,
    );
    const yP = lin(0, pMax, rows.prec[1], rows.prec[0]);
    const dMax = niceCeil(Math.max(50, ...finite(depth)), 50);
    const yD = lin(0, dMax, rows.depth[1], rows.depth[0]);
    const fMax = niceCeil(Math.max(500, ...finite(fl), elevation ?? 0) + 100, 500);
    const yF = lin(0, fMax, rows.fl[1], rows.fl[0]);
    const xf = x(forecastStart);

    const SNOW = solid(S.snow.stops[3][1]),
      RAIN = solid(S.rain.stops[3][1]);

    // Direction arrows at least 26 px apart.
    const arrowAt = spaced(xs, 26);
    const dirY = (rows.dir[0] + rows.dir[1]) / 2;
    const bar = (k: number) => {
      const a = x(hist[k].a),
        b = x(hist[k].b);
      return { a: a + 1, w: Math.max(1, b - a - 2), c: (a + b) / 2, narrow: Math.min(8, (b - a) / 3) };
    };

    // A day's arrow needs 12 px: where days are narrower (far back, on a phone), some are left out.
    const dayArrowAt = spaced(
      hist.map((_, k) => bar(k).c),
      12,
    );

    return (
      <>
        <defs>
          <ScaleGradient id="pt-wind" scale={S.wind} lo={0} hi={wMax} y0={yW(0)} y1={yW(wMax)} />
          <ScaleGradient id="pt-temp" scale={S.temperature} lo={tLo} hi={tHi} y0={yT(tLo)} y1={yT(tHi)} />
          <ScaleGradient id="pt-depth" scale={S.snowDepth} lo={0} hi={dMax} y0={yD(0)} y1={yD(dMax)} />
        </defs>

        {/* the past hatched like the track; days; the 3-hourly part shaded */}
        <Days x={x} scale={scale} pastEnd={forecastStart} height={H} />
        {times.length > 72 && <rect x={xs[72]} y={0} width={W - xs[72]} height={H} className="coarse" />}

        {/* temperature: colours behind, 0 °C dashed */}
        <rect
          x={0}
          y={rows.temp[0]}
          width={W}
          height={rows.temp[1] - rows.temp[0]}
          fill="url(#pt-temp)"
          opacity={0.3}
        />
        <line x1={0} x2={W} y1={yT(0)} y2={yT(0)} className="zero" />
        {hist.map(
          (h, k) =>
            Number.isFinite(tmin[k]) &&
            Number.isFinite(tmax[k]) && (
              <rect
                key={h.d}
                x={bar(k).c - bar(k).narrow / 2}
                y={yT(tmax[k])}
                width={bar(k).narrow}
                height={Math.max(1, yT(tmin[k]) - yT(tmax[k]))}
                fill={rgbaCss(scaleColor(S.temperature, (tmin[k] + tmax[k]) / 2))}
                stroke="var(--fg)"
                strokeWidth={0.6}
              />
            ),
        )}
        {otherTemps.map(({ g, v }) => (
          <path
            key={g.model.id}
            d={linePath(
              g.times.map((t) => x(Date.parse(t))),
              v.map(yT),
            )}
            className="ghost"
          />
        ))}
        <path d={linePath(xs, temp.map(yT))} className="main" />
        <Label x={LX} y={rows.temp[0] + 8} text={`${tHi}°`} />
        <Label x={LX} y={yT(0) - 2} text="0°" />
        {tLo < 0 && <Label x={LX} y={rows.temp[1] - 1} text={`${tLo}°`} />}

        {/* wind direction (where it blows to) and speed: day maxima as bars, then the forecast as an area, gusts dotted */}
        {hist.map(
          (h, k) =>
            dayArrowAt[k] &&
            Number.isFinite(wdir[k]) &&
            wmax[k] >= 5 && <Arrow key={h.d} x={bar(k).c} y={dirY} dir={wdir[k]} weight={1.3} />,
        )}
        {times.map(
          (tm, i) =>
            arrowAt[i] &&
            Number.isFinite(dir[i]) && <Arrow key={tm} x={xs[i]} y={dirY} dir={dir[i]} weight={arrowWeight(wind[i])} />,
        )}
        {hist.map(
          (h, k) =>
            Number.isFinite(wmax[k]) && (
              <rect
                key={h.d}
                x={bar(k).a}
                y={yW(wmax[k])}
                width={bar(k).w}
                height={yW(0) - yW(wmax[k])}
                fill={rgbaCss(scaleColor(S.wind, wmax[k]))}
                stroke="var(--fg)"
                strokeWidth={0.4}
              />
            ),
        )}
        <path d={areaPath(xs, wind.map(yW), yW(0))} fill="url(#pt-wind)" />
        <path d={linePath(xs, wind.map(yW))} className="main thin" />
        <path d={linePath(xs, gust.map(yW))} className="dots" />
        <line x1={0} x2={W} y1={yW(0)} y2={yW(0)} className="base" />
        <Label x={LX} y={rows.wind[0] + 8} text={`${wMax} m/s`} />

        {/* precipitation rate: snow below, rain on top; day totals written over the history bars */}
        {hist.map((h, k) => {
          const sr = dayRate(dsnow[k], k),
            rr = dayRate(drain[k], k),
            b = bar(k);
          return (
            <g key={h.d}>
              <PrecipBar x={b.a} w={b.w} snow={sr} rain={rr} y={yP} snowColor={SNOW} rainColor={RAIN} />
              {dsnow[k] >= 1 && b.w > 16 && (
                <text x={b.c} y={Math.min(yP(sr + rr), rows.prec[1]) - 2} className="ax" textAnchor="middle">
                  {Math.round(dsnow[k])}
                </text>
              )}
            </g>
          );
        })}
        {times.map((tm, i) => {
          const xa = x(tm - step(i));
          return (
            <PrecipBar
              key={tm}
              x={xa}
              w={Math.max(0.6, x(tm) - xa - 0.4)}
              snow={rate(snow[i], i)}
              rain={rate(rain[i], i)}
              y={yP}
              snowColor={SNOW}
              rainColor={RAIN}
            />
          );
        })}
        <line x1={0} x2={W} y1={yP(0)} y2={yP(0)} className="base" />
        <Label x={LX} y={rows.prec[0] + 8} text={`${pMax} /h`} />

        {/* snow depth (snow model), as far as its days go */}
        <path
          d={areaPath(
            depthDays.map((d) => x(d.c)),
            depth.map(yD),
            yD(0),
          )}
          fill="url(#pt-depth)"
        />
        <path
          d={linePath(
            depthDays.map((d) => x(d.c)),
            depth.map(yD),
          )}
          className="main thin"
        />
        <line x1={0} x2={W} y1={yD(0)} y2={yD(0)} className="base" />
        <Label x={LX} y={rows.depth[0] + 8} text={`${dMax} cm`} />
        <Hint x0={x(depthEnd)} x1={W} y={(rows.depth[0] + rows.depth[1]) / 2 + 3} text="no snow depth forecast" />

        {/* freezing level (forecast only), blue above it = below 0 °C, against this point's elevation */}
        <path d={areaPath(xs, fl.map(yF), rows.fl[0])} className="frozen" />
        <path d={linePath(xs, fl.map(yF))} className="main thin" />
        {elevation != null && (
          <>
            <line x1={xf} x2={W} y1={yF(elevation)} y2={yF(elevation)} className="here" />
            <Label x={W - 3} y={yF(elevation) - 2} text={`here ${Math.round(elevation)} m`} anchor="end" />
          </>
        )}
        <line x1={0} x2={W} y1={rows.fl[1]} y2={rows.fl[1]} className="base" />
        <Label x={LX} y={rows.fl[0] + 8} text={`${fMax} m`} />
        <Hint x0={LX + 40} x1={xf} y={(rows.fl[0] + rows.fl[1]) / 2 + 3} text="no freezing level history" />

        <RowSymbol
          icon={FIELD_SYMBOLS.temperature.icon}
          title="Temperature: day range (past), hourly with other models in grey (forecast)"
          row={rows.temp}
        />
        <RowSymbol icon={OVERLAY_SYMBOLS.arrows.icon} title="Wind direction: where the wind blows to" row={rows.dir} />
        <RowSymbol
          icon={FIELD_SYMBOLS.wind.icon}
          title="Wind speed: day maximum (past), hourly with gusts dotted (forecast)"
          row={rows.wind}
        />
        <RowSymbol
          icon={FIELD_SYMBOLS.snow.icon}
          title="Precipitation per hour: snow, rain on top; numbers are cm of snow per day"
          row={rows.prec}
        />
        <RowSymbol icon={FIELD_SYMBOLS.snowDepth.icon} title="Snow depth (snow model)" row={rows.depth} />
        <RowSymbol
          icon={FIELD_SYMBOLS.freezingLevel.icon}
          title="Freezing level: blue = below 0 °C; dashed = this point"
          row={rows.fl}
        />

        <NowLine x={x(now)} height={H} />
      </>
    );
  }, [W, scale, grid, others, daily, point.lat, point.lon, elevation, S]);

  return (
    <TimeChart width={W} height={H} scale={scale} label="Conditions at the point over time" onTime={onTime}>
      {body}
    </TimeChart>
  );
}
