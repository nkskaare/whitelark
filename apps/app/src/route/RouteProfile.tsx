// Elevation profile with everything that changes along the way, on one distance axis: arrival times, freezing level at
// those times, slope classes, slopes matching the day's avalanche problems, and the weather when you get there.
import { useRef } from 'react';
import { rgbaCss, scaleColor } from '@whitelark/core';
import { solid, useScales } from '../scales';
import { areaPath, finite, lin, linePath, niceCeil, scaleStops } from '../ui/chart';
import type { Along } from './along';
import type { RouteProfilePoint } from './profile';
import './RouteProfile.css';

const L = 30,
  R = 4;

export function RouteProfile({
  width: W,
  p,
  along,
  legEnds,
  cursor,
  onCursor,
  photos,
  onPhoto,
  onPlace,
}: {
  /** Drawn at 1 unit = 1 px. */
  width: number;
  p: RouteProfilePoint[];
  along: Along;
  /** Sample index where each route point is. */
  legEnds: number[];
  cursor?: number;
  onCursor: (i: number | undefined) => void;
  photos: { id: string; d: number }[];
  onPhoto: (id: string) => void;
  /** A tap picks a place along the way, instead of opening photos. */
  onPlace?: (p: RouteProfilePoint) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const S = useScales();
  const SNOW = solid(S.snow.stops[3][1]),
    RAIN = solid(S.rain.stops[3][1]);
  const D = p[p.length - 1].d;
  const x = lin(0, D, L, W - R);
  const xs = p.map((s) => x(s.d));
  const rows = {
    clock: [0, 10],
    elev: [12, 102],
    slope: [105, 111],
    danger: [113, 119],
    temp: [126, 166],
    wind: [172, 208],
    prec: [214, 236],
  } as const;
  const H = 250;

  const el = p.map((s) => s.elevation),
    fl = along.fl;
  const lo = Math.max(0, Math.floor((Math.min(...finite(el)) - 100) / 100) * 100);
  const hi = Math.ceil((Math.max(...finite(el)) + 100) / 100) * 100;
  const yE = lin(lo, hi, rows.elev[1], rows.elev[0]);
  const flClamped = fl.map((v) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : NaN));

  const allT = finite(along.temp);
  const tLo = Math.floor(Math.min(0, ...allT) / 5) * 5,
    tHi = Math.ceil(Math.max(0, ...allT) / 5) * 5 || 5;
  const yT = lin(tLo, tHi, rows.temp[1], rows.temp[0]);
  const wMax = niceCeil(Math.max(10, ...finite(along.gust)), 10);
  const yW = lin(0, wMax, rows.wind[1], rows.wind[0]);
  const pMax = niceCeil(Math.max(...finite(along.snow), ...finite(along.rain), 0.5), 1);
  const yP = lin(0, pMax, rows.prec[1], rows.prec[0]);

  // Whole hours of arrival time along the top.
  const hourTicks: { i: number; h: number }[] = [];
  for (let i = 1; i < p.length; i++) {
    const a = Math.floor(along.time[i - 1] / 3600e3),
      b = Math.floor(along.time[i] / 3600e3);
    if (b > a) hourTicks.push({ i, h: new Date(b * 3600e3).getHours() });
  }
  const every = Math.ceil(hourTicks.length / 8) || 1;

  const nearest = (e: React.MouseEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const d = ((((e.clientX - r.left) / r.width) * W - L) / (W - R - L)) * D;
    let best = 0;
    p.forEach((s, i) => {
      if (Math.abs(s.d - d) < Math.abs(p[best].d - d)) best = i;
    });
    return best;
  };
  const label = (y: number, text: string) => (
    <text x={L - 3} y={y} className="ax" textAnchor="end">
      {text}
    </text>
  );
  const band = (i: number) => [
    i === 0 ? xs[0] : (xs[i - 1] + xs[i]) / 2,
    i === p.length - 1 ? xs[i] : (xs[i] + xs[i + 1]) / 2,
  ];

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      className="chart flat"
      role="img"
      aria-label="Route profile"
      onPointerDown={(e) => {
        // A captured press would never click the photo under it.
        if (!(e.target as Element).closest('.photo-tick')) e.currentTarget.setPointerCapture(e.pointerId);
        onCursor(nearest(e));
      }}
      onPointerMove={(e) => onCursor(nearest(e))}
      onClick={(e) => onPlace?.(p[nearest(e)])}
      onPointerLeave={(e) => !e.buttons && onCursor(undefined)}
    >
      <defs>
        <linearGradient id="rp-wind" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yW(0)} y2={yW(wMax)}>
          {scaleStops(S.wind, 0, wMax).map((st, i) => (
            <stop key={i} offset={st.offset} stopColor={st.color} />
          ))}
        </linearGradient>
        <linearGradient id="rp-temp" gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={yT(tLo)} y2={yT(tHi)}>
          {scaleStops(S.temperature, tLo, tHi).map((st, i) => (
            <stop key={i} offset={st.offset} stopColor={st.color} />
          ))}
        </linearGradient>
        <clipPath id="rp-elev">
          <rect x={L} y={rows.elev[0]} width={W - R - L} height={rows.elev[1] - rows.elev[0]} />
        </clipPath>
      </defs>

      {/* arrival clock */}
      {hourTicks.map((t, k) => (
        <g key={t.i}>
          <line x1={xs[t.i]} x2={xs[t.i]} y1={rows.clock[1] - 2} y2={rows.clock[1] + 2} className="base" />
          {k % every === 0 && (
            <text x={xs[t.i]} y={rows.clock[1] - 3} className="ax" textAnchor="middle">
              {String(t.h).padStart(2, '0')}
            </text>
          )}
        </g>
      ))}

      {/* elevation, freezing level at arrival time: blue above it = below 0 °C, as on the map */}
      <g clipPath="url(#rp-elev)">
        <path d={areaPath(xs, flClamped.map(yE), rows.elev[0])} className="frozen" />
        <path d={areaPath(xs, el.map(yE), rows.elev[1])} className="terrain" />
        <path d={linePath(xs, el.map(yE))} className="main" />
        <path d={linePath(xs, flClamped.map(yE))} className="fl" />
      </g>
      {legEnds.map((i, k) => (
        <g key={k}>
          <line x1={xs[i]} x2={xs[i]} y1={rows.elev[0]} y2={rows.danger[1]} className="leg" />
          <text
            x={xs[i] + (k === 0 ? 2 : k === legEnds.length - 1 ? -2 : 0)}
            y={rows.elev[0] + 8}
            className="ax strong"
            textAnchor={k === 0 ? 'start' : k === legEnds.length - 1 ? 'end' : 'middle'}
          >
            {k === 0 ? 'S' : k === legEnds.length - 1 ? 'E' : k}
          </text>
        </g>
      ))}
      {photos.map(({ id, d }) => (
        <g
          key={id}
          className="photo-tick"
          transform={`translate(${x(Math.min(d, D))} ${rows.elev[1] - 7})`}
          onClick={(e) => {
            if (onPlace) return;
            e.stopPropagation();
            onPhoto(id);
          }}
        >
          <title>Photo</title>
          <rect x={-9} y={-14} width={18} height={24} className="reach" />
          <path d="M-6 -3.5 h2.5 l1.5 -2 h4 l1.5 2 h2.5 v8 h-12 z" />
          <circle r={2} cy={0.2} />
        </g>
      ))}
      {label(rows.elev[0] + 7, `${hi}`)}
      {label(rows.elev[1], `${lo}`)}

      {/* slope classes and matching danger, per sample */}
      {p.map((s, i) => {
        const [a, b] = band(i);
        const c = scaleColor(S.slope, s.slopeDeg);
        return (
          <g key={i}>
            {c[3] > 0 && (
              <rect
                x={a}
                y={rows.slope[0]}
                width={b - a + 0.3}
                height={rows.slope[1] - rows.slope[0]}
                fill={rgbaCss([c[0], c[1], c[2], 255])}
              />
            )}
            {along.danger[i] > 0 && (
              <rect
                x={a}
                y={rows.danger[0]}
                width={b - a + 0.3}
                height={rows.danger[1] - rows.danger[0]}
                fill={S.danger.stops[along.danger[i] - 1][1]}
              />
            )}
          </g>
        );
      })}
      <rect x={L} y={rows.slope[0]} width={W - R - L} height={rows.danger[1] - rows.slope[0]} className="frame" />
      <line x1={L} x2={W - R} y1={rows.danger[0] - 1} y2={rows.danger[0] - 1} className="base" />
      {label(rows.slope[1], '∠')}
      {label(rows.danger[1], '⚠')}

      {/* temperature when you get there */}
      <rect
        x={L}
        y={rows.temp[0]}
        width={W - R - L}
        height={rows.temp[1] - rows.temp[0]}
        fill="url(#rp-temp)"
        opacity={0.35}
      />
      <line x1={L} x2={W - R} y1={yT(0)} y2={yT(0)} className="zero" />
      <path d={linePath(xs, along.temp.map(yT))} className="main" />
      {yT(0) - rows.temp[0] > 12 && label(rows.temp[0] + 7, `${tHi}°`)}
      {label(yT(0) + 3, '0°')}
      {tLo < 0 && label(rows.temp[1], `${tLo}°`)}

      {/* wind: absolute colours, gusts dotted, direction arrows */}
      <path d={areaPath(xs, along.wind.map(yW), yW(0))} fill="url(#rp-wind)" />
      <path d={linePath(xs, along.wind.map(yW))} className="main thin" />
      <path d={linePath(xs, along.gust.map(yW))} className="dots" />
      {Array.from({ length: 9 }, (_, k) => Math.round((k / 8) * (p.length - 1))).map(
        (i) =>
          Number.isFinite(along.dir[i]) && (
            <g key={i} transform={`translate(${xs[i]} ${rows.wind[0] + 5}) rotate(${along.dir[i] + 180})`}>
              <path d="M0 -4 L0 4 M-2.4 -1.4 L0 -4.4 L2.4 -1.4" className="arrow" strokeWidth={1.2} />
            </g>
          ),
      )}
      <line x1={L} x2={W - R} y1={yW(0)} y2={yW(0)} className="base" />
      {label(rows.wind[0] + 12, `${wMax}`)}
      {label(rows.wind[1], 'm/s')}

      {/* precipitation rate when you get there */}
      {p.map((s, i) => {
        const [a, b] = band(i),
          sn = along.snow[i] || 0,
          rn = along.rain[i] || 0;
        return (
          (sn > 0 || rn > 0) && (
            <g key={i}>
              {sn > 0 && <rect x={a} y={yP(sn)} width={b - a + 0.3} height={yP(0) - yP(sn)} fill={SNOW} />}
              {rn > 0 && <rect x={a} y={yP(sn + rn)} width={b - a + 0.3} height={yP(0) - yP(rn)} fill={RAIN} />}
            </g>
          )
        );
      })}
      <line x1={L} x2={W - R} y1={yP(0)} y2={yP(0)} className="base" />
      {label(rows.prec[0] + 7, `${pMax}`)}
      {label(rows.prec[1], '/h')}

      {/* distance */}
      {Array.from(
        { length: Math.floor(D / 1000 / niceCeil(D / 1000 / 5, 0.5)) + 1 },
        (_, k) => k * niceCeil(D / 1000 / 5, 0.5),
      ).map((km) => (
        <text key={km} x={x(km * 1000)} y={H - 2} className="ax" textAnchor={km === 0 ? 'start' : 'middle'}>
          {km}
          {km === 0 ? ' km' : ''}
        </text>
      ))}

      {cursor !== undefined && (
        <line x1={xs[cursor]} x2={xs[cursor]} y1={rows.clock[1]} y2={H - 12} className="cursor" pointerEvents="none" />
      )}
    </svg>
  );
}
