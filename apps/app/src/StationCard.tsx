// A weather station: the card in the side panel (who runs it, how well it is placed, its latest values), its graphs
// under the timeline (measured, then the forecast at its spot), and the list of stations near a point or a route.
import { Button } from './ui/Button';
import { Section } from './ui/Section';
import { useEffect, useMemo, useState } from 'react';
import { TbArrowNarrowUp, TbBuildingBroadcastTower, TbDropletHalf, TbDroplets, TbMapPin, TbX } from 'react-icons/tb';
import type { IconType } from 'react-icons';
import {
  EXPOSURE_TEXT, nearbyStations, rgbaCss, scaleColor,
  type LatLon, type ScaleId, type Station, type StationElement, type StationLatest, type StationSeries, type TimeRange, type WeatherGrid,
} from '@snowy/core';
import { getStationSeries } from './data/stations';
import { STALE_H, stationText } from './stations';
import { StationTimeline } from './ui/StationTimeline';
import { useWidth } from './ui/useWidth';
import { FIELD_SYMBOLS } from './ui/symbols';
import { useScales } from './scales';
import { InfoTip } from './ui/InfoTip';
import { ValueCell } from './ui/ValueCell';
import { TerrainRow } from './ui/TerrainRow';
import { SunDay } from './ui/SunDay';
import { useSky } from './sunHours';
import { useTerrain } from './PointCard';

const HOUR = 3600e3;
const ago = (ms: number) => { const h = ms / HOUR; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`; };
const km = (m: number) => (m < 950 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(m < 9500 ? 1 : 0)} km`);

/**
 * The values, laid out as on the point card: the layer's icon, a swatch in its colour scale, value and unit. Wind
 * carries the gust and the direction (as on the point card); the gust has a cell of its own only without a mean.
 */
const ROWS: { el: StationElement; label: string; icon: IconType; scale?: ScaleId; unit: string }[] = [
  { el: 'temperature', label: 'Air temperature', icon: FIELD_SYMBOLS.temperature.icon, scale: 'temperature', unit: '°C' },
  { el: 'windSpeed', label: 'Wind, mean over the hour (· the strongest gust)', icon: FIELD_SYMBOLS.wind.icon, scale: 'wind', unit: 'm/s' },
  { el: 'windGust', label: 'Strongest gust in the hour', icon: FIELD_SYMBOLS.gust.icon, scale: 'wind', unit: 'm/s gust' },
  { el: 'precipitation', label: 'Precipitation in the last hour (rain and snow as water)', icon: FIELD_SYMBOLS.precip.icon, scale: 'rainRate', unit: 'mm/h' },
  { el: 'snowDepth', label: 'Snow depth', icon: FIELD_SYMBOLS.snowDepth.icon, scale: 'snowDepth', unit: 'cm' },
  { el: 'snowWater', label: 'Water in the snowpack (snow pillow)', icon: TbDroplets, unit: 'mm water' },
  { el: 'humidity', label: 'Relative humidity', icon: TbDropletHalf, unit: '%' },
];
/** How the station is doing, by its newest value: live (an hour or two, as stations send hourly), late, or silent. */
const LIVE_H = 2;
function health(newestAgoMs: number | undefined) {
  if (newestAgoMs === undefined) return { cls: 'off', text: 'Silent: nothing in the last 6 hours' };
  const h = newestAgoMs / HOUR;
  return h <= LIVE_H ? { cls: 'live', text: `Live: last measurement within ${LIVE_H} hours` }
    : { cls: 'late', text: `Late: nothing new for over ${LIVE_H} hours` };
}
/** A value without its unit (the cell writes the unit). */
const bare = (el: StationElement, v: number) => stationText(el, v).replace(/\s*(cm|%)$/, '').replace(/°$/, '');

