// A weather station: the card in the side panel (its latest values, the forecast for the same spot, who runs it and how
// well it is placed), its graphs
// under the timeline (measured, then the forecast at its spot), and the list of stations near a point or a route.
import { CardHead, type CardBack } from './ui/CardHead';
import { NearbyList } from './ui/NearbyList';
import { useMemo } from 'react';
import { TbArrowNarrowUp, TbBuildingBroadcastTower, TbDropletHalf, TbDroplets } from 'react-icons/tb';
import type { IconType } from 'react-icons';
import {
  EXPOSURE_TEXT,
  nearbyStations,
  rgbaCss,
  scaleColor,
  type AreaBundle,
  type LatLon,
  type ScaleId,
  type Station,
  type StationElement,
  type StationLatest,
  type StationSeries,
  type TimeRange,
  type TimeScale,
  type WeatherGrid,
} from '@whitelark/core';
import { useQuery } from '@tanstack/react-query';
import { stationSeriesQuery } from './data/stations';
import { STALE_H, stationText } from './stations';
import { StationTimeline } from './ui/StationTimeline';
import { GraphDrawer } from './ui/GraphDrawer';
import { FIELD_SYMBOLS } from './ui/symbols';
import { useScales } from './scales';
import { InfoTip } from './ui/InfoTip';
import { ValueCell } from './ui/ValueCell';
import { TerrainRow } from './ui/TerrainRow';
import { SunDay } from './ui/SunDay';
import { WeatherHere } from './ui/WeatherHere';
import { useSky } from './sunHours';
import { useTerrain } from './PointCard';
import './StationCard.css';

