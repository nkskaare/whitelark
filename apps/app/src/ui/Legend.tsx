// Legend: built from the same scale and symbol objects the map uses, so it can't drift from what's drawn.
import { rgbaCss, scaleColor, type FieldLayerId, type FieldResult, type Scale } from '@snowy/core';
import { TbNavigation } from 'react-icons/tb';
import { FIELD_SYMBOLS, OBSERVATION_KINDS, OVERLAY_SYMBOLS, type OverlayId } from './symbols';

const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${v / 1000}k` : String(v));

/** Stops shown evenly spaced: what matters is which colour means which amount, not a linear axis. */
function ScaleBar({ scale }: { scale: Scale }) {
  if (scale.mode === 'classes')
    return (
      <div className="classes">
        {scale.stops.map(([v, c], i) => (
          <span key={v} style={{ background: c }}>
            {scale.id === 'danger' ? v : `${v}${i === scale.stops.length - 1 ? '+' : ''}`}
          </span>
        ))}
      </div>
    );
  // Each segment is a gradient between two stops; paint over white so transparent ends still read.
  const segs = scale.stops.slice(0, -1).map(([v, c], i) => {
    const [v2, c2] = scale.stops[i + 1];
    const mid = rgbaCss(scaleColor(scale, (v + v2) / 2));
    return `linear-gradient(to right, ${c}, ${mid}, ${c2}), #fff`;
  });
  return (
    <>
      <div className="bar">{segs.map((bg, i) => <span key={i} style={{ background: bg }} />)}</div>
      <div className="ticks">
        {scale.stops.map(([v]) => <span key={v}>{fmt(v)}</span>)}
      </div>
    </>
  );
}

const WINDOW_TEXT: Record<number, string> = { 24: '24 h', 72: '3 days', 168: '7 days', 336: '14 days' };

export function Legend(p: {
  field?: { id: FieldLayerId; scale: Scale; result?: FieldResult; kind: 'instant' | 'amount' | 'state'; windowH: number };
  overlays: Record<OverlayId, boolean>;
  scales: { slope: Scale; danger: Scale };
  arrowsKind?: 'forecast' | 'history';
}) {
  const f = p.field;
  const FieldIcon = f && FIELD_SYMBOLS[f.id].icon;
  const note = f && (
    !f.result ? 'No data at this time'
      : [
        f.kind === 'amount' ? `total, last ${WINDOW_TEXT[f.windowH] ?? `${f.windowH} h`}` : f.result.source.kind === 'history' && f.kind === 'instant' ? 'daily max' : '',
        f.result.source.name,
        f.result.source.kind === 'mixed' ? 'history + forecast' : '',
      ].filter(Boolean).join(' · ')
  );
  const Slope = OVERLAY_SYMBOLS.slope.icon, Danger = OVERLAY_SYMBOLS.danger.icon, Obs = OVERLAY_SYMBOLS.observations.icon;

  return (
    <div className="panel legend-box">
      {f && FieldIcon && (
        <div className="item">
          <div className="head"><FieldIcon size={16} />{FIELD_SYMBOLS[f.id].label}<span className="u">{f.scale.unit}</span></div>
          <ScaleBar scale={f.scale} />
          <div className="note">{note}</div>
        </div>
      )}
      {p.overlays.slope && (
        <div className="item">
          <div className="head"><Slope size={16} />Slope<span className="u">°</span></div>
          <ScaleBar scale={p.scales.slope} />
        </div>
      )}
      {p.overlays.danger && (
        <div className="item">
          <div className="head"><Danger size={16} />Danger, slopes ≥ 30° matching a problem</div>
          <ScaleBar scale={p.scales.danger} />
        </div>
      )}
      {(p.overlays.arrows && p.arrowsKind) || p.overlays.observations ? (
        <div className="syms">
          {p.overlays.arrows && p.arrowsKind && (
            <span><TbNavigation size={14} style={{ transform: 'rotate(90deg)' }} />
              {p.arrowsKind === 'history' ? 'prevailing strong wind' : 'wind blows to'}</span>
          )}
          {p.overlays.observations && <span><Obs size={14} /></span>}
          {p.overlays.observations && OBSERVATION_KINDS.map((k) => (
            <span key={k.kind}><i className="dot" style={{ background: k.color }} />{k.label}</span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
