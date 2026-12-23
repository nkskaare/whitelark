// Legend: built from the same scale and symbol objects the map uses, so it can't drift from what's drawn.
// In the footer it stays lean: one line per layer on screen (minimised: the weather layer's colours and the ruler).
// Clicking it opens the details for what is on the map; the settings have the full legend, colours and hotkeys.
import type { ReactNode } from 'react';
import {
  SNOW_CM_PER_MM,
  rgbaCss,
  scaleColor,
  SUN_BANDS,
  sunColor,
  sunContrast,
  sunPosition,
  type Activity,
  type FieldLayerId,
  type FieldResult,
  type PhaseEstimator,
  type RadarFrame,
  type Scale,
} from '@whitelark/core';
import { TbCloud, TbInfoCircle, TbWindmill, TbX } from 'react-icons/tb';
import type { FieldRenderer } from '../map/fieldRenderers';
import type { Camera } from '../map/MapView';
import type { WindStyle } from '../map/wind';
import { WIND_STYLES } from './LayerPanel';
import { FIELD_SYMBOLS, OBSERVATION_KINDS, OVERLAY_SYMBOLS, type OverlayId } from './symbols';
import { InfoTip } from './InfoTip';
import { ScaleBar } from './ScaleBar';
import type { IconType } from 'react-icons';
import { ACTIVITY_SYMBOLS } from './activities';
import { RouteLine } from './RouteKinds';
import './Legend.css';