const HOUR = 3600e3;
const WHEN = new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const ago = (ms: number) => {
  const h = ms / HOUR;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} d`;
};

/**
 * The values, laid out as on the point card: the layer's icon, a swatch in its colour scale, value and unit. Wind
 * carries the gust and the direction (as on the point card); the gust has a cell of its own only without a mean.
 */
const ROWS: { el: StationElement; label: string; icon: IconType; scale?: ScaleId; unit: string }[] = [
  {
    el: 'temperature',
    label: 'Air temperature',
    icon: FIELD_SYMBOLS.temperature.icon,
    scale: 'temperature',
    unit: '°C',
  },
  {
    el: 'windSpeed',
    label: 'Wind, mean over the hour (· the strongest gust)',
    icon: FIELD_SYMBOLS.wind.icon,
    scale: 'wind',
    unit: 'm/s',
  },
  {
    el: 'windGust',
    label: 'Strongest gust in the hour',
    icon: FIELD_SYMBOLS.gust.icon,
    scale: 'wind',
    unit: 'm/s gust',
  },
  {
    el: 'precipitation',
    label: 'Precipitation in the last hour (rain and snow as water)',
    icon: FIELD_SYMBOLS.precip.icon,
    scale: 'rainRate',
    unit: 'mm/h',
  },
  { el: 'snowDepth', label: 'Snow depth', icon: FIELD_SYMBOLS.snowDepth.icon, scale: 'snowDepth', unit: 'cm' },
  { el: 'snowWater', label: 'Water in the snowpack (snow pillow)', icon: TbDroplets, unit: 'mm water' },
  { el: 'humidity', label: 'Relative humidity', icon: TbDropletHalf, unit: '%' },
];
/** How the station is doing, by its newest value: live (an hour or two, as stations send hourly), late, or silent. */
const LIVE_H = 2;
function health(newestAgoMs: number | undefined) {
  if (newestAgoMs === undefined) return { cls: 'off', text: 'Silent: nothing in the last 6 hours' };
  const h = newestAgoMs / HOUR;
  return h <= LIVE_H
    ? { cls: 'live', text: `Live: last measurement within ${LIVE_H} hours` }
    : { cls: 'late', text: `Late: nothing new for over ${LIVE_H} hours` };
}
/** A value without its unit (the cell writes the unit). */
const bare = (el: StationElement, v: number) =>
  stationText(el, v)
    .replace(/\s*(cm|%)$/, '')
    .replace(/°$/, '');

/** The station's hours over the slider's span up to now (at most the 14 days kept). */
export function useStationSeries(station: Station | undefined, range: TimeRange | undefined) {
  const hours = range ? Math.min(14 * 24, Math.max(24, Math.ceil((range.now - range.start) / HOUR) + 1)) : 0;
  const nowH = range ? Math.floor(range.now / HOUR) : 0;
  const series = useQuery({
    ...stationSeriesQuery(station?.id ?? '', hours, nowH),
    enabled: !!station && hours > 0,
    // The same station's last hours stay while the next load (another station's don't).
    placeholderData: (last) => (last?.station.id === station?.id ? last : undefined),
  }).data;
  return station && series?.station.id === station.id ? series : undefined;
}

export function StationCard({
  station,
  latest,
  time,
  windowH,
  bundle,
  grid,
  demKey,
  back,
  onClose,
}: {
  station: Station;
  latest?: StationLatest[string];
  /** The slider's time, for the forecast and the sun through the day. */
  time: number;
  /** The hours that new snow is added up over. */
  windowH: number;
  /** The model's values at the station. */
  bundle: AreaBundle;
  grid: WeatherGrid;
  /** Changes when the elevation source does: terrain is read again. */
  demKey: string;
  back?: CardBack;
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
  const state = health(newest !== undefined ? now - newest : undefined);
  return (
    <div className="card station-card">
      <CardHead icon={TbBuildingBroadcastTower} title={<b>{station.name}</b>} back={back} onClose={onClose} />
      <TerrainRow
        terrain={terrain}
        elevation={Number.isFinite(station.elevation) ? station.elevation : undefined}
        elevationTitle={Number.isFinite(station.elevation) ? 'The station’s height, as MET gives it' : 'Elevation'}
      />
      <div className="vals-head">
        <i className={`beacon ${state.cls}`} title={state.text} />
        <b>Measured</b>
        <span className="about">
          {newest !== undefined ? `${ago(now - newest)} ago` : 'nothing in the last 6 hours'}
        </span>
      </div>
      <div className="vals">
        {ROWS.filter((r) => station.elements.includes(r.el) && !(r.el === 'windGust' && gustWithWind)).map(
          ({ el, label, icon, scale, unit }) => {
            const l = latest?.[el],
              t = l && Date.parse(l.time);
            const old = t !== undefined && now - t > STALE_H * HOUR;
            const gust = el === 'windSpeed' ? latest?.windGust : undefined;
            return (
              <ValueCell
                key={el}
                icon={icon}
                className={old ? 'old' : ''}
                label={`${label}${t !== undefined ? `, measured ${ago(now - t)} ago` : ': nothing in the last 6 hours'}`}
                color={scale ? (l ? rgbaCss(scaleColor(S[scale], l.v)) : undefined) : null}
                value={l ? bare(el, l.v) : undefined}
                unit={unit}
                gust={gust ? Number(stationText('windGust', gust.v)) : undefined}
                direction={el === 'windSpeed' && dir !== undefined ? (dir + 180) % 360 : undefined}
                note={
                  t !== undefined &&
                  newest !== undefined &&
                  newest - t > 30 * 60e3 && <span className="age">{ago(now - t)}</span>
                }
              />
            );
          },
        )}
      </div>
      <WeatherHere
        bundle={bundle}
        grid={grid}
        at={here}
        elevation={Number.isFinite(station.elevation) ? station.elevation : terrain?.elevation}
        time={time}
        windowH={windowH}
        about={`${time > now ? 'forecast' : 'from the model'}, ${WHEN.format(time)}`}
      />
      <SunDay sky={sky} time={time} scale={S.sun} cloud={grid} />
      <div className="muted credit">
        {station.exposure && (
          <>
            <span
              className={`exposure ${station.exposure}`}
              title="How well the station is placed for wind (WMO exposure category, as MET rates it)"
            >
              Siting: {EXPOSURE_TEXT[station.exposure]}
            </span>
            <br />
          </>
        )}
        Data: {[station.source, ...station.owners.filter((o) => !station.source.includes(o))].join(', ')}{' '}
        <InfoTip>
          Measured at the station, at its own height and place: a valley station can be calm while the ridge above
          blows. Under the timeline: what it measured, then the forecast for this spot. Values the network flags as
          doubtful are left out.
        </InfoTip>
      </div>
    </div>
  );
}

export function StationDrawer({
  station,
  series,
  grid,
  scale,
  onTime,
}: {
  station: Station;
  series?: StationSeries;
  grid: WeatherGrid;
  scale: TimeScale;
  onTime: (t: number) => void;
}) {
  const S = useScales();
  return (
    <GraphDrawer
      graph={(width) => <StationTimeline width={width} scale={scale} series={series} grid={grid} onTime={onTime} />}
      note={
        <>
          <b>{station.name}</b>
          {Number.isFinite(station.elevation) ? ` · ${Math.round(station.elevation)} m` : ''}
          <br />
          Until now: measured. After: {grid.model.name} at this spot (the model's ground height).
        </>
      }
      keys={[
        { mark: 'line', text: 'measured' },
        { mark: 'dashed', text: 'forecast' },
        { mark: 'dots', text: 'gusts' },
        { mark: 'measured', text: 'measured precipitation' },
        { mark: { color: S.snow.stops[3][1] }, text: 'snow' },
        { mark: { color: S.rain.stops[3][1] }, text: 'rain (forecast)' },
        { text: '↑ where the wind blows' },
      ]}
    />
  );
}

export function NearbyStations({
  stations,
  latest,
  target,
  elevation,
  onOpen,
}: {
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
    <NearbyList
      id="near-stations"
      className="nearby-stations"
      icon={TbBuildingBroadcastTower}
      title="Stations nearby"
      here={elevation}
      empty={`None within ${route ? '10 km of the route' : '15 km'}.`}
      rows={near.map(({ station: s, distanceM, alongM }) => {
        const l = latest?.[s.id];
        const now = [
          l?.temperature && stationText('temperature', l.temperature.v),
          l?.windSpeed &&
            `${stationText('windSpeed', l.windSpeed.v)}${l?.windGust ? `–${stationText('windGust', l.windGust.v)}` : ''} m/s`,
        ]
          .filter(Boolean)
          .join(' · ');
        return {
          key: s.id,
          mark: <TbBuildingBroadcastTower size={14} />,
          name: s.name,
          elevation: s.elevation,
          distanceM,
          alongM,
          note: now || 'no recent values',
          onOpen: () => onOpen(s),
        };
      })}
    />
  );
}
