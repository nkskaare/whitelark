// Recent days of weather and snowpack at a point: what happened, which is what the snowpack remembers.
// A table for now; becomes graphs in the point card (roadmap step 3).
import { ASPECTS, sampleField, type DailyGrid, type DailyVariable } from '@snowy/core';

/** Local calendar date, YYYY-MM-DD. */
export const localDay = (offset = 0) => new Date(Date.now() + offset * 86400e3).toLocaleDateString('sv');

const fmtDay = (d: string) => new Date(`${d}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' });
const compass = (deg: number) => ASPECTS[Math.round(deg / 45) % 8];

/** Last 7 days and the next 2. Each column reads whichever product has the variable. */
export function PointHistory(p: { daily: DailyGrid[]; point: { lat: number; lon: number }; day: string }) {
  const days = Array.from({ length: 10 }, (_, i) => localDay(i - 7));
  const at = (v: DailyVariable, day: string) => {
    const g = p.daily.find((d) => d.values[v]);
    const di = g?.days.indexOf(day) ?? -1;
    return g && di >= 0 ? sampleField(g, g.values[v]![di], p.point.lat, p.point.lon) : NaN;
  };
  const f = (x: number, d = 0) => (Number.isNaN(x) ? '–' : x.toFixed(d));
  const forecastFrom = p.daily[0]?.forecastFrom ?? localDay(1);

  return (
    <>
      <table>
        <thead><tr><th>Day</th><th>Snow</th><th>Rain</th><th>Wind</th><th>Temp</th><th>Depth</th><th>Wet</th></tr></thead>
        <tbody>
          {days.map((d) => {
            const dir = at('windDirectionDominant', d);
            return (
              <tr key={d} className={d === p.day ? 'sel' : d >= forecastFrom ? 'fc' : ''}>
                <td>{fmtDay(d)}</td>
                <td>{f(at('snowfallSum', d), 1)}</td>
                <td>{f(at('rainSum', d), 1)}</td>
                <td>{f(at('windSpeedMax', d))}{Number.isNaN(dir) ? '' : ` ${compass(dir)}`}</td>
                <td>{f(at('temperatureMin', d))}/{f(at('temperatureMax', d))}</td>
                <td>{f(at('snowDepth', d))}</td>
                <td>{f(at('snowWetness', d), 1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="muted">cm · mm · m/s from · °C min/max · cm · % water. Grey rows: forecast.</div>
    </>
  );
}
