// The IACS 2009 symbols for the main grain classes, drawn as strokes so they stay crisp at any size: + new snow,
// / decomposing, ● rounded, □ facets, ∧ depth hoar, ∨ surface hoar, ○ melt forms, — ice, ⊙ machine made. Always shown
// with their name: as a tooltip, and in words wherever there is room.
import { GRAIN_FORMS, type GrainClass, type GrainForm, grainInfo } from '@whitelark/core';
import './GrainSymbol.css';

const nameOf = (cls: GrainClass) => GRAIN_FORMS.find((g) => g.code === cls)?.en ?? cls;

/** The symbol's strokes in a 10 × 10 box centred on 0,0. */
function Strokes({ cls }: { cls: GrainClass }) {
  switch (cls) {
    case 'PP':
      return <path d="M0 -4V4M-4 0H4" />;
    case 'DF':
      return <path d="M-3 4L3 -4" />;
    case 'RG':
      return <circle r={3} className="solid" />;
    case 'FC':
      return <rect x={-3.2} y={-3.2} width={6.4} height={6.4} />;
    case 'DH':
      return <path d="M-4 3.5L0 -3.5L4 3.5" />;
    case 'SH':
      return <path d="M-4 -3.5L0 3.5L4 -3.5" />;
    case 'MF':
      return <circle r={3.5} />;
    case 'IF':
      return <path d="M-4.5 0H4.5" />;
    case 'MM':
      return (
        <>
          <circle r={3.8} />
          <circle r={1.2} className="solid" />
        </>
      );
  }
}

/** Inside an SVG: the symbol at x, y, `size` pixels across, with its name on hover. */
export function GrainGlyph({
  grain,
  x,
  y,
  size = 10,
  bg,
}: {
  grain: GrainForm;
  x: number;
  y: number;
  size?: number;
  bg?: string;
}) {
  return (
    <g className="grain-glyph" transform={`translate(${x} ${y}) scale(${size / 10})`}>
      <title>{grainInfo(grain)?.en ?? nameOf(grain.cls)}</title>
      {bg && <rect x={-5.5} y={-5.5} width={11} height={11} rx={1.5} style={{ fill: bg, stroke: 'none' }} />}
      <Strokes cls={grain.cls} />
    </g>
  );
}

/** In text: the symbol as a small inline icon, with its name on hover. */
export function GrainSymbol({ grain, size = 12 }: { grain: GrainForm; size?: number }) {
  return (
    <svg
      className="grain-symbol"
      width={size}
      height={size}
      viewBox="-5 -5 10 10"
      role="img"
      aria-label={grainInfo(grain)?.en ?? nameOf(grain.cls)}
    >
      <title>{grainInfo(grain)?.en ?? nameOf(grain.cls)}</title>
      <g className="grain-glyph">
        <Strokes cls={grain.cls} />
      </g>
    </svg>
  );
}

/** One line per grain class in a profile: symbol, colour and name. */
export function GrainLegend({ grains }: { grains: (GrainForm | undefined)[] }) {
  const classes = [...new Set(grains.filter((g): g is GrainForm => !!g).map((g) => g.cls))];
  if (!classes.length) return null;
  return (
    <ul className="grain-legend">
      {classes.map((c) => (
        <li key={c}>
          <GrainSymbol grain={{ cls: c, raw: c }} /> {nameOf(c).toLowerCase()}
        </li>
      ))}
    </ul>
  );
}
