// The card for a picked point, in the side panel: terrain under it, the avalanche forecast for that exact slope, and
// the conditions at the slider's time. The graphs over time are under the timeline (PointDrawer).
import { Button } from './ui/Button';
import { NearbyObservations } from './ui/NearbyObservations';
import { useEffect, useState } from 'react';
import {
  FIELDS, aspectSector, fieldAt, matchingProblems, matchingRule, pointInRing, ruleColor, ruleName, weatherSymbolText, rgbaCss, sampleField, scaleColor, windAt,
  type AreaBundle, type AvalancheForecast, type FieldLayerId, type Observation, type TerrainCell, type TerrainRule, type WeatherGrid,
} from '@snowy/core';
import { TbAngle, TbArrowNarrowUp, TbMapPin, TbMountain, TbRoute, TbX } from 'react-icons/tb';
import { useSky } from './sunHours';
import { SunDay } from './ui/SunDay';
import { ValueCell } from './ui/ValueCell';
import { terrainAt } from './map/analysisProtocol';
import { TerrainRow } from './ui/TerrainRow';
import { FIELD_SYMBOLS, OVERLAY_SYMBOLS } from './ui/symbols';
import { Section } from './ui/Section';
import { symbolAt, WeatherIcon } from './ui/WeatherIcon';
const DangerIcon = OVERLAY_SYMBOLS.danger.icon;
import { ruleText } from './ui/TerrainFilter';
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
  /** The terrain filter's rules, when it is on: the card says which rule the point matches. */
  terrainFilter?: TerrainRule[];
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

export function PointCard({ bundle, grid, point, time, windowH, forecasts, demKey, onClose, onBack, observations, onObservation, stations, terrainFilter }: Props) {
  const S = useScales();
  const terrain = useTerrain(point, demKey);
  const sky = useSky(point);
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

  const wx = symbolAt(grid, point.lat, point.lon, time, cloudRel === 'in cloud');
  const CloudIcon = FIELD_SYMBOLS.cloudBase.icon;
  const Value = ({ id, v, unit, digits = 0, extra, note }: { id: FieldLayerId; v?: number; unit: string; digits?: number; extra?: React.ReactNode; note?: React.ReactNode }) => {
    const ok = v != null && Number.isFinite(v);
    return (
      <ValueCell icon={FIELD_SYMBOLS[id].icon} title={FIELD_SYMBOLS[id].label} color={ok ? rgbaCss(scaleColor(S[FIELDS[id].scale], v)) : undefined}
        value={ok ? v.toFixed(digits) : '–'} unit={unit} extra={extra} note={note} />
    );
  };

  return (
    <div className="card point-card">
      <header>
        <TbMapPin size={16} />
        <span className="coords">{point.lat.toFixed(4)}, {point.lon.toFixed(4)}</span>
        {onBack && <Button small icon={TbRoute} label="Back to the route" onClick={onBack} />}
        <Button small icon={TbX} label="Close" onClick={onClose} />
      </header>

      {/* At a glance: the hour's weather as one symbol, first in the terrain row, at its icons' size, its words beside it. */}
      <TerrainRow terrain={terrain} lead={wx && <div className="wx-item" title={weatherSymbolText(wx)}><WeatherIcon symbol={wx} size={20} /><span>{weatherSymbolText(wx)}</span></div>} />

      <div className="vals">
        <Value id="temperature" v={temp?.v} unit="°C" digits={1} />
        <Value id="wind" v={ws?.v} unit={gust && Number.isFinite(gust.v) ? `m/s · ${gust.v.toFixed(0)}` : 'm/s'}
          extra={Number.isFinite(windDir) && <TbArrowNarrowUp size={15} style={{ transform: `rotate(${windDir + 180}deg)` }} />} />
        <Value id="snow" v={snow?.v} unit={`cm · Σ ${windowH < 0 ? 'next ' : ''}${WINDOW_TEXT[Math.abs(windowH)] ?? `${Math.abs(windowH)} h`}`} digits={1} />
        <Value id="freezingLevel" v={fl?.v} unit="m"
          note={terrain && fl && Number.isFinite(fl.v) && `${fl.v >= terrain.elevation ? `+${Math.round(fl.v - terrain.elevation)}` : `−${Math.round(terrain.elevation - fl.v)}`} m`} />
        <Value id="snowDepth" v={depth?.v} unit="cm" />
        {Number.isFinite(cb)
          ? <ValueCell icon={CloudIcon} title="Lowest cloud layer: base–top" color={null} value={Math.round(cb)}
            unit={`–${Number.isFinite(ct) ? Math.round(ct) : '?'} m`} note={cloudRel} />
          : <ValueCell icon={CloudIcon} title="Lowest cloud layer: base–top" color={null} value="" unit={cloudAt ? 'no low cloud' : '–'} />}
      </div>
      <SunDay sky={sky} time={time} scale={S.sun} cloud={grid} />
      <div className="muted">
        {past ? 'Past: daily values, model grid' : `${grid.model.name}, at the model's ground height (${grid.model.resolutionKm} km grid)`}
      </div>

      {terrain && terrainFilter && terrainFilter.length > 0 && (() => {
        const i = matchingRule(terrain, terrainFilter);
        return (
          <div className={i >= 0 ? 'filter-here' : 'filter-here muted'}>
            <i className="swatch" style={{ background: i >= 0 ? ruleColor(terrainFilter[i], i) : 'transparent' }} />
            {i >= 0 ? `Matches your terrain filter: ${ruleName(terrainFilter[i], i)} (${ruleText(terrainFilter[i])})` : 'Outside your terrain filter'}
          </div>
        );
      })()}
      {fc && (
        <Section id="card-danger" title={<><DangerIcon size={14} /> Avalanche forecast</>} extra={fc.dangerLevel || undefined}>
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
        </Section>
      )}

      {observations && onObservation && (
        <NearbyObservations observations={observations} target={point} elevation={terrain?.elevation} onOpen={onObservation} />
      )}
      {stations}
    </div>
  );
}