/** The station's hours over the slider's span up to now (at most the 14 days kept). */
export function useStationSeries(station: Station | undefined, range: TimeRange | undefined) {
  const [series, setSeries] = useState<StationSeries>();
  const hours = range ? Math.min(14 * 24, Math.max(24, Math.ceil((range.now - range.start) / HOUR) + 1)) : 0;
  const nowH = range ? Math.floor(range.now / HOUR) : 0;
  useEffect(() => {
    if (!station || !hours) return setSeries(undefined);
    let live = true;
    setSeries((s) => (s?.station.id === station.id ? s : undefined));
    getStationSeries(station.id, hours).then((s) => live && s && setSeries(s), () => undefined);
    return () => { live = false; };
  }, [station?.id, hours, nowH]);
  return series?.station.id === station?.id ? series : undefined;
}

export function StationCard({ station, latest, time, cloud, demKey, onPoint, onClose }: {
  station: Station;
  latest?: StationLatest[string];
  /** The slider's time, for the sun through the day. */
  time: number;
  /** The model grid with cloud cover at the station, to dim the sun strip. */
  cloud?: WeatherGrid;
  /** Changes when the elevation source does: terrain is read again. */
  demKey: string;
  /** Open the point card at the station: terrain, avalanche forecast, the model's values. */
  onPoint: () => void;
  onClose: () => void;
}) {
  const S = useScales();
  // The fixed facts of the place, as on the point card: the ground under the station and its sun through the day.
  const here = station.position;
  const terrain = useTerrain(here, demKey);
  const sky = useSky(here);
  const now = Date.now();
  const dir = latest?.windDirection?.v;
  // Most values come in together: their age is said once, and on a value only where it is older.
  const times = Object.values(latest ?? {}).map((l) => Date.parse(l!.time));
  const newest = times.length ? Math.max(...times) : undefined;
  const gustWithWind = station.elements.includes('windSpeed') && !!latest?.windSpeed;
  return (
    <div className="card station-card">
      <header>
        <TbBuildingBroadcastTower size={16} />
        <b className="name">{station.name}</b>
        <Button small icon={TbMapPin} label="This spot: terrain, forecast, avalanche problems" onClick={onPoint} />
        <Button small icon={TbX} label="Close" onClick={onClose} />
      </header>
      <TerrainRow terrain={terrain} elevation={Number.isFinite(station.elevation) ? station.elevation : undefined}
        elevationTitle={Number.isFinite(station.elevation) ? 'The station’s height, as MET gives it' : 'Elevation'} />
      <div className="vals">
        {ROWS.filter((r) => station.elements.includes(r.el) && !(r.el === 'windGust' && gustWithWind)).map(({ el, label, icon, scale, unit }) => {
          const l = latest?.[el], t = l && Date.parse(l.time);
          const old = t !== undefined && now - t > STALE_H * HOUR;
          const gust = el === 'windSpeed' ? latest?.windGust : undefined;
          return (
            <ValueCell key={el} icon={icon} className={old ? 'old' : ''}
              title={`${label}${t !== undefined ? `, measured ${ago(now - t)} ago` : ': nothing in the last 6 hours'}`}
              color={scale ? (l ? rgbaCss(scaleColor(S[scale], l.v)) : undefined) : null}
              value={l ? bare(el, l.v) : '–'}
              unit={gust ? `${unit} · ${stationText('windGust', gust.v)}` : unit}
              extra={el === 'windSpeed' && dir !== undefined && <TbArrowNarrowUp size={15} style={{ transform: `rotate(${dir + 180}deg)` }} />}
              note={t !== undefined && newest !== undefined && newest - t > 30 * 60e3 && <span className="age">{ago(now - t)}</span>} />
          );
        })}
      </div>
      <SunDay sky={sky} time={time} scale={S.sun} cloud={cloud} />
      <div className="muted credit">
        {(() => { const h = health(newest !== undefined ? now - newest : undefined); return <i className={`beacon ${h.cls}`} title={h.text} />; })()}
        {newest !== undefined ? `Measured ${ago(now - newest)} ago` : 'Nothing in the last 6 hours'}
        {station.exposure && <><br /><span className={`exposure ${station.exposure}`} title="How well the station is placed for wind (WMO exposure category, as MET rates it)">Siting: {EXPOSURE_TEXT[station.exposure]}</span></>}
        <br />
        Data: {[station.source, ...station.owners.filter((o) => !station.source.includes(o))].join(', ')}{' '}
        <InfoTip>
          Measured at the station, at its own height and place: a valley station can be calm while the ridge above blows.
          Under the timeline: what it measured, then the forecast for this spot. Values the network flags as doubtful are
          left out.
        </InfoTip>
      </div>
    </div>
  );
}

