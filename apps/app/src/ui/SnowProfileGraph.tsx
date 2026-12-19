// A snow profile as a graph: depth down from the surface, one bar per layer as wide as the layer is hard (fist to
// ice), coloured and marked by grain form (IACS colours and symbols, named on hover and in the legend), persistent
// weak layers hatched. The temperature runs as a line over it
// (0 °C at the right edge), and each test sits at its depth on the right, in its stability colour. Tap a layer to read
// it in words.
import { useState } from 'react';
import {
  GRAIN_COLORS,
  STABILITY_COLORS,
  grainText,
  isPersistentGrain,
  layerText,
  testStability,
  type SnowLayer,
  type SnowProfile,
  type StabilityTest,
} from '@whitelark/core';
import { GrainGlyph, GrainLegend, GrainSymbol } from './GrainSymbol';
import './SnowProfileGraph.css';

const W = 300,
  H = 240;
const M = { l: 26, r: 58, t: 16, b: 18 };
const PW = W - M.l - M.r,
  PH = H - M.t - M.b;
const HARD_TICKS: [string, number][] = [
  ['F', 2],
  ['4F', 5],
  ['1F', 8],
  ['P', 11],
  ['K', 14],
  ['I', 17],
];

const bottom = (l: SnowLayer) => l.topCm + l.thicknessCm;
const hardIndex = (l: SnowLayer) => (l.hardness ? Math.max(l.hardness.from.index, l.hardness.to?.index ?? 0) : 0);

/** The test's code without its depth: "ECTP21", "RB3", "CTM12". */
function shortCode(t: StabilityTest) {
  switch (t.kind) {
    case 'ECT':
      return `ECT${t.result}${t.taps ?? ''}`;
    case 'CT':
      return `CT${t.load}${t.taps ?? ''}`;
    case 'RB':
      return `RB${t.score}`;
    case 'PST':
      return `PST ${t.result}`;
    case 'ST':
      return `ST${t.load}`;
    case 'LBT':
      return 'LBT';
    default:
      return '?';
  }
}

export function SnowProfileGraph({ profile: p, weak }: { profile: SnowProfile; weak?: number }) {
  const [sel, setSel] = useState<number | undefined>(weak);
  const total = Math.max(p.totalCm ?? 0, ...p.layers.map(bottom), ...p.tests.map((t) => t.depthCm ?? 0), 10);
  const y = (cm: number) => M.t + (cm / total) * PH;
  const xh = (index: number) => M.l + (index / 18) * PW;
  const temps = [...p.temperatures].sort((a, b) => a.depthCm - b.depthCm);
  const tMin = Math.min(-10, ...temps.map((t) => Math.floor(t.c / 5) * 5));
  const xt = (c: number) => M.l + PW - (Math.min(0, c) / tMin) * PW;
  const step = total > 150 ? 50 : total > 60 ? 20 : 10;
  const depthTicks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);
  const tests = p.tests.filter((t) => t.depthCm != null);
  const l = sel != null ? p.layers[sel] : undefined;

  return (
    <div className="profile-graph">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Snow profile: hardness and grain form of each layer, temperature and tests by depth"
      >
        <defs>
          <pattern id="pwl-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="5" stroke="#000" strokeWidth="1.6" />
          </pattern>
        </defs>
        {depthTicks.map((d) => (
          <g key={d} className="tick">
            <line x1={M.l} x2={M.l + PW} y1={y(d)} y2={y(d)} />
            <text x={M.l - 3} y={y(d) + 3.5} textAnchor="end">
              {d}
            </text>
          </g>
        ))}
        {HARD_TICKS.map(([s, i]) => (
          <text key={s} className="axis" x={xh(i)} y={H - 4} textAnchor="middle">
            {s}
          </text>
        ))}
        {p.layers.map((ly, i) => {
          const top = y(ly.topCm),
            h = Math.max(2, y(bottom(ly)) - top),
            w = Math.max(3, xh(hardIndex(ly)) - M.l);
          const fill = ly.grain ? GRAIN_COLORS[ly.grain.cls] : 'var(--soft)';
          return (
            <g key={i} className={`layer${i === sel ? ' sel' : ''}`} onClick={() => setSel(i === sel ? undefined : i)}>
              <rect className="hit" x={M.l} y={top} width={PW} height={h} />
              <rect x={M.l} y={top} width={w} height={h} fill={fill} />
              {isPersistentGrain(ly.grain) && <rect x={M.l} y={top} width={w} height={h} fill="url(#pwl-hatch)" />}
              <rect className="edge" x={M.l} y={top} width={w} height={h} />
              {ly.grain &&
                (() => {
                  // Inside the bar where it fits (white on the dark classes), else just right of it.
                  const size = Math.min(10, Math.max(7, h - 2)),
                    inside = w >= size + 6 && h >= size + 1;
                  const dark = ly.grain.cls === 'DH' || ly.grain.cls === 'DF';
                  return (
                    <g className={inside ? (dark ? 'on-dark' : 'on-bar') : 'off-bar'}>
                      <GrainGlyph
                        grain={ly.grain}
                        x={inside ? M.l + w / 2 : M.l + w + size / 2 + 3}
                        y={top + h / 2}
                        size={size}
                        bg={inside && isPersistentGrain(ly.grain) ? fill : undefined}
                      />
                    </g>
                  );
                })()}
            </g>
          );
        })}
        {temps.length > 1 && (
          <g className="temp">
            <polyline points={temps.map((t) => `${xt(t.c)},${y(t.depthCm)}`).join(' ')} />
            {temps.map((t, i) => (
              <circle key={i} cx={xt(t.c)} cy={y(t.depthCm)} r={1.8} />
            ))}
            <text x={M.l + PW} y={M.t - 5} textAnchor="end">
              0°
            </text>
            <text x={M.l} y={M.t - 5}>
              {tMin}°C
            </text>
          </g>
        )}
        {tests.map((t, i) => {
          const s = testStability(t),
            cy = y(t.depthCm!);
          return (
            <g key={i} className="test">
              <line x1={M.l} x2={M.l + PW + 4} y1={cy} y2={cy} />
              <circle cx={M.l + PW + 8} cy={cy} r={4.5} fill={s ? STABILITY_COLORS[s] : 'var(--bg)'} />
              <text x={M.l + PW + 15} y={cy + 3.5}>
                {shortCode(t)}
              </text>
            </g>
          );
        })}
      </svg>
      <GrainLegend grains={p.layers.map((x) => x.grain)} />
      {l && (
        <p className="layer-text">
          {l.grain && <GrainSymbol grain={l.grain} />}{' '}
          <b>
            {Math.round(l.topCm)}–{Math.round(bottom(l))} cm:
          </b>{' '}
          {layerText(l)}. {grainText(l) && <span className="muted">{grainText(l)}</span>}
          {l.comment && <span className="free"> {l.comment}</span>}
        </p>
      )}
    </div>
  );
}
