// The card for a picked point, in the side panel: terrain under it, the avalanche forecast for that exact slope, and
// the conditions at the slider's time. The graphs over time are under the timeline (PointDrawer).
import { NearbyObservations } from './ui/NearbyObservations';
import { useEffect, useState } from 'react';
import {
  FIELDS, aspectSector, fieldAt, matchingProblems, pointInRing, rgbaCss, sampleField, scaleColor, windAt,
  type AreaBundle, type AvalancheForecast, type FieldLayerId, type Observation, type TerrainCell, type WeatherGrid,
} from '@snowy/core';
import { TbAngle, TbArrowNarrowUp, TbMapPin, TbMountain, TbRoute, TbSun, TbX } from 'react-icons/tb';
import { dayStart, fmtHours, sunHours, useSky } from './sunHours';
import { terrainAt } from './map/analysisProtocol';
import { AspectRose } from './ui/AspectRose';
import { FIELD_SYMBOLS } from './ui/symbols';
import { useScales } from './scales';

const fmtM = (m: number) => `${Math.round(m).toLocaleString('nb-NO')} m`;
const WINDOW_TEXT: Record<number, string> = { 24: '24 h', 72: '3 d', 168: '7 d', 336: '14 d' };

type Props = {
  bundle: AreaBundle;
  grid: WeatherGrid;
  point: { lat: number; lon: number };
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
};

/** Terrain under a point (elevation, slope, aspect): undefined while loading, null where there is none. */
export function useTerrain(point: { lat: number; lon: number } | undefined, demKey: string) {
  const [terrain, setTerrain] = useState<TerrainCell | null>();
  useEffect(() => {
    if (!point) return;
    let live = true;
    setTerrain(undefined);
    terrainAt(point.lat, point.lon).then((t) => live && setTerrain(t ?? null), () => live && setTerrain(null));
    return () => void (live = false);
  }, [point?.lat, point?.lon, demKey]);
  return terrain;
}