const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${v / 1000}k` : String(v));

/** What a key row may carry besides its colours (see ScaleBar). */
export type KeyRow = { icon?: IconType; unit?: ReactNode; title?: string; info?: ReactNode };

/**
 * A colour scale as a bar. Stops shown evenly spaced: what matters is which colour means which amount, not a linear
 * axis. Classes are labelled boxes (the last one "and up"); a continuous scale is a gradient per step (start, middle,
 * end), its ends labelled (compact) or every stop under it (full).
 */
export function ScaleKey({ scale, compact, ...row }: { scale: Scale; compact?: boolean } & KeyRow) {
  if (scale.mode === 'classes')
    return (
      <ScaleBar
        {...row}
        parts={scale.stops.map(([v, c], i) => ({
          color: c,
          label: scale.id === 'danger' ? v : `${v}${i === scale.stops.length - 1 ? '+' : ''}`,
        }))}
      />
    );
  const parts = scale.stops.slice(0, -1).map(([v, c], i) => {
    const [v2, c2] = scale.stops[i + 1];
    return { gradient: [c, rgbaCss(scaleColor(scale, (v + v2) / 2)), c2] };
  });
  const first = scale.stops[0][0],
    last = scale.stops[scale.stops.length - 1][0];
  return compact ? (
    <ScaleBar {...row} start={fmt(first)} end={fmt(last)} parts={parts} />
  ) : (
    <ScaleBar {...row} parts={parts} ticks={scale.stops.map(([v]) => fmt(v))} />
  );
}

/** Swatch + line for a field drawn against the terrain (e.g. freezing level). */
export function ThresholdKey({
  r,
  range,
  unit,
  compact,
}: {
  r: Extract<FieldRenderer, { kind: 'terrain-threshold' }>;
  range?: [number, number];
  unit: string;
  compact?: boolean;
}) {
  const span = range && (range[0] === range[1] ? `${range[0]} ${unit}` : `${range[0]}–${range[1]} ${unit}`);
  const line = <i className="line" style={{ background: r.line, boxShadow: `0 0 0 1.5px ${r.halo}` }} />;
  if (compact)
    return (
      <span className="thr">
        {line}
        {span}
      </span>
    );
  return (
    <div className="thr-key">
      <span>
        {line}
        {r.labels.line}
        {span && <b>{span}</b>}
      </span>
      <span>
        <i className="sw" style={{ background: r.above }} />
        {r.labels.above}
      </span>
    </div>
  );
}

function WindKey({ style, history }: { style: WindStyle; history: boolean }) {
  const Icon = WIND_STYLES.find((w) => w.id === style)!.icon;
  const text =
    style === 'barbs'
      ? 'wind from · feathers: 5/10/50 kt'
      : style === 'particles'
        ? 'drifts with the wind'
        : 'wind blows to';
  return (
    <span title={WIND_STYLES.find((w) => w.id === style)!.label}>
      <Icon size={14} />
      {history ? `prevailing strong wind, ${text}` : text}
    </span>
  );
}

/** RainViewer's colours (universal blue), light to heavy: their tiles can't be recoloured to our scales. */
const RADAR_COLOURS = ['#c8bf9a', '#88ddee', '#0099cc', '#0055aa', '#ffee00', '#ff6600', '#dd0000'];

export function RadarKey({
  frame,
  error,
  compact,
  ...row
}: { frame?: RadarFrame; error?: string; compact?: boolean } & KeyRow) {
  const when = frame && new Date(frame.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const parts = RADAR_COLOURS.map((c) => ({ gradient: [c] }));
  if (compact) return <ScaleBar {...row} start="light" end="heavy" parts={parts} />;
  return (
    <>
      <ScaleBar {...row} parts={parts} ticks={['drizzle', 'rain, snow', 'heavy']} />
      <div className="note">
        {error
          ? `Not available: ${error}`
          : when
            ? `Radar ${when} · RainViewer composite`
            : 'No radar at this time: it covers the last 2 hours'}
      </div>
    </>
  );
}

const ASPECT_NAMES = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/** Eight sectors in the aspect scale's colours. */
/**
 * Sun on the terrain by band (night, facing away, a ridge's shadow, sun), each with the scale's own colours. In full it
 * is two-dimensional: down the rows, cloud cover fades every band towards the same flat light.
 */
export function SunKey({
  scale,
  compact,
  shadows = true,
  ...row
}: { scale: Scale; compact?: boolean; shadows?: boolean } & KeyRow) {
  const B = SUN_BANDS;
  const bands = [
    { label: 'Night', a: B.night, b: B.night, title: 'Dark: the sun is more than 6° below the horizon' },
    {
      label: 'Facing away',
      a: B.away[0],
      b: B.away[1],
      title:
        'The slope faces away from the sun: darkest facing straight away. Also twilight (the sun just below the horizon): every slope in shade',
    },
    ...(shadows
      ? [
          {
            label: 'Ridge shadow',
            a: B.shadow[0],
            b: B.shadow[1],
            title: 'Faces the sun, but terrain between blocks it: strongest where the sun would hit squarely',
          },
        ]
      : []),
    { label: 'Sun', a: B.lit[0], b: B.lit[1], title: 'In direct sun: brighter the more squarely it hits' },
  ];
  const bg = (x: { a: number; b: number }, k: number) => {
    const c = (v: number) => rgbaCss(sunColor(scale, v, k));
    return `linear-gradient(to right, ${c(x.a)}, ${c((x.a + x.b) / 2)}, ${c(x.b)}), #fff`;
  };
  if (compact)
    return (
      <ScaleBar
        {...row}
        parts={bands.map((x) => ({
          gradient: [x.a, (x.a + x.b) / 2, x.b].map((v) => rgbaCss(sunColor(scale, v, 1))),
          weight: x.label === 'Sun' ? 2 : 1,
          title: `${x.label}: ${x.title}`,
        }))}
      />
    );
  const rows = compact
    ? [{ label: '', cover: 0 }]
    : [
        { label: 'Clear', cover: 0 },
        { label: '50 %', cover: 0.5 },
        { label: 'Overcast', cover: 1 },
      ];
  return (
    <div
      className={compact ? 'sunkey compact' : 'sunkey'}
      style={
        compact
          ? undefined
          : {
              gridTemplateColumns: `auto ${bands.map((x) => (x.label === 'Sun' ? '2fr' : x.label === 'Night' ? '1fr' : '1.4fr')).join(' ')}`,
            }
      }
    >
      {!compact && (
        <span className="corner">
          <TbCloud size={12} />
        </span>
      )}
      {!compact &&
        bands.map((x) => (
          <span key={x.label} className="col" title={x.title}>
            {x.label}
          </span>
        ))}
      {rows.map((r) => [
        !compact && (
          <span key={r.label} className="rowlabel">
            {r.label}
          </span>
        ),
        ...bands.map((x) => (
          <i
            key={r.label + x.label}
            title={`${x.label}${r.label ? `, ${r.label.toLowerCase()}` : ''}: ${x.title}`}
            style={{ background: bg(x, sunContrast(r.cover)) }}
          />
        )),
      ])}
    </div>
  );
}

