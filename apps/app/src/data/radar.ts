// Radar frames for the map: fetched when the radar layer is on, refreshed every 5 minutes while it stays on.
import { useQuery } from '@tanstack/react-query';
import { RainViewerAdapter } from '@whitelark/adapters';
import type { RadarFrame, RadarSource } from '@whitelark/core';

const source: RadarSource = new RainViewerAdapter();

export function useRadarFrames(active: boolean): { frames: RadarFrame[]; error?: string } {
  const q = useQuery({
    queryKey: ['radar'],
    queryFn: () => source.frames(),
    enabled: active,
    refetchInterval: 5 * 60e3,
  });
  // On a failure the last frames stay, with the error.
  return { frames: q.data ?? [], error: q.error ? String(q.error) : undefined };
}

/** The frame nearest to t, if one is within 35 minutes (frames are 10 minutes apart; the slider moves by hours). */
export function frameAt(frames: RadarFrame[], t: number): RadarFrame | undefined {
  let best: RadarFrame | undefined;
  for (const f of frames) if (!best || Math.abs(f.time - t) < Math.abs(best.time - t)) best = f;
  return best && Math.abs(best.time - t) <= 35 * 60e3 ? best : undefined;
}
