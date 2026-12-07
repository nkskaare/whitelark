// The card for a picked point: terrain under it, the avalanche forecast for that exact slope, the conditions at the
// slider's time, and two graphs (forecast ahead, last two weeks). Graphs first; numbers for the chosen time only.
import { useEffect, useState } from 'react';
import {
  DEFAULT_SCALES, FIELDS, aspectSector, fieldAt, matchingProblems, pointInRing, rgbaCss, sampleField, scaleColor, windAt,
  type AreaBundle, type AvalancheForecast, type FieldLayerId, type TerrainCell, type WeatherGrid,
} from '@snowy/core';
import { TbAngle, TbArrowNarrowUp, TbMapPin, TbMountain, TbRoute, TbX } from 'react-icons/tb';
import { terrainAt } from './map/analysisProtocol';
import { AspectRose } from './ui/AspectRose';
import { DayStrip } from './ui/DayStrip';
import { Meteogram } from './ui/Meteogram';
import { FIELD_SYMBOLS } from './ui/symbols';

const fmtM = (m: number) => `${Math.round(m).toLocaleString('nb-NO')} m`;
const dangerBg = (level: number) => DEFAULT_SCALES.danger.stops.find(([v]) => v === level)?.[1] ?? 'var(--soft)';
const WINDOW_TEXT: Record<number, string> = { 24: '24 h', 72: '3 d', 168: '7 d', 336: '14 d' };

type Props = {
  bundle: AreaBundle;
  grid: WeatherGrid;
  point: { lat: number; lon: number };
  time: number;
  onTime: (t: number) => void;
  windowH: number;
  forecasts: AvalancheForecast[];
  /** Changes when the elevation source does (offline pack on/off): terrain is read again. */
  demKey: string;
  onClose: () => void;
  /** Back to the route card, when a route is open. */
  onBack?: () => void;
};

export function PointCard({ bundle, grid, point, time, onTime, windowH, forecasts, demKey, onClose, onBack }: Props) {
  const [terrain, setTerrain] = useState<TerrainCell | null>();
  useEffect(() => {
    let live = true;
    setTerrain(undefined);
    terrainAt(point.lat, point.lon).then((t) => live && setTerrain(t ?? null), () => live && setTerrain(null));
    return () => void (live = false);
  }, [point.lat, point.lon, demKey]);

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

  const Value = ({ id, v, unit, digits = 0, extra }: { id: FieldLayerId; v?: number; unit: string; digits?: number; extra?: React.ReactNode }) => {
    const Icon = FIELD_SYMBOLS[id].icon;
    const ok = v != null && Number.isFinite(v);
    const bg = ok ? rgbaCss(scaleColor(DEFAULT_SCALES[FIELDS[id].scale], v)) : undefined;
    return (
      <div className="val" title={FIELD_SYMBOLS[id].label}>
        <Icon size={16} />
        <span className="swatch" style={{ background: bg }} />
        <b>{ok ? v.toFixed(digits) : '–'}</b><span className="u">{unit}</span>{extra}
      </div>
    );
  };

  const others = bundle.weather.filter((g) => g !== grid);

  return (
    <div className="panel point-card">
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
          <span className="swatch" style={{ background: terrain ? rgbaCss(scaleColor(DEFAULT_SCALES.slope, terrain.slopeDeg)) : undefined }} />
          <b>{terrain ? `${Math.round(terrain.slopeDeg)}°` : '–'}</b>
        </div>
        <div title="Aspect: the way the slope faces">
          {terrain && terrain.slopeDeg >= 5
            ? <><AspectRose aspects={[aspectSector(terrain.aspectDeg)]} size={30} /><b>{aspectSector(terrain.aspectDeg)}</b></>
            : <span className="muted">flat</span>}
        </div>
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

      <div className="vals">
        <Value id="temperature" v={temp?.v} unit="°C" digits={1} />
        <Value id="wind" v={ws?.v} unit={gust && Number.isFinite(gust.v) ? `m/s · ${gust.v.toFixed(0)}` : 'm/s'}
          extra={Number.isFinite(windDir) && <TbArrowNarrowUp size={15} style={{ transform: `rotate(${windDir + 180}deg)` }} />} />
        <Value id="snow" v={snow?.v} unit={`cm · Σ ${WINDOW_TEXT[windowH] ?? `${windowH} h`}`} digits={1} />
        <Value id="freezingLevel" v={fl?.v} unit="m"
          extra={terrain && fl && Number.isFinite(fl.v) && (
            <span className="rel">{fl.v >= terrain.elevation ? `+${Math.round(fl.v - terrain.elevation)}` : `−${Math.round(terrain.elevation - fl.v)}`} m</span>
          )} />
        <Value id="snowDepth" v={depth?.v} unit="cm" />
      </div>
      <div className="muted">
        {past ? 'Past: daily values, model grid' : `${grid.model.name}, at the model's ground height (${grid.model.resolutionKm} km grid)`}
      </div>

      <h3>Forecast</h3>
      <Meteogram grid={grid} others={others} point={point} elevation={terrain?.elevation} time={time} onTime={onTime} />
      <div className="key">
        <span><i className="sw" style={{ background: DEFAULT_SCALES.snow.stops[3][1] }} />snow</span>
        <span><i className="sw" style={{ background: DEFAULT_SCALES.rain.stops[3][1] }} />rain</span>
        <span><i className="ln dots" />gusts</span>
        <span><i className="ln ghost" />other models</span>
        <span><i className="sw frozen" />below 0 °C</span>
      </div>

      <h3>Last two weeks</h3>
      <DayStrip daily={bundle.daily ?? []} point={point} time={time} onTime={onTime} />
      <div className="key"><span>new snow · snow depth · strongest wind · temperature range</span></div>
    </div>
  );
}