export function AspectKey({ scale, ...row }: { scale: Scale } & KeyRow) {
  return (
    <ScaleBar
      {...row}
      parts={ASPECT_NAMES.map((n, i) => ({ color: rgbaCss(scaleColor(scale, (i * 45 + 360) % 360)), label: n }))}
    />
  );
}

const WINDOW_TEXT: Record<number, string> = { 24: '24 h', 72: '3 days', 168: '7 days', 336: '14 days' };

/** Map scale at the centre of the view, as a "1:50 000" ratio (96 dpi screen). Rounded to 2 significant digits. */
function ratio(c: Camera) {
  const mpp = (40075016.686 * Math.cos((c.center[1] * Math.PI) / 180)) / (512 * 2 ** c.zoom);
  const r = (mpp / 0.0254) * 96;
  const p = 10 ** Math.floor(Math.log10(r) - 1);
  return `1:${(Math.round(r / p) * p).toLocaleString('nb-NO')}`;
}

const range = (v: ArrayLike<number | null>, step = 50): [number, number] | undefined => {
  let lo = Infinity,
    hi = -Infinity;
  for (let k = 0; k < v.length; k++) {
    const x = v[k];
    if (x == null || Number.isNaN(x)) continue;
    if (x < lo) lo = x;
    if (x > hi) hi = x;
  }
  return lo <= hi ? [Math.floor(lo / step) * step, Math.ceil(hi / step) * step] : undefined;
};

export type LegendProps = {
  field?: {
    id: FieldLayerId;
    scale: Scale;
    result?: FieldResult;
    kind: 'instant' | 'amount' | 'state' | 'rate';
    windowH: number;
    renderer: FieldRenderer;
    /** Amounts over the hours after the time. */
    coming?: boolean;
    /** A second scale drawn in the same layer (rain beside snow). */
    second?: Scale;
    /** For rain or snow on the terrain: how it is estimated. */
    phase?: PhaseEstimator;
  };
  overlays: Record<OverlayId, boolean>;
  /** The activities whose ready-made routes show. */
  routeKinds: Activity[];
  /** The terrain filter's rules that are on, as drawn: name and colour. */
  filterRules?: { name: string; color: string }[];
  scales: { slope: Scale; danger: Scale };
  arrowsKind?: 'forecast' | 'history';
  windStyle: WindStyle;
  camera?: Camera;
  basemapName: string;
  radar?: { frame?: RadarFrame; error?: string };
  sun?: { scale: Scale; time: number; clouds: boolean; shadows: boolean };
  /** The local wind model's speed near the ground, when it is drawn. */
  windModel?: { scale: Scale; agl: number };
  aspect: Scale;
};

