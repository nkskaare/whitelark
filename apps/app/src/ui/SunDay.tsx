// The sun through one day at a place, as a strip like the legend's bars: midnight to midnight with noon in the
// middle, in the sun layer's colours (night, facing away, ridge shadow, in sun; dimmed by the forecast cloud as the
// layer does). A mark at the slider's time, sunrise and sunset under it, the cloud cover beside it.
import { useMemo } from 'react';
import { TbCloud, TbSun } from 'react-icons/tb';
import { rgbaCss, sampleField, sunPosition, type Scale, type WeatherGrid } from '@whitelark/core';
import { dayStart, fmtHours, sunHours, sunSeries, type PointSky } from '../sunHours';
import './SunDay.css';

const HOUR = 3600e3,
  DAY = 24 * HOUR;
const hhmm = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
/** A length of time as h:mm. */
const hm = (ms: number) => {
  const m = Math.round(ms / 60e3);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

/** When the sun's centre crosses the flat horizon this day (to the minute): rise and set, or none. */
function riseSet(lat: number, lon: number, day: number) {
  const up = (t: number) => sunPosition(t, lat, lon).altitude > 0;
  const cross = (a: number, b: number) => {
    // a and b on either side: halve to a minute
    while (b - a > 60e3) {
      const m = (a + b) / 2;
      if (up(m) === up(a)) a = m;
      else b = m;
    }
    return b;
  };
  let rise: number | undefined, set: number | undefined;
  const step = 10 * 60e3;
  for (let t = day; t < day + DAY; t += step) {
    const a = up(t),
      b = up(t + step);
    if (!a && b && rise === undefined) rise = cross(t, t + step);
    if (a && !b) set = cross(t, t + step);
  }
  return { rise, set, allDay: up(day + DAY / 2) && rise === undefined && set === undefined };
}

export function SunDay({
  sky,
  time,
  scale,
  cloud,
}: {
  sky?: PointSky;
  time: number;
  scale: Scale;
  cloud?: WeatherGrid;
}) {
  const day = dayStart(time);
  const s = useMemo(() => {
    if (!sky) return undefined;
    const times = cloud?.times.map((x) => Date.parse(x)) ?? [],
      cover = cloud?.values.cloudCover;
    const cloudAt = (t: number) => {
      let best = -1,
        dist = Infinity;
      for (let i = 0; i < times.length; i++) {
        const d = Math.abs(times[i] - t);
        if (d < dist) {
          dist = d;
          best = i;
        }
      }
      return best >= 0 && dist <= 1.5 * HOUR && cover && cloud
        ? sampleField(cloud, cover[best], sky.lat, sky.lon)
        : NaN;
    };
    const series = sunSeries(sky, day, day + DAY - 1, scale, cloudAt);
    const n = series.colours.length;
    const stops = series.colours
      .map((c, i) => `${rgbaCss(c)} ${((i / n) * 100).toFixed(2)}% ${(((i + 1) / n) * 100).toFixed(2)}%`)
      .join(', ');
    return {
      bg: `linear-gradient(to right, ${stops}), #fff`,
      ...riseSet(sky.lat, sky.lon, day),
      hours: sunHours(sky, day, day + DAY),
      cloudAt,
    };
  }, [sky, day, scale, cloud]);

  // Daylight: sunrise to sunset (flat horizon); all day or none in the midnight sun and the polar night.
  const light = !s
    ? undefined
    : s.rise !== undefined || s.set !== undefined
      ? (s.set ?? day + DAY) - (s.rise ?? day)
      : s.allDay
        ? DAY
        : 0;
  const pct = (t: number) => `${Math.min(100, Math.max(0, ((t - day) / DAY) * 100))}%`;
  const cover = s ? s.cloudAt(time) : NaN;
  const title = s
    ? `Sun on this slope through the day (terrain and its facing; dimmed under the forecast cloud): ${fmtHours(s.hours)} h of direct sun. ${
        s.rise !== undefined || s.set !== undefined
          ? `Sunrise ${s.rise !== undefined ? hhmm(s.rise) : '–'}, sunset ${s.set !== undefined ? hhmm(s.set) : '–'} (flat horizon).`
          : s.allDay
            ? 'The sun stays up all day.'
            : 'The sun stays below the horizon all day.'
      }`
    : 'Sun through the day';
  return (
    <div className="sun-day" title={title}>
      <TbSun size={16} />
      <div className="track">
        <div className="bar" style={{ background: s?.bg }}>
          <i className="now" style={{ left: pct(time) }} />
        </div>
        <div className="marks">
          {!s ? (
            <span className="mid muted">…</span>
          ) : s.rise === undefined && s.set === undefined ? (
            <span className="mid muted">{s.allDay ? 'sun all day' : 'no sunrise'}</span>
          ) : (
            <>
              {s.rise !== undefined && (
                <span className="rise" style={{ left: pct(s.rise) }}>
                  <i>↑</i>
                  <em>{hhmm(s.rise)}</em>
                </span>
              )}
              {s.set !== undefined && (
                <span className="set" style={{ left: pct(s.set) }}>
                  <i>↓</i>
                  <em>{hhmm(s.set)}</em>
                </span>
              )}
            </>
          )}
        </div>
      </div>
      {/* Fixed slots: the bar keeps its length whatever the numbers (0 % or 100 %, 5:09 or 18:40). */}
      <span className="light" title="Daylight: sunrise to sunset (flat horizon)">
        {light !== undefined && (
          <>
            <b>{hm(light)}</b> h
          </>
        )}
      </span>
      <span className="cover" title="Cloud cover at the time shown">
        {Number.isFinite(cover) && (
          <>
            <TbCloud size={15} />
            {Math.round(cover)} %
          </>
        )}
      </span>
    </div>
  );
}
