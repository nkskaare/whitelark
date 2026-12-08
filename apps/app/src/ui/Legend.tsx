// Legend: built from the same scale and symbol objects the map uses, so it can't drift from what's drawn.
// Compact: map scale and the active field's colours on one line. Expanded: every layer on screen, and map details.
import { useState } from 'react';
import { rgbaCss, scaleColor, sunPosition, type FieldLayerId, type FieldResult, type RadarFrame, type Scale } from '@snowy/core';
import { TbChevronDown, TbChevronUp } from 'react-icons/tb';
import type { FieldRenderer } from '../map/fieldRenderers';
import type { Camera } from '../map/MapView';
import type { WindStyle } from '../map/wind';
import { WIND_STYLES } from './LayerPanel';
import { FIELD_SYMBOLS, OBSERVATION_KINDS, OVERLAY_SYMBOLS, type OverlayId } from './symbols';

const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${v / 1000}k` : String(v));

/** Stops shown evenly spaced: what matters is which colour means which amount, not a linear axis. */
export function ScaleBar({ scale, compact }: { scale: Scale; compact?: boolean }) {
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
  const first = scale.stops[0][0], last = scale.stops[scale.stops.length - 1][0];
  return (
    <div className={compact ? 'scalebar compact' : 'scalebar'}>
      {compact && <span className="end">{fmt(first)}</span>}
      <div className="bar">{segs.map((bg, i) => <span key={i} style={{ background: bg }} />)}</div>
      {compact
        ? <span className="end">{fmt(last)}</span>
        : <div className="ticks">{scale.stops.map(([v]) => <span key={v}>{fmt(v)}</span>)}</div>}
    </div>
  );
}

/** Swatch + line for a field drawn against the terrain (e.g. freezing level). */
function ThresholdKey({ r, range, unit, compact }: {
  r: Extract<FieldRenderer, { kind: 'terrain-threshold' }>;
  range?: [number, number];
  unit: string;
  compact?: boolean;
}) {
  const span = range && (range[0] === range[1] ? `${range[0]} ${unit}` : `${range[0]}–${range[1]} ${unit}`);
  const line = <i className="line" style={{ background: r.line, boxShadow: `0 0 0 1.5px ${r.halo}` }} />;
  if (compact) return <span className="thr">{line}{span}</span>;
  return (
    <div className="thr-key">
      <span>{line}{r.labels.line}{span && <b>{span}</b>}</span>
      <span><i className="sw" style={{ background: r.above }} />{r.labels.above}</span>
    </div>
  );
}

function WindKey({ style, history }: { style: WindStyle; history: boolean }) {
  const Icon = WIND_STYLES.find((w) => w.id === style)!.icon;
  const text = style === 'barbs' ? 'wind from · feathers: 5/10/50 kt' : style === 'particles' ? 'drifts with the wind' : 'wind blows to';
  return (
    <span title={WIND_STYLES.find((w) => w.id === style)!.label}>
      <Icon size={14} />{history ? `prevailing strong wind, ${text}` : text}
    </span>
  );
}

/** RainViewer's colours (universal blue), light to heavy: their tiles can't be recoloured to our scales. */
const RADAR_COLOURS = ['#c8bf9a', '#88ddee', '#0099cc', '#0055aa', '#ffee00', '#ff6600', '#dd0000'];

function RadarKey({ frame, error, compact }: { frame?: RadarFrame; error?: string; compact?: boolean }) {
  const when = frame && new Date(frame.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const bar = <div className="bar">{RADAR_COLOURS.map((c) => <span key={c} style={{ background: c }} />)}</div>;
  if (compact) return <div className="scalebar compact"><span className="end">light</span>{bar}<span className="end">heavy</span></div>;
  return (
    <>
      <div className="scalebar">{bar}<div className="ticks"><span>drizzle</span><span style={{ textAlign: 'center' }}>rain, snow</span><span style={{ textAlign: 'right' }}>heavy</span></div></div>
      <div className="note">{error ? `Not available: ${error}` : when ? `Radar ${when} · RainViewer composite` : 'No radar at this time: it covers the last 2 hours'}</div>
    </>
  );
}

const ASPECT_NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/** Eight sectors in the aspect scale's colours. */
function AspectKey({ scale }: { scale: Scale }) {
  return (
    <div className="classes">
      {ASPECT_NAMES.map((n, i) => <span key={n} style={{ background: rgbaCss(scaleColor(scale, (i * 45 + 360) % 360)) }}>{n}</span>)}
    </div>
  );
}

const WINDOW_TEXT: Record<number, string> = { 24: '24 h', 72: '3 days', 168: '7 days', 336: '14 days' };

/** Map scale at the centre of the view, as a "1:50 000" ratio (96 dpi screen). Rounded to 2 significant digits. */
function ratio(c: Camera) {
  const mpp = (40075016.686 * Math.cos((c.center[1] * Math.PI) / 180)) / (512 * 2 ** c.zoom);
  const r = mpp / 0.0254 * 96;
  const p = 10 ** Math.floor(Math.log10(r) - 1);
  return `1:${(Math.round(r / p) * p).toLocaleString('nb-NO')}`;
}

const range = (v: ArrayLike<number | null>, step = 50): [number, number] | undefined => {
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < v.length; k++) {
    const x = v[k];
    if (x == null || Number.isNaN(x)) continue;
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  return lo <= hi ? [Math.floor(lo / step) * step, Math.ceil(hi / step) * step] : undefined;
};

const LEGEND_KEY = 'snowy.legend.open';

export function Legend(p: {
  field?: { id: FieldLayerId; scale: Scale; result?: FieldResult; kind: 'instant' | 'amount' | 'state'; windowH: number; renderer: FieldRenderer };
  overlays: Record<OverlayId, boolean>;
  scales: { slope: Scale; danger: Scale };
  arrowsKind?: 'forecast' | 'history';
  windStyle: WindStyle;
  camera?: Camera;
  basemapName: string;
  /** The map draws its scale ruler into this element. */
  scaleSlot: (el: HTMLDivElement | null) => void;
  radar?: { frame?: RadarFrame; error?: string };
  sun?: { scale: Scale; time: number; clouds: boolean };
  aspect: Scale;
  /** Compact whatever the user chose (the footer is minimised); expanding then asks for more room. */
  forceCompact?: boolean;
  onExpand?: () => void;
}) {
  const [userOpen, setOpen] = useState(() => localStorage.getItem(LEGEND_KEY) !== 'false');
  const open = userOpen && !p.forceCompact;
  const toggle = () => {
    if (p.forceCompact) {
      localStorage.setItem(LEGEND_KEY, 'true');
      setOpen(true);
      return p.onExpand?.();
    }
    localStorage.setItem(LEGEND_KEY, String(!open));
    setOpen(!open);
  };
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
  const thr = f?.renderer.kind === 'terrain-threshold' ? f.renderer : undefined;
  const thrRange = thr && f?.result ? range(f.result.values) : undefined;
  const Slope = OVERLAY_SYMBOLS.slope.icon, Danger = OVERLAY_SYMBOLS.danger.icon, Obs = OVERLAY_SYMBOLS.observations.icon;
  const Toggle = open ? TbChevronDown : TbChevronUp;

  const mapLine = (
    <div className="mapline">
      <div ref={p.scaleSlot} className="scale-slot" />
      {p.camera && <span className="ratio" title="Map scale at the centre of the view">{ratio(p.camera)}</span>}
      <button className="ib small fold" title={open ? 'Minimise legend' : 'Expand legend'} aria-expanded={open} onClick={toggle}><Toggle /></button>
    </div>
  );

  const Radar = FIELD_SYMBOLS.radar.icon, Sun = FIELD_SYMBOLS.sun.icon, Aspect = OVERLAY_SYMBOLS.aspect.icon;
  const sunAlt = p.sun && p.camera ? sunPosition(p.sun.time, p.camera.center[1], p.camera.center[0]).altitude : undefined;
  const sunNote = p.sun && (sunAlt !== undefined && sunAlt <= 0 ? 'Sun below the horizon'
    : `Sun ${sunAlt !== undefined ? `${Math.round(sunAlt)}° up` : ''} · terrain shadows${p.sun.clouds ? ' · dimmed by cloud cover' : ''}`);

  if (!open)
    return (
      <div className="legend-box compact">
        {p.radar && <div className="item row1" title={FIELD_SYMBOLS.radar.label}><Radar size={15} /><RadarKey {...p.radar} compact /></div>}
        {p.sun && <div className="item row1" title={sunNote}><Sun size={15} /><ScaleBar scale={p.sun.scale} compact /><span className="u">shade · sun</span></div>}
        {f && FieldIcon && (
          <div className="item row1" title={`${FIELD_SYMBOLS[f.id].label}${note ? ` · ${note}` : ''}`}>
            <FieldIcon size={15} />
            {thr ? <ThresholdKey r={thr} range={thrRange} unit={f.scale.unit} compact /> : <ScaleBar scale={f.scale} compact />}
            <span className="u">{f.scale.unit}</span>
          </div>
        )}
        {mapLine}
      </div>
    );

  return (
    <div className="legend-box">
      {f && FieldIcon && (
        <div className="item">
          <div className="head"><FieldIcon size={16} />{FIELD_SYMBOLS[f.id].label}<span className="u">{f.scale.unit}</span></div>
          {thr ? <ThresholdKey r={thr} range={thrRange} unit={f.scale.unit} /> : <ScaleBar scale={f.scale} />}
          <div className="note">{note}</div>
        </div>
      )}
      {p.radar && (
        <div className="item">
          <div className="head"><Radar size={16} />{FIELD_SYMBOLS.radar.label}</div>
          <RadarKey {...p.radar} />
        </div>
      )}
      {p.sun && (
        <div className="item">
          <div className="head"><Sun size={16} />Sun on the terrain<span className="u">shade → full sun</span></div>
          <ScaleBar scale={p.sun.scale} />
          <div className="note">{sunNote}</div>
        </div>
      )}
      {p.overlays.aspect && (
        <div className="item">
          <div className="head"><Aspect size={16} />Aspect, slopes ≥ 10°</div>
          <AspectKey scale={p.aspect} />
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
          {p.overlays.arrows && p.arrowsKind && <WindKey style={p.windStyle} history={p.arrowsKind === 'history'} />}
          {p.overlays.observations && <span><Obs size={14} /></span>}
          {p.overlays.observations && OBSERVATION_KINDS.map((k) => (
            <span key={k.kind}><i className="dot" style={{ background: k.color }} />{k.label}</span>
          ))}
        </div>
      ) : null}
      <div className="note details">
        {p.basemapName}
        {p.camera && <> · zoom {p.camera.zoom.toFixed(1)} · tilt {p.camera.pitch}°{p.camera.bearing ? ` · ${(p.camera.bearing + 360) % 360}° bearing` : ''}</>}
        {p.overlays.terrain3d ? ' · 3D' : ''}
      </div>
      {mapLine}
    </div>
  );
}