/** What the legend says, worked out once for both the lean legend and the details. */
function describe(p: LegendProps) {
  const f = p.field;
  const note =
    f &&
    (!f.result
      ? 'No data at this time'
      : [
          f.kind === 'amount'
            ? `total, ${f.coming ? 'next' : 'last'} ${WINDOW_TEXT[f.windowH] ?? `${f.windowH} h`}`
            : f.kind === 'rate'
              ? f.phase
                ? `in the hour before · ${f.phase.short}`
                : 'in the hour before'
              : f.result.source.kind === 'history' && f.kind === 'instant'
                ? 'daily max'
                : '',
          f.result.source.name,
          f.result.source.kind === 'mixed' ? 'history + forecast' : '',
        ]
          .filter(Boolean)
          .join(' · '));
  const thr = f?.renderer.kind === 'terrain-threshold' ? f.renderer : undefined;
  const thrRange = thr && f?.result ? range(f.result.values) : undefined;
  const sunAlt =
    p.sun && p.camera ? sunPosition(p.sun.time, p.camera.center[1], p.camera.center[0]).altitude : undefined;
  const sunNote =
    p.sun &&
    (sunAlt !== undefined && sunAlt <= 0
      ? 'Sun below the horizon'
      : `Sun ${sunAlt !== undefined ? `${Math.round(sunAlt)}° up` : ''} · ${p.sun.shadows ? 'terrain shadows' : 'no cast shadows (light model)'}${p.sun.clouds ? ' · dimmed by cloud cover' : ''}`);
  return { f, note, thr, thrRange, sunNote };
}

const Radar = FIELD_SYMBOLS.radar.icon,
  Sun = FIELD_SYMBOLS.sun.icon,
  Rain = FIELD_SYMBOLS.rain.icon,
  Snow = FIELD_SYMBOLS.snow.icon;
const Filter = OVERLAY_SYMBOLS.filter.icon;
const Slope = OVERLAY_SYMBOLS.slope.icon,
  Danger = OVERLAY_SYMBOLS.danger.icon,
  Obs = OVERLAY_SYMBOLS.observations.icon,
  Aspect = OVERLAY_SYMBOLS.aspect.icon,
  Station = OVERLAY_SYMBOLS.stations.icon;

/** The weather layer on one line: icon, colours, unit. */
function WeatherLine({ p, d }: { p: LegendProps; d: ReturnType<typeof describe> }) {
  const { f, note, thr, thrRange, sunNote } = d;
  const FieldIcon = f && FIELD_SYMBOLS[f.id].icon;
  if (p.radar) return <RadarKey {...p.radar} compact icon={Radar} title={FIELD_SYMBOLS.radar.label} />;
  if (p.sun) return <SunKey scale={p.sun.scale} shadows={p.sun.shadows} compact icon={Sun} title={sunNote} />;
  if ((!f || !FieldIcon) && p.windModel)
    return (
      <ScaleKey
        scale={p.windModel.scale}
        compact
        icon={TbWindmill}
        unit="m/s"
        title={`Local wind model: speed ${p.windModel.agl} m above ground`}
      />
    );
  if (!f || !FieldIcon) return null;
  const title = `${FIELD_SYMBOLS[f.id].label}${note ? ` · ${note}` : ''}`;
  // Rain beside snow: a row each, marked snow and rain (the layer's own icon would not say which colours are which).
  if (f.second)
    return (
      <>
        <ScaleKey scale={f.scale} compact icon={Snow} unit={f.scale.unit} title={title} />
        <ScaleKey scale={f.second} compact icon={Rain} unit={f.second.unit} title={title} />
      </>
    );
  if (thr)
    return (
      <div className="item row1 wide" title={title}>
        <FieldIcon size={15} />
        <ThresholdKey r={thr} range={thrRange} unit={f.scale.unit} compact />
      </div>
    );
  return <ScaleKey scale={f.scale} compact icon={FieldIcon} unit={f.scale.unit} title={title} />;
}

/**
 * The legend in the footer. Minimal (footer minimised): the weather layer's colours and the map ruler, one line.
 * Otherwise one line per layer on screen and the ruler. Click (or ?) for the details.
 */
