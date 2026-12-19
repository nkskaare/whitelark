// The local wind model's panel: where the box is and how big, the wind it is fed (the forecast's wind by height at its
// centre and the hour shown, or set by hand), the air (neutral or stable), and what came out. The box turns with the
// wind. Solved by the wind service.
import { Button, Chip } from './Button';
import { TbCurrentLocation, TbMapPin, TbTrash, TbWindmill } from 'react-icons/tb';
import type { WindLevel, WindModelResult } from '../windModel';
import { InfoTip } from './InfoTip';
import './WindModelPanel.css';

export type WindSetup = {
  lat: number;
  lon: number;
  sizeKm: number;
  stable: boolean;
  /** Wind set by hand (10 m above ground) instead of the forecast's. */
  manual?: { fromDeg: number; speed10: number };
  show: { speed: boolean; lines: boolean };
};

export const DEFAULT_WIND_SETUP = { sizeKm: 6, stable: false, show: { speed: true, lines: true } };

const compass = (d: number) =>
  ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((((d % 360) + 360) % 360) / 45) % 8];

export function WindModelPanel({
  setup,
  onSetup,
  result,
  status,
  onCentre,
  pick,
}: {
  setup?: WindSetup;
  onSetup: (s: WindSetup | undefined) => void;
  result?: WindModelResult;
  status: { running: boolean; error?: string };
  onCentre: () => void;
  pick?: { lat: number; lon: number };
}) {
  const set = (p: Partial<WindSetup>) => setup && onSetup({ ...setup, ...p });
  const levels = result && 'levels' in result.inflow ? result.inflow.levels : undefined;
  const low = levels?.[0];
  return (
    <div className="card wind-model">
      <header>
        <TbWindmill size={16} />
        <b>Local wind model</b>
      </header>
      <p className="hint">
        A first look, not a forecast{' '}
        <InfoTip>
          Wind over the terrain in a box turned to face the wind: air comes in on the upwind edge (solid line) with the
          forecast's wind at each height, finds its way over and around the terrain without piling up anywhere, and
          leaves through the sides and the back. Shows where it speeds up, slows and converges. No turbulence, no lee
          eddies: a first look, not a forecast.
        </InfoTip>
      </p>
      <div className="tools">
        <Chip onClick={onCentre} title="Put the box at the map centre">
          <TbCurrentLocation size={13} /> Map centre
        </Chip>
        {pick && (
          <Chip
            onClick={() => onSetup({ ...DEFAULT_WIND_SETUP, ...setup, lat: pick.lat, lon: pick.lon })}
            title="Put the box at the picked point"
          >
            <TbMapPin size={13} /> Picked point
          </Chip>
        )}
        {setup && <Button small icon={TbTrash} label="Remove the box" onClick={() => onSetup(undefined)} />}
      </div>
      {!setup ? (
        <p className="hint">Or tap the map while this panel is open.</p>
      ) : (
        <>
          <p className="hint">Tap the map to move the box.</p>
          <label className="row">
            <span>Size</span>
            <input
              type="range"
              aria-label="Box size (km)"
              min={2}
              max={12}
              step={1}
              value={setup.sizeKm}
              onChange={(e) => set({ sizeKm: +e.target.value })}
            />
            <b>{setup.sizeKm} km</b>
          </label>

          <h4>Wind in</h4>
          {result && !setup.manual && levels && <Profile levels={levels} r={result} />}
          {result && (
            <p className="hint">
              The box faces wind from {compass(result.box.fromDeg)} ({Math.round(result.box.fromDeg)}°)
              {setup.manual ? '' : ', the mean of the lowest 1.5 km over the terrain'}.
            </p>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={!!setup.manual}
              onChange={(e) =>
                set({
                  manual: e.target.checked
                    ? {
                        fromDeg: Math.round((low?.fromDeg ?? 270) / 5) * 5,
                        speed10: Math.max(1, Math.round(low?.speed ?? 10)),
                      }
                    : undefined,
                })
              }
            />
            <span>
              Set the wind by hand, one direction at every height
              {setup.manual ? '' : ' (otherwise the forecast at the box centre, by height, following the time slider)'}
            </span>
          </label>
          {setup.manual && (
            <>
              <label className="row">
                <span>From</span>
                <input
                  type="range"
                  aria-label="Wind from (degrees)"
                  min={0}
                  max={355}
                  step={5}
                  value={setup.manual.fromDeg}
                  onChange={(e) => set({ manual: { ...setup.manual!, fromDeg: +e.target.value } })}
                />
                <b>{setup.manual.fromDeg}°</b>
              </label>
              <label className="row">
                <span>Speed</span>
                <input
                  type="range"
                  aria-label="Wind speed 10 m above ground (m/s)"
                  min={1}
                  max={35}
                  step={1}
                  value={setup.manual.speed10}
                  onChange={(e) => set({ manual: { ...setup.manual!, speed10: +e.target.value } })}
                />
                <b>{setup.manual.speed10} m/s</b>
              </label>
            </>
          )}

          <h4>Air</h4>
          <div className="choice-list">
            <button
              className={`choice ${!setup.stable ? 'on' : ''}`}
              aria-pressed={!setup.stable}
              onClick={() => set({ stable: false })}
            >
              <span>
                <b>Neutral</b>Mixed air: the wind goes over ridges as readily as around them.
              </span>
            </button>
            <button
              className={`choice ${setup.stable ? 'on' : ''}`}
              aria-pressed={setup.stable}
              onClick={() => set({ stable: true })}
            >
              <span>
                <b>Stable</b>Cold air near the ground (clear nights, inversions): it would rather flow around and along
                the valleys.
              </span>
            </button>
          </div>

          <h4>Show</h4>
          <label className="check">
            <input
              type="checkbox"
              checked={setup.show.speed}
              onChange={(e) => set({ show: { ...setup.show, speed: e.target.checked } })}
            />
            <span>Speed near the ground (wind colours)</span>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={setup.show.lines}
              onChange={(e) => set({ show: { ...setup.show, lines: e.target.checked } })}
            />
            <span>Streamlines</span>
          </label>

          <div className="wind-out">
            {status.running ? (
              <span className="muted">Solving…</span>
            ) : status.error ? (
              <span className="muted">Could not solve: {status.error}</span>
            ) : (
              result && (
                <>
                  <div>
                    <b>{result.max.speed.toFixed(1)} m/s</b> fastest near the ground · up to{' '}
                    <b>×{result.max.ratio.toFixed(1)}</b> the free wind
                  </div>
                  <div className="muted">
                    {result.grid.n}×{result.grid.n}×{result.grid.nz} cells of {Math.round(result.grid.h)} m · solved in{' '}
                    {(result.ms.solve / 1000).toFixed(1)} s (+{(result.ms.input / 1000).toFixed(1)} s for terrain and
                    forecast) · balance {(100 * (1 - Math.min(1, result.surface.residual))).toFixed(1)} % · values{' '}
                    {Math.round(result.surface.agl)} m above ground
                  </div>
                </>
              )
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * The inflow by height: speed against altitude, an arrow per forecast level for where it blows (north up), the box's
 * terrain as a band and its lid as a line. Levels above the lid are drawn faint: the model doesn't reach them.
 */
function Profile({ levels, r }: { levels: WindLevel[]; r: WindModelResult }) {
  const W = 260,
    H = 150,
    L = 34,
    B = 16,
    T = 6,
    Rt = 30;
  const top = Math.max(r.grid.lid + 400, ...levels.filter((l) => l.z < r.grid.lid + 2000).map((l) => l.z));
  const bottom = r.grid.floor;
  const vmax = Math.max(5, ...levels.map((l) => l.speed)) * 1.1;
  const y = (z: number) => T + (1 - (z - bottom) / (top - bottom)) * (H - T - B);
  const x = (v: number) => L + (v / vmax) * (W - L - Rt);
  const shown = levels.filter((l) => l.z <= top);
  // One arrow where levels crowd together (the lowest heights are tens of metres apart).
  const arrows = shown.filter((_, i, a) => i === 0 || arrowsKept(a, i, y));
  const ticks = [1000, 2000, 3000, 4000, 5000].filter((z) => z > bottom && z < top);
  return (
    <svg className="wind-profile" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Inflow wind by height">
      <rect
        x={L}
        y={y(r.grid.terrain.max)}
        width={W - L - Rt}
        height={y(r.grid.terrain.min) - y(r.grid.terrain.max)}
        className="terrain"
      />
      <line x1={L} x2={W - Rt} y1={y(r.grid.lid)} y2={y(r.grid.lid)} className="lid" />
      <text x={W - Rt - 2} y={y(r.grid.lid) - 3} className="lbl" textAnchor="end">
        lid
      </text>
      {ticks.map((z) => (
        <g key={z}>
          <line x1={L - 3} x2={L} y1={y(z)} y2={y(z)} className="axis" />
          <text x={L - 5} y={y(z) + 3} className="lbl" textAnchor="end">
            {z / 1000} km
          </text>
        </g>
      ))}
      <line x1={L} x2={L} y1={T} y2={H - B} className="axis" />
      <line x1={L} x2={W - Rt} y1={H - B} y2={H - B} className="axis" />
      <text x={W - Rt} y={H - 3} className="lbl" textAnchor="end">
        {Math.round(vmax)} m/s
      </text>
      <text x={L} y={H - 3} className="lbl">
        0
      </text>
      <polyline points={shown.map((l) => `${x(l.speed)},${y(l.z)}`).join(' ')} className="speed" />
      {shown.map((l) => (
        <g key={l.label} className={l.z > r.grid.lid ? 'above' : ''}>
          <circle cx={x(l.speed)} cy={y(l.z)} r={2.5} className="dot">
            <title>{`${l.label}: ${l.speed.toFixed(1)} m/s from ${Math.round(l.fromDeg)}° at ${Math.round(l.z)} m`}</title>
          </circle>
          {arrows.includes(l) && (
            <g transform={`translate(${W - Rt / 2},${y(l.z)}) rotate(${l.fromDeg + 180})`}>
              <path d="M0,-7 L0,7 M-4,-2 L0,-7 L4,-2" className="arrow" />
            </g>
          )}
        </g>
      ))}
    </svg>
  );
}

/** Whether level i is at least 12 px above the last level that got an arrow. */
function arrowsKept(a: WindLevel[], i: number, y: (z: number) => number) {
  let last = 0;
  for (let k = 1; k < i; k++) if (y(a[last].z) - y(a[k].z) >= 12) last = k;
  return y(a[last].z) - y(a[i].z) >= 12;
}
