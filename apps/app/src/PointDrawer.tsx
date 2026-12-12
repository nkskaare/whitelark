// Under the timeline: the point's conditions on the slider's own time axis, and the key beside it.
import { useMemo } from 'react';
import type { AreaBundle, TimeRange, WeatherGrid } from '@snowy/core';
import { PointTimeline } from './ui/PointTimeline';
import { useWidth } from './ui/useWidth';
import { useScales } from './scales';

export function PointDrawer({ bundle, grid, range, point, elevation, time, onTime }: {
  bundle: AreaBundle;
  grid: WeatherGrid;
  range: TimeRange;
  point: { lat: number; lon: number };
  elevation?: number;
  time: number;
  onTime: (t: number) => void;
}) {
  const S = useScales();
  const [ref, width] = useWidth<HTMLDivElement>();
  // Kept between renders, so the graphs (memoized on their inputs) draw again only when these change.
  const others = useMemo(() => bundle.weather.filter((g) => g !== grid), [bundle.weather, grid]);
  const daily = useMemo(() => bundle.daily ?? [], [bundle.daily]);
  return (
    <>
      <div ref={ref} className="drawer-chart">
        {width > 0 && (
          <PointTimeline width={width} range={range} grid={grid} others={others}
            daily={daily} point={point} elevation={elevation} time={time} onTime={onTime} />
        )}
      </div>
      <div className="drawer-side">
        <div className="muted">
          {point.lat.toFixed(4)}, {point.lon.toFixed(4)}{elevation != null ? ` · ${Math.round(elevation)} m` : ''}<br />
          Past: daily values. Future: {grid.model.name}, at the model's ground height.
        </div>
        <div className="key">
          <span><i className="sw" style={{ background: S.snow.stops[3][1] }} />snow</span>
          <span><i className="sw" style={{ background: S.rain.stops[3][1] }} />rain</span>
          <span><i className="ln dots" />gusts</span>
          <span><i className="ln ghost" />other models</span>
          <span><i className="sw frozen" />below 0 °C</span>
          <span>↑ where the wind blows</span>
          <span>precipitation per hour; numbers: cm per day</span>
        </div>
      </div>
    </>
  );
}
