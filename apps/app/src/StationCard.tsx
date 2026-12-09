// A weather station: the card in the side panel (who runs it, how well it is placed, its latest values), its graphs
// under the timeline (measured, then the forecast at its spot), and the list of stations near a point or a route.
import { useEffect, useMemo, useState } from 'react';
import { TbArrowNarrowUp, TbBuildingBroadcastTower, TbMapPin, TbX } from 'react-icons/tb';
import {
  EXPOSURE_TEXT, nearbyStations,
  type LatLon, type Station, type StationElement, type StationLatest, type StationSeries, type TimeRange, type WeatherGrid,
} from '@snowy/core';
import { getStationSeries } from './data/stations';
import { STALE_H, stationText } from './stations';
import { StationTimeline } from './ui/StationTimeline';
import { useWidth } from './ui/useWidth';
import { FIELD_SYMBOLS } from './ui/symbols';
import { useScales } from './scales';
import { InfoTip } from './ui/InfoTip';

const HOUR = 3600e3;
const ago = (ms: number) => { const h = ms / HOUR; return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`; };
const km = (m: number) => (m < 950 ? `${Math.round(m / 50) * 50} m` : `${(m / 1000).toFixed(m < 9500 ? 1 : 0)} km`);

const ROWS: { el: StationElement; label: string }[] = [
  { el: 'temperature', label: 'Air temperature' },
  { el: 'windSpeed', label: 'Wind, mean over the hour' },
  { el: 'windGust', label: 'Strongest gust in the hour' },
  { el: 'precipitation', label: 'Precipitation in the last hour (rain and snow as water)' },
  { el: 'snowDepth', label: 'Snow depth' },
  { el: 'snowWater', label: 'Water in the snowpack (snow pillow)' },
  { el: 'humidity', label: 'Relative humidity' },
];
const UNIT: Record<StationElement, string> = { temperature: '', windSpeed: 'm/s', windGust: 'm/s gust', windDirection: '', precipitation: 'mm/h', snowDepth: '', snowWater: 'mm water', humidity: '' };
const ICON: Partial<Record<StationElement, keyof typeof FIELD_SYMBOLS>> = {
  temperature: 'temperature', windSpeed: 'wind', windGust: 'gust', precipitation: 'precip', snowDepth: 'snowDepth', snowWater: 'snowDepth',
};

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

export function StationCard({ station, latest, elevation, onPoint, onClose }: {
  station: Station;
  latest?: StationLatest[string];
  /** The terrain under the station, from the elevation tiles (the station's own height may be rounded). */
  elevation?: number;
  /** Open the point card at the station: terrain, avalanche forecast, the model's values. */
  onPoint: () => void;
  onClose: () => void;
}) {
  const now = Date.now();
  const dir = latest?.windDirection?.v;
  return (
    <div className="card station-card">
      <header>
        <TbBuildingBroadcastTower size={16} />
        <b className="name">{station.name}</b>
        <button className="ib small" title="This spot: terrain, forecast, avalanche problems" onClick={onPoint}><TbMapPin /></button>
        <button className="ib small" title="Close" onClick={onClose}><TbX /></button>
      </header>
      <div className="muted">
        {Number.isFinite(station.elevation) ? `${Math.round(station.elevation)} m` : elevation != null ? `${Math.round(elevation)} m` : ''}
        {station.owners.length > 0 && ` · run by ${station.owners.join(', ')}`}
      </div>
      {station.exposure && <div className={`muted exposure ${station.exposure}`} title="How well the station is placed for wind (WMO exposure category, as MET rates it)">Siting: {EXPOSURE_TEXT[station.exposure]}</div>}

      <div className="vals">
        {ROWS.filter((r) => station.elements.includes(r.el)).map(({ el, label }) => {
          const l = latest?.[el], key = ICON[el], Icon = key ? FIELD_SYMBOLS[key].icon : TbBuildingBroadcastTower;
          const old = l && now - Date.parse(l.time) > STALE_H * HOUR;
          return (
            <div key={el} className={`val ${old ? 'old' : ''}`} title={`${label}${l ? `, measured ${ago(now - Date.parse(l.time))} ago` : ': nothing in the last 6 hours'}`}>
              <Icon size={16} />
              <b>{l ? stationText(el, l.v) : '–'}</b><span className="u">{UNIT[el]}</span>
              {el === 'windSpeed' && dir !== undefined && <TbArrowNarrowUp size={15} style={{ transform: `rotate(${dir + 180}deg)` }} />}
              {l && <span className="rel">{ago(now - Date.parse(l.time))}</span>}
            </div>
          );
        })}
      </div>
      <div className="muted credit">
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
    <div className="nearby-obs nearby-stations">
      <h4><TbBuildingBroadcastTower size={14} /> Stations nearby</h4>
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
    </div>
  );
}
