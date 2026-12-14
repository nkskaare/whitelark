// Radar frames for the map: fetched when the radar layer is on, refreshed every 5 minutes while it stays on.
import { useEffect, useState } from 'react';
import { RainViewerAdapter } from '@whitelark/adapters';
import type { RadarFrame, RadarSource } from '@whitelark/core';

const source: RadarSource = new RainViewerAdapter();

export function useRadarFrames(active: boolean): { frames: RadarFrame[]; error?: string } {
  const [state, setState] = useState<{ frames: RadarFrame[]; error?: string }>({ frames: [] });
  useEffect(() => {
    if (!active) return;
    let live = true;
    const load = () => source.frames().then(
      (frames) => live && setState({ frames }),
      (e) => live && setState((s) => ({ frames: s.frames, error: String(e) })),
    );
    load();
    const id = setInterval(load, 5 * 60e3);
    return () => { live = false; clearInterval(id); };
  }, [active]);
  return state;
}

/** The frame nearest to t, if one is within 35 minutes (frames are 10 minutes apart; the slider moves by hours). */
export function frameAt(frames: RadarFrame[], t: number): RadarFrame | undefined {
  let best: RadarFrame | undefined;
  for (const f of frames) if (!best || Math.abs(f.time - t) < Math.abs(best.time - t)) best = f;
  return best && Math.abs(best.time - t) <= 35 * 60e3 ? best : undefined;
}
