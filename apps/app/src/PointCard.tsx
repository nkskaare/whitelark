// The card for a picked point, in the side panel: terrain under it, the avalanche forecast for that exact slope, and
// the conditions at the slider's time. The graphs over time are under the timeline (PointDrawer).
import { CardHead } from './ui/CardHead';
import { Button } from './ui/Button';
import { NearbyObservations } from './ui/NearbyObservations';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useMemo, useRef } from 'react';
import {
  FIELDS,
  aspectSector,
  fieldAt,
  matchingProblems,
  matchingRule,
  pointInRing,
  ruleColor,
  ruleName,
  weatherSymbolText,
  rgbaCss,
  sampleField,
  scaleColor,
  windAt,
  type AreaBundle,
  type AvalancheForecast,
  type FieldLayerId,
  type Observation,
  type TerrainCell,
  type TerrainRule,
  type WeatherGrid,
} from '@whitelark/core';
import { TbAngle, TbArrowNarrowUp, TbMapPin, TbMountain, TbRoute } from 'react-icons/tb';
import { useSky } from './sunHours';
import { SunDay } from './ui/SunDay';
import { ValueCell } from './ui/ValueCell';
import { InfoTip } from './ui/InfoTip';
import type { MapPick } from './map/nameAt';
import { terrainAt } from './map/analysisProtocol';
import { TerrainRow } from './ui/TerrainRow';
import { FIELD_SYMBOLS, OVERLAY_SYMBOLS } from './ui/symbols';
import { Section } from './ui/Section';
import { symbolAt, WeatherIcon } from './ui/WeatherIcon';
const DangerIcon = OVERLAY_SYMBOLS.danger.icon;
import { ruleText } from './ui/TerrainFilter';
import { useScales } from './scales';
import './PointCard.css';

const fmtM = (m: number) => `${Math.round(m).toLocaleString('nb-NO')} m`;
const WINDOW_TEXT: Record<number, string> = { 24: '24 h', 72: '3 d', 168: '7 d', 336: '14 d' };

type Props = {
  bundle: AreaBundle;
  grid: WeatherGrid;
  /** The point; tapped on a name or a sign, with what it is. */
  point: MapPick;
  time: number;
  windowH: number;
  forecasts: AvalancheForecast[];
  /** Changes when the elevation source does (offline pack on/off): terrain is read again. */
  demKey: string;
  onClose: () => void;
  /** Back to the route card, when a route is open. */
  onBack?: () => void;
  /** Observations to pick the nearby ones from (avalanche insight on), and what opens one. */
  observations?: Observation[];
  onObservation?: (o: Observation) => void;
  /** Weather stations nearby (a list made by the caller). */
  stations?: React.ReactNode;
  /** The terrain filter's rules, when it is on: the card says which rule the point matches. */
  terrainFilter?: TerrainRule[];
  /**
   * Phone: lay the card's parts out as pages in the bottom sheet (docs/PLAN-sheet-pages.md) instead of one column.
   * `avalanche` is undefined where no forecast covers the point; `nearby` where there is nothing to list.
   */
  pages?: (parts: PointParts) => React.ReactNode;
};

export type PointParts = { here: React.ReactNode; avalanche?: React.ReactNode; nearby?: React.ReactNode };

/** Terrain under a point (elevation, slope, aspect): undefined while loading, null where there is none. */
export function useTerrain(point: { lat: number; lon: number } | undefined, demKey: string) {
  return useQuery({
    queryKey: ['terrain', point?.lat, point?.lon, demKey],
    queryFn: point
      ? () =>
          terrainAt(point.lat, point.lon).then(
            (t) => t ?? null,
            () => null,
          )
      : skipToken,
    staleTime: Infinity,
  }).data as TerrainCell | null | undefined;
}