export function PointCard({ bundle, grid, point, time, windowH, forecasts, demKey, onClose, onBack, observations, onObservation, stations }: Props) {
  const S = useScales();
  const terrain = useTerrain(point, demKey);
  const sky = useSky(point);
  const day = dayStart(time);
  const sunSoFar = sky && sunHours(sky, day, time), sunDay = sky && sunHours(sky, day, day + 24 * 3600e3);
  const dangerBg = (level: number) => S.danger.stops.find(([v]) => v === level)?.[1] ?? 'var(--soft)';

  const region = bundle.regions.find((r) => pointInRing(point.lon, point.lat, r.polygon));
  const fc = region && forecasts.find((f) => f.regionId === region.id);
  const matches = terrain && fc ? matchingProblems(terrain, fc.problems, 0) : [];
  const steep = terrain ? terrain.slopeDeg >= 30 : false;

  const at = (id: FieldLayerId) => {
    const r = fieldAt(bundle, id, grid, time, windowH);
    return r ? { v: sampleField(r.grid, r.values, point.lat, point.lon), kind: r.source.kind } : undefined;
  };
  const wind = windAt(bundle, grid, time);
  const windDir = wind ? sampleField(wind.grid, wind.dir, point.lat, point.lon) : NaN;
  const temp = at('temperature'), ws = at('wind'), gust = at('gust'), snow = at('snow'), fl = at('freezingLevel'), depth = at('snowDepth');
  const past = time < Date.parse(grid.times[0]) - 3600e3;
  const cloudAt = fieldAt(bundle, 'cloudBase', grid, time, windowH);
  const cb = cloudAt ? sampleField(cloudAt.grid, cloudAt.values, point.lat, point.lon) : NaN;
  const ct = cloudAt?.upper ? sampleField(cloudAt.grid, cloudAt.upper, point.lat, point.lon) : NaN;
  const cloudRel = !terrain || !Number.isFinite(cb) ? undefined
    : terrain.elevation < cb ? 'below' : Number.isFinite(ct) && terrain.elevation > ct ? 'above' : 'in cloud';

  const CloudIcon = FIELD_SYMBOLS.cloudBase.icon;
  const Value = ({ id, v, unit, digits = 0, extra }: { id: FieldLayerId; v?: number; unit: string; digits?: number; extra?: React.ReactNode }) => {
    const Icon = FIELD_SYMBOLS[id].icon;
    const ok = v != null && Number.isFinite(v);
    const bg = ok ? rgbaCss(scaleColor(S[FIELDS[id].scale], v)) : undefined;
    return (
      <div className="val" title={FIELD_SYMBOLS[id].label}>
        <Icon size={16} />
        <span className="swatch" style={{ background: bg }} />
        <b>{ok ? v.toFixed(digits) : '–'}</b><span className="u">{unit}</span>{extra}
      </div>
    );
  };

  return (
    <div className="card point-card">
      <header>
        <TbMapPin size={16} />
        <span className="coords">{point.lat.toFixed(4)}, {point.lon.toFixed(4)}</span>
        {onBack && <button className="ib small" title="Back to the route" onClick={onBack}><TbRoute /></button>}
        <button className="ib small" title="Close" onClick={onClose}><TbX /></button>
      </header>

      <div className="terrain">
        <div title="Elevation"><TbMountain size={18} /><b>{terrain ? fmtM(terrain.elevation) : terrain === null ? '–' : '…'}</b></div>
        <div title="Slope angle (10 m)">
          <TbAngle size={18} />
          <span className="swatch" style={{ background: terrain ? rgbaCss(scaleColor(S.slope, terrain.slopeDeg)) : undefined }} />
          <b>{terrain ? `${Math.round(terrain.slopeDeg)}°` : '–'}</b>
        </div>
        <div title="Aspect: the way the slope faces">
          {terrain && terrain.slopeDeg >= 5
            ? <><AspectRose aspects={[aspectSector(terrain.aspectDeg)]} size={30} /><b>{aspectSector(terrain.aspectDeg)}</b></>
            : <span className="muted">flat</span>}
        </div>
        <div title={sky ? `Direct sun on this slope (terrain and its facing; cloud aside): ${fmtHours(sunSoFar!)} h by ${new Date(time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} of ${fmtHours(sunDay!)} h this day` : 'Sun hours'}>
          <TbSun size={18} /><b>{sky ? fmtHours(sunSoFar!) : '…'}</b>{sky && <span className="u">/ {fmtHours(sunDay!)} h</span>}
        </div>
      </div>

      <div className="vals">
        <Value id="temperature" v={temp?.v} unit="°C" digits={1} />
        <Value id="wind" v={ws?.v} unit={gust && Number.isFinite(gust.v) ? `m/s · ${gust.v.toFixed(0)}` : 'm/s'}
          extra={Number.isFinite(windDir) && <TbArrowNarrowUp size={15} style={{ transform: `rotate(${windDir + 180}deg)` }} />} />
        <Value id="snow" v={snow?.v} unit={`cm · Σ ${windowH < 0 ? 'next ' : ''}${WINDOW_TEXT[Math.abs(windowH)] ?? `${Math.abs(windowH)} h`}`} digits={1} />
        <Value id="freezingLevel" v={fl?.v} unit="m"
          extra={terrain && fl && Number.isFinite(fl.v) && (
            <span className="rel">{fl.v >= terrain.elevation ? `+${Math.round(fl.v - terrain.elevation)}` : `−${Math.round(terrain.elevation - fl.v)}`} m</span>
          )} />
        <Value id="snowDepth" v={depth?.v} unit="cm" />
        <div className="val" title="Lowest cloud layer: base–top">
          <CloudIcon size={16} />
          {Number.isFinite(cb)
            ? <><b>{Math.round(cb)}</b><span className="u">–{Number.isFinite(ct) ? Math.round(ct) : '?'} m</span>{cloudRel && <span className="rel">{cloudRel}</span>}</>
            : <span className="u">{cloudAt ? 'no low cloud' : '–'}</span>}
        </div>
      </div>
      <div className="muted">
        {past ? 'Past: daily values, model grid' : `${grid.model.name}, at the model's ground height (${grid.model.resolutionKm} km grid)`}
      </div>

      {fc && (
        <div className="danger-here">
          <span className="level" style={{ background: dangerBg(fc.dangerLevel), color: fc.dangerLevel === 5 ? '#fff' : '#000' }}>{fc.dangerLevel || '–'}</span>
          <div>
            <div><b>{fc.regionName}</b></div>
            {!terrain ? null : matches.length === 0
              ? <div className="muted">No avalanche problem for this aspect and elevation</div>
              : (
                <div className={steep ? 'hit' : 'muted'}>
                  {steep ? 'This slope matches: ' : `${Math.round(terrain.slopeDeg)}°, not avalanche terrain. Aspect and elevation match: `}
                  {matches.map((m) => m.label).join(', ')}
                </div>
              )}
          </div>
        </div>
      )}

      {observations && onObservation && (
        <NearbyObservations observations={observations} target={point} elevation={terrain?.elevation} onOpen={onObservation} />
      )}
      {stations}
    </div>
  );
}