export function Legend(
  p: LegendProps & {
    minimal: boolean;
    /** The map draws its scale ruler into this element. */
    scaleSlot: (el: HTMLDivElement | null) => void;
    onDetails: () => void;
  },
) {
  const d = describe(p);
  const ruler = (
    <div className="mapline">
      <div ref={p.scaleSlot} className="scale-slot" />
      {!p.minimal && p.camera && (
        <span className="ratio" title="Map scale at the centre of the view">
          {ratio(p.camera)}
        </span>
      )}
    </div>
  );
  const lines: ReactNode[] = [];
  if (!p.minimal) {
    if (p.overlays.aspect)
      lines.push(<AspectKey key="aspect" scale={p.aspect} icon={Aspect} title="Aspect, slopes ≥ 10°" />);
    if (p.overlays.slope)
      lines.push(<ScaleKey key="slope" scale={p.scales.slope} compact icon={Slope} unit="°" title="Slope angle" />);
    if (p.overlays.danger)
      lines.push(
        <ScaleKey
          key="danger"
          scale={p.scales.danger}
          compact
          icon={Danger}
          title="Avalanche danger on matching slopes"
        />,
      );
    if (p.overlays.filter && p.filterRules?.length)
      lines.push(
        <ScaleBar
          key="filter"
          icon={Filter}
          title="Your terrain filter: slopes matching a rule, in its colour"
          parts={p.filterRules.map((r) => ({ color: r.color, title: r.name }))}
        />,
      );
  }
  return (
    <div
      className={`legend-box lean ${p.minimal ? 'minimal' : 'scalebars'}`}
      role="button"
      tabIndex={0}
      title="Legend: click for details (?)"
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('.scale-slot')) p.onDetails();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') p.onDetails();
      }}
    >
      <WeatherLine p={p} d={d} />
      {lines}
      {ruler}
      {!p.minimal && <TbInfoCircle className="more" size={14} />}
    </div>
  );
}

/** The legend in full for what is on the map, in a popup: scales with values, notes, symbols, the map's state. */
/** Rain to snow through sleet, at 3 mm/h of water: the colours of the band on the terrain. */
function SleetKey({ snow, rain }: { snow: Scale; rain: Scale }) {
  const rc = scaleColor(rain, 3),
    sc = scaleColor(snow, 3 * SNOW_CM_PER_MM);
  const stops = [0, 0.25, 0.5, 0.75, 1].map((f) => rgbaCss(rc.map((c, i) => c + (sc[i] - c) * f) as typeof rc));
  return (
    <div className="sleet-key" title="At 3 mm/h of water: rain, then rain and snow mixed over the band, then snow.">
      <div
        className="bar"
        style={{
          background: `linear-gradient(to right, ${stops[0]} 0 20%, ${stops.slice(1, 4).join(', ')}, ${stops[4]} 80% 100%)`,
        }}
      />
      <div className="ticks">
        <span>rain</span>
        <span>sleet</span>
        <span>snow</span>
      </div>
    </div>
  );
}

/**
 * What is on the map now, explained: each layer's full key and notes, then the map's own details. Shown in the Help
 * section of the settings (the `?` key, or a tap on the legend).
 */