export function PointCard({
  bundle,
  grid,
  point,
  time,
  windowH,
  forecasts,
  demKey,
  onClose,
  onBack,
  observations,
  onObservation,
  stations,
  terrainFilter,
  pages,
}: Props) {
  const S = useScales();
  const terrain = useTerrain(point, demKey);
  const sky = useSky(point);
  const dangerBg = (level: number) => S.danger.stops.find(([v]) => v === level)?.[1] ?? 'var(--soft)';

  const region = bundle.regions.find((r) => pointInRing(point.lon, point.lat, r.polygon));
  const fc = region && forecasts.find((f) => f.regionId === region.id);
  const matches = useMemo(() => (terrain && fc ? matchingProblems(terrain, fc.problems, 0) : []), [terrain, fc]);
  const steep = terrain ? terrain.slopeDeg >= 30 : false;

  const at = (id: FieldLayerId) => {
    const r = fieldAt(bundle, id, grid, time, windowH);
    return r ? { v: sampleField(r.grid, r.values, point.lat, point.lon), kind: r.source.kind } : undefined;
  };
  const wind = windAt(bundle, grid, time);
  const windDir = wind ? sampleField(wind.grid, wind.dir, point.lat, point.lon) : NaN;
  const temp = at('temperature'),
    ws = at('wind'),
    gust = at('gust'),
    snow = at('snow'),
    fl = at('freezingLevel'),
    depth = at('snowDepth');
  const past = time < Date.parse(grid.times[0]) - 3600e3;
  const cloudAt = fieldAt(bundle, 'cloudBase', grid, time, windowH);
  const cb = cloudAt ? sampleField(cloudAt.grid, cloudAt.values, point.lat, point.lon) : NaN;
  const ct = cloudAt?.upper ? sampleField(cloudAt.grid, cloudAt.upper, point.lat, point.lon) : NaN;
  const cloudRel =
    !terrain || !Number.isFinite(cb)
      ? undefined
      : terrain.elevation < cb
        ? 'below'
        : Number.isFinite(ct) && terrain.elevation > ct
          ? 'above'
          : 'in cloud';

  const wx = symbolAt(grid, point.lat, point.lon, time, cloudRel === 'in cloud');
  const CloudIcon = FIELD_SYMBOLS.cloudBase.icon;
  /**
   * A weather value from its layer: icon, label and colour scale from the layer, the rest as ValueCell takes it. A
   * function, not a component of its own: one defined in here would be a new component on every render, and React
   * would build the cells again from scratch on every time step.
   */
  const value = (
    id: FieldLayerId,
    v: number | undefined,
    rest: Omit<React.ComponentProps<typeof ValueCell>, 'icon' | 'label' | 'color' | 'value'>,
  ) => (
    <ValueCell
      key={id}
      icon={FIELD_SYMBOLS[id].icon}
      label={FIELD_SYMBOLS[id].label}
      value={v}
      color={v != null && Number.isFinite(v) ? rgbaCss(scaleColor(S[FIELDS[id].scale], v)) : undefined}
      {...rest}
    />
  );
  const z = terrain?.elevation;
  const source = past
    ? 'Past: daily values, model grid'
    : `${grid.model.name}, at the model's ground height (${grid.model.resolutionKm} km grid)`;

  // What doesn't change with the time (the filter, the forecast for this slope, observations nearby): built again only
  // when its own inputs do, so an hour step redraws just the values. The handler is read from a ref: App makes a new
  // one on every render.
  const onObs = useRef(onObservation);
  onObs.current = onObservation;
  const canOpen = !!onObservation;
  const still = useMemo(
    () => ({
      filter:
        terrain &&
        terrainFilter &&
        terrainFilter.length > 0 &&
        (() => {
          const i = matchingRule(terrain, terrainFilter);
          return (
            <div className={i >= 0 ? 'filter-here' : 'filter-here muted'}>
              <i className="swatch" style={{ background: i >= 0 ? ruleColor(terrainFilter[i], i) : 'transparent' }} />
              {i >= 0
                ? `Matches your terrain filter: ${ruleName(terrainFilter[i], i)} (${ruleText(terrainFilter[i])})`
                : 'Outside your terrain filter'}
            </div>
          );
        })(),
      danger: fc && (
        <div className="danger-here">
          <span
            className="level"
            style={{ background: dangerBg(fc.dangerLevel), color: fc.dangerLevel === 5 ? '#fff' : '#000' }}
          >
            {fc.dangerLevel || '–'}
          </span>
          <div>
            <div>
              <b>{fc.regionName}</b>
            </div>
            {!terrain ? null : matches.length === 0 ? (
              <div className="muted">No avalanche problem for this aspect and elevation</div>
            ) : (
              <div className={steep ? 'hit' : 'muted'}>
                {steep
                  ? 'This slope matches: '
                  : `${Math.round(terrain.slopeDeg)}°, not avalanche terrain. Aspect and elevation match: `}
                {matches.map((m) => m.label).join(', ')}
              </div>
            )}
          </div>
        </div>
      ),
      observations: observations && canOpen && (
        <NearbyObservations
          observations={observations}
          target={point}
          elevation={terrain?.elevation}
          onOpen={(o) => onObs.current?.(o)}
        />
      ),
    }),
    [terrain, terrainFilter, fc, matches, steep, observations, canOpen, point, S],
  );

  const here = (
    <>
      <CardHead
        icon={TbMapPin}
        title={
          <div className="point-title">
            {point.place && <b>{point.place.name}</b>}
            <span className="coords">
              {[
                point.place?.kind,
                point.place?.heightM !== undefined && fmtM(point.place.heightM),
                `${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
        }
        back={onBack && { icon: TbRoute, label: 'Back to the route', onClick: onBack }}
        onClose={onClose}
      />

      {/* At a glance: the hour's weather as one symbol, first in the terrain row, at its icons' size, its words beside it. */}
      <TerrainRow terrain={terrain} />

      {/* The weather here: a summary symbol heads the values; where they come from behind the "i". */}
      <div className="vals-head">
        {wx ? (
          <>
            <WeatherIcon symbol={wx} size={20} />
            <b>{weatherSymbolText(wx)}</b>
          </>
        ) : (
          <b>Weather</b>
        )}
        <InfoTip>{source}</InfoTip>
      </div>
      <div className="vals">
        {value('temperature', temp?.v, { unit: '°C', digits: 1 })}
        {value('wind', ws?.v, {
          unit: 'm/s',
          gust: gust?.v,
          direction: Number.isFinite(windDir) ? (windDir + 180) % 360 : undefined,
        })}
        {value('snow', snow?.v, {
          unit: 'cm',
          digits: 1,
          accum: WINDOW_TEXT[Math.abs(windowH)] ?? `${Math.abs(windowH)} h`,
        })}
        {value('freezingLevel', fl?.v, { unit: 'm', diff: z != null && fl ? fl.v - z : undefined })}
        {value('snowDepth', depth?.v, { unit: 'cm' })}
        <ValueCell
          icon={CloudIcon}
          color={null}
          unit="m"
          label={
            Number.isFinite(cb)
              ? `Lowest cloud layer: base ${Math.round(cb)} m${Number.isFinite(ct) ? `, top ${Math.round(ct)} m` : ''}`
              : 'Lowest cloud layer'
          }
          value={Number.isFinite(cb) ? cb : undefined}
          text={cloudAt ? 'no low cloud' : undefined}
          diff={cloudRel === 'in cloud' || z == null ? undefined : cb - z}
          details={cloudRel === 'in cloud' ? 'in cloud' : undefined}
        />
      </div>
      <SunDay sky={sky} time={time} scale={S.sun} cloud={grid} />

      {still.filter}
    </>
  );
  if (pages) {
    // Each page is a card of its own, so the card's styles hold on every page.
    const nearby =
      still.observations || stations ? (
        <div className="card point-card">
          {still.observations}
          {stations}
        </div>
      ) : undefined;
    return pages({
      here: <div className="card point-card">{here}</div>,
      avalanche: still.danger ? <div className="card point-card">{still.danger}</div> : undefined,
      nearby,
    });
  }
  return (
    <div className="card point-card">
      {here}
      {still.danger && (
        <Section
          id="card-danger"
          title={
            <>
              <DangerIcon size={14} /> Avalanche forecast
            </>
          }
          extra={fc?.dangerLevel || undefined}
        >
          {still.danger}
        </Section>
      )}
      {still.observations}
      {stations}
    </div>
  );
}
