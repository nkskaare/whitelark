// Under the timeline: the point's conditions on the slider's own time axis, and the key beside it (ui/GraphDrawer).
import { useMemo } from 'react';
import type { AreaBundle, TimeScale, WeatherGrid } from '@whitelark/core';
import { PointTimeline } from './ui/PointTimeline';
import { GraphDrawer } from './ui/GraphDrawer';
import { useScales } from './scales';

export function PointDrawer({
  bundle,
  grid,
  scale,
  point,
  elevation,
  onTime,
}: {
  bundle: AreaBundle;
  grid: WeatherGrid;
  scale: TimeScale;
  point: { lat: number; lon: number };
  elevation?: number;
  onTime: (t: number) => void;
}) {
  const S = useScales();
  // Kept between renders, so the graphs (memoized on their inputs) draw again only when these change.
  const others = useMemo(() => bundle.weather.filter((g) => g !== grid), [bundle.weather, grid]);
  const daily = useMemo(() => bundle.daily ?? [], [bundle.daily]);
  return (
    <GraphDrawer
      graph={(width) => (
        <PointTimeline
          width={width}
          scale={scale}
          grid={grid}
          others={others}
          daily={daily}
          point={point}
          elevation={elevation}
          onTime={onTime}
        />
      )}
      note={
        <>
          {point.lat.toFixed(4)}, {point.lon.toFixed(4)}
          {elevation != null ? ` · ${Math.round(elevation)} m` : ''}
          <br />
          Past: daily values. Future: {grid.model.name}, at the model's ground height.
        </>
      }
      keys={[
        { mark: { color: S.snow.stops[3][1] }, text: 'snow' },
        { mark: { color: S.rain.stops[3][1] }, text: 'rain' },
        { mark: 'dots', text: 'gusts' },
        { mark: 'ghost', text: 'other models' },
        { mark: 'frozen', text: 'below 0 °C' },
        { text: '↑ where the wind blows' },
        { text: 'precipitation per hour; numbers: cm per day' },
      ]}
    />
  );
}
