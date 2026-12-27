// The card for a picked point, in the side panel: terrain under it, the avalanche forecast for that exact slope, and
// the conditions at the slider's time. The graphs over time are under the timeline (PointDrawer).
import { CardHead, type CardBack } from './ui/CardHead';
import { Button } from './ui/Button';
import { NearbyObservations } from './ui/NearbyObservations';
import { skipToken, useQuery } from '@tanstack/react-query';
import { useMemo, useRef } from 'react';
import {
  aspectSector,
  matchingProblems,
  matchingRule,
  pointInRing,
  ruleColor,
  ruleName,
  type AreaBundle,
  type AvalancheForecast,
  type Observation,
  type TerrainCell,
  type TerrainRule,
  type WeatherGrid,
} from '@whitelark/core';
import { TbAngle, TbArrowNarrowUp, TbMapPin, TbMountain, TbRoute } from 'react-icons/tb';
import { useSky } from './sunHours';
import { SunDay } from './ui/SunDay';
import { WeatherHere } from './ui/WeatherHere';
import type { MapPick } from './map/nameAt';
import { terrainAt } from './map/analysisProtocol';
import { TerrainRow } from './ui/TerrainRow';
import { OVERLAY_SYMBOLS } from './ui/symbols';
import { Section } from './ui/Section';
const DangerIcon = OVERLAY_SYMBOLS.danger.icon;
import { ruleText } from './ui/TerrainFilter';
import { useScales } from './scales';
import './PointCard.css';

const fmtM = (m: number) => `${Math.round(m).toLocaleString('nb-NO')} m`;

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
  /** To the card it was opened from. */
  back?: CardBack;
  /** Observations to pick the nearby ones from (avalanche insight on), and what opens one. */
  observations?: Observation[];
  onObservation?: (o: Observation) => void;
  /** Weather stations nearby (a list made by the caller). */
  stations?: React.ReactNode;
  /** Routes nearby, likewise; and what starts a new one here (Routes on among the map features). */
  routes?: React.ReactNode;
  onDraw?: () => void;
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
  back,
  observations,
  onObservation,
  stations,
  routes,
  onDraw,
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

  const coords = `${point.lat.toFixed(4)}, ${point.lon.toFixed(4)}`;
  // Under a place's name: what it is, its height and where. Without one, the coordinates are the name.
  const about =
    point.place &&
    [point.place.kind, point.place.heightM !== undefined && fmtM(point.place.heightM), coords]
      .filter(Boolean)
      .join(' · ');
  const here = (
    <>
      <CardHead
        icon={TbMapPin}
        title={<b>{point.place?.name ?? coords}</b>}
        sub={about}
        action={
          onDraw && (
            <Button small icon={TbRoute} label="Draw a route from here" className="draw-route" onClick={onDraw}>
              <span>Draw route</span>
            </Button>
          )
        }
        back={back}
        onClose={onClose}
      />

      {/* At a glance: the hour's weather as one symbol, first in the terrain row, at its icons' size, its words beside it. */}
      <TerrainRow terrain={terrain} />

      <WeatherHere
        bundle={bundle}
        grid={grid}
        at={point}
        elevation={terrain?.elevation}
        time={time}
        windowH={windowH}
      />
      <SunDay sky={sky} time={time} scale={S.sun} cloud={grid} />

      {still.filter}
    </>
  );
  if (pages) {
    // Each page is a card of its own, so the card's styles hold on every page.
    const nearby =
      still.observations || stations || routes ? (
        <div className="card point-card">
          {routes}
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
      {routes}
      {still.observations}
      {stations}
    </div>
  );
}
