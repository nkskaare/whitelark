// The time cursor on a chart on the slider's time axis. It reads the slider's time itself (useTime), so it moves with
// the time track on every frame, while the chart around it follows the app's slower time (time.ts) or not at all.
import { useTime } from '../time';

export function TimeCursor({
  x,
  start,
  end,
  y1 = 0,
  y2,
}: {
  x: (t: number) => number;
  start: number;
  end: number;
  y1?: number;
  y2: number;
}) {
  const t = useTime();
  if (t < start || t > end) return null;
  const at = x(t);
  return <line x1={at} x2={at} y1={y1} y2={y2} className="cursor" />;
}