export function LegendNow(p: LegendProps) {
  const { f, note, thr, thrRange, sunNote } = describe(p);
  const FieldIcon = f && FIELD_SYMBOLS[f.id].icon;
  return (
    <div className="legend-box legend-now">
      {f && FieldIcon && (
        <div className="item">
          <div className="head">
            <FieldIcon size={16} />
            {FIELD_SYMBOLS[f.id].label}
            <span className="u">{f.scale.unit}</span>
          </div>
          {f.second && (
            <div className="head">
              <Snow size={14} />
              Snow<span className="u">{f.scale.unit}</span>
            </div>
          )}
          {thr ? <ThresholdKey r={thr} range={thrRange} unit={f.scale.unit} /> : <ScaleKey scale={f.scale} />}
          {f.second && (
            <>
              <div className="head">
                <Rain size={14} />
                Rain<span className="u">{f.second.unit}</span>
              </div>
              <ScaleKey scale={f.second} />
            </>
          )}
          {f.phase && f.second && <SleetKey snow={f.scale} rain={f.second} />}
          <div className="note">
            {note}
            {f.phase && (
              <>
                {' '}
                <InfoTip>{f.phase.note}</InfoTip>
              </>
            )}
          </div>
        </div>
      )}
      {p.radar && (
        <div className="item">
          <div className="head">
            <Radar size={16} />
            {FIELD_SYMBOLS.radar.label}
          </div>
          <RadarKey {...p.radar} />
        </div>
      )}
      {p.windModel && (
        <div className="item">
          <div className="head">
            <TbWindmill size={16} />
            Local wind model<span className="u">m/s</span>
          </div>
          <ScaleKey scale={p.windModel.scale} />
          <div className="note">
            Speed {p.windModel.agl} m above the ground, in the box. Lines follow the wind there; the solid edge is where
            it comes in.
          </div>
        </div>
      )}
      {p.sun && (
        <div className="item">
          <div className="head">
            <Sun size={16} />
            Sun on the terrain
          </div>
          <SunKey scale={p.sun.scale} shadows={p.sun.shadows} />
          <div className="note">{sunNote}</div>
        </div>
      )}
      {p.overlays.aspect && (
        <div className="item">
          <div className="head">
            <Aspect size={16} />
            Aspect, slopes ≥ 10°
          </div>
          <AspectKey scale={p.aspect} />
        </div>
      )}
      {p.overlays.slope && (
        <div className="item">
          <div className="head">
            <Slope size={16} />
            Slope<span className="u">°</span>
          </div>
          <ScaleKey scale={p.scales.slope} />
        </div>
      )}
      {p.overlays.filter && (
        <div className="item">
          <div className="head">
            <Filter size={16} />
            Terrain filter: slopes matching any of your rules
          </div>
          {p.filterRules?.length ? (
            <ScaleBar
              parts={p.filterRules.map((r) => ({ color: r.color, title: r.name }))}
              ticks={p.filterRules.map((r) => r.name)}
            />
          ) : null}
        </div>
      )}
      {p.overlays.danger && (
        <div className="item">
          <div className="head">
            <Danger size={16} />
            Danger, slopes ≥ 30° matching a problem
          </div>
          <ScaleKey scale={p.scales.danger} />
        </div>
      )}
      {(p.overlays.arrows && p.arrowsKind) || p.overlays.observations ? (
        <div className="syms">
          {p.overlays.arrows && p.arrowsKind && <WindKey style={p.windStyle} history={p.arrowsKind === 'history'} />}
          {p.overlays.observations && (
            <span>
              <Obs size={14} />
            </span>
          )}
          {p.overlays.observations &&
            OBSERVATION_KINDS.map((k) => (
              <span key={k.kind}>
                <i className="dot" style={{ background: k.color }} />
                {k.label}
              </span>
            ))}
        </div>
      ) : null}
      {p.overlays.routes && p.routeKinds.length > 0 && (
        <div className="syms">
          {p.routeKinds.map((a) => (
            <span key={a}>
              <RouteLine activity={a} />
              {ACTIVITY_SYMBOLS[a].plural}
            </span>
          ))}
        </div>
      )}
      {p.overlays.stations && (
        <div className="syms">
          <span>
            <Station size={14} />
          </span>
          <span>
            <i className="dot station" />
            measured, in the layer's colours
          </span>
          <span>
            <i className="dot station old" />
            latest, over 3 h old or the future
          </span>
          <span>
            <i className="dot station none" />
            doesn't measure this
          </span>
        </div>
      )}
      <div className="note details">
        {p.basemapName}
        {p.camera && (
          <>
            {' '}
            · {ratio(p.camera)} · zoom {p.camera.zoom.toFixed(1)} · tilt {p.camera.pitch}°
            {p.camera.bearing ? ` · ${(p.camera.bearing + 360) % 360}° bearing` : ''}
          </>
        )}
        {p.overlays.terrain3d ? ' · 3D' : ''}
      </div>
    </div>
  );
}