export function StationDrawer({ station, series, grid, range, time, onTime }: {
  station: Station;
  series?: StationSeries;
  grid: WeatherGrid;
  range: TimeRange;
  time: number;
  onTime: (t: number) => void;
}) {
  const S = useScales();
  const [ref, width] = useWidth<HTMLDivElement>();
  return (
    <>
      <div ref={ref} className="drawer-chart">
        {width > 0 && <StationTimeline width={width} range={range} series={series} grid={grid} time={time} onTime={onTime} />}
      </div>
      <div className="drawer-side">
        <div className="muted">
          <b>{station.name}</b>{Number.isFinite(station.elevation) ? ` · ${Math.round(station.elevation)} m` : ''}<br />
          Until now: measured. After: {grid.model.name} at this spot (the model's ground height).
        </div>
        <div className="key">
          <span><i className="ln" />measured</span>
          <span><i className="ln fc" />forecast</span>
          <span><i className="ln dots" />gusts</span>
          <span><i className="sw measured" />measured precipitation</span>
          <span><i className="sw" style={{ background: S.snow.stops[3][1] }} />snow</span>
          <span><i className="sw" style={{ background: S.rain.stops[3][1] }} />rain (forecast)</span>
          <span>↑ where the wind blows</span>
        </div>
      </div>
    </>
  );
}

export function NearbyStations({ stations, latest, target, elevation, onOpen }: {
  stations: Station[];
  latest?: StationLatest;
  target: LatLon | LatLon[];
  elevation?: number;
  onOpen: (s: Station) => void;
}) {
  const route = Array.isArray(target);
  const key = route ? target.map((p) => `${p.lat},${p.lon}`).join(';') : `${target.lat},${target.lon}`;
  const near = useMemo(() => nearbyStations(stations, target, { radiusM: route ? 10000 : 15000 }), [stations, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Section id="near-stations" className="nearby-obs nearby-stations" title={<><TbBuildingBroadcastTower size={14} /> Stations nearby</>} extra={near.length || undefined}>
      {!near.length ? <p className="hint">None within {route ? '10 km of the route' : '15 km'}.</p> : (
        <ul>
          {near.map(({ station: s, distanceM, alongM }) => {
            const l = latest?.[s.id];
            const now = [l?.temperature && stationText('temperature', l.temperature.v), l?.windSpeed && `${stationText('windSpeed', l.windSpeed.v)}${l?.windGust ? `–${stationText('windGust', l.windGust.v)}` : ''} m/s`].filter(Boolean).join(' · ');
            return (
              <li key={s.id}>
                <button onClick={() => onOpen(s)} title={`${s.name}: open`}>
                  <TbBuildingBroadcastTower size={14} />
                  <span className="what">
                    <b>{s.name}</b>
                    <span className="muted">
                      {Number.isFinite(s.elevation) && (elevation != null
                        ? <>{Math.round(s.elevation)} m <span className={s.elevation >= elevation ? 'up' : 'down'}>({s.elevation >= elevation ? '+' : '−'}{Math.abs(Math.round(s.elevation - elevation))})</span></>
                        : <>{Math.round(s.elevation)} m</>)}
                    </span>
                  </span>
                  <span className="where">
                    <b>{alongM != null ? `km ${(alongM / 1000).toFixed(1)}` : km(distanceM)}</b>
                    <span className="muted">{alongM != null ? `${km(distanceM)} off` : now || 'no recent values'}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
