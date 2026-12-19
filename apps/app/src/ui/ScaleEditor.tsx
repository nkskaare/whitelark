// Edit a colour scale: which colour means which amount. Values stay absolute, so the map, legend and graphs keep
// meaning the same thing everywhere; the edit applies to all of them at once.
import { Button, Chip } from './Button';
import { useState } from 'react';
import { TbPlus, TbRestore, TbTrash } from 'react-icons/tb';
import type { Scale, ScaleId } from '@whitelark/core';
import { isEdited, resetScale, setScale, useScales } from '../scales';
import { ScaleKey } from './Legend';
import './ScaleEditor.css';

const NAMES: Record<ScaleId, string> = {
  wind: 'Wind and gusts',
  temperature: 'Temperature',
  snow: 'New snow',
  rain: 'Rain',
  snowRate: 'Snow per hour',
  rainRate: 'Rain per hour',
  snowDepth: 'Snow depth',
  wetness: 'Wet snow',
  cloud: 'Cloud cover',
  freezingLevel: 'Freezing level',
  cloudBase: 'Cloud base',
  sun: 'Sun on the terrain',
  uv: 'UV index',
  slope: 'Slope angle',
  aspect: 'Aspect',
  danger: 'Avalanche danger',
};

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0');

/** `fixed`: edit that one scale (no picker), e.g. under its layer in the full legend. */
export function ScaleEditor({ fixed }: { fixed?: ScaleId } = {}) {
  const scales = useScales();
  const [picked, setId] = useState<ScaleId>('wind');
  const id = fixed ?? picked;
  const s = scales[id];
  const put = (stops: Scale['stops'], mode = s.mode) => setScale({ ...s, stops, mode });
  const setStop = (i: number, v: number, c: string) => put(s.stops.map((x, k) => (k === i ? [v, c] : x)));

  return (
    <div className="scale-editor">
      {!fixed && (
        <div className="row">
          <select value={id} onChange={(e) => setId(e.target.value as ScaleId)} aria-label="Scale">
            {(Object.keys(NAMES) as ScaleId[]).map((k) => (
              <option key={k} value={k}>
                {NAMES[k]}
                {isEdited(k) ? ' · edited' : ''}
              </option>
            ))}
          </select>
          <Button
            small
            icon={TbRestore}
            label="Back to the default colours"
            disabled={!isEdited(id)}
            onClick={() => resetScale(id)}
          />
        </div>
      )}
      {!fixed && <ScaleKey scale={s} />}
      <div className="chips">
        {(['continuous', 'classes'] as const).map((m) => (
          <Chip
            key={m}
            on={s.mode === m}
            onClick={() => put(s.stops, m)}
            title={m === 'continuous' ? 'Blend between the stops' : 'Each colour from its value up to the next'}
          >
            {m}
          </Chip>
        ))}
      </div>
      <div className="stops">
        {s.stops.map(([v, c], i) => {
          const rgb = c.slice(0, 7),
            a = c.length >= 9 ? parseInt(c.slice(7, 9), 16) : 255;
          return (
            // Keyed by value: rows re-sort after an edit.
            <div key={`${i}:${v}`} className="stop">
              <input
                type="number"
                defaultValue={v}
                step="any"
                aria-label="Value"
                onBlur={(e) =>
                  +e.target.value !== v && Number.isFinite(+e.target.value) && setStop(i, +e.target.value, c)
                }
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <span className="u">{s.unit}</span>
              <input
                type="color"
                value={rgb}
                aria-label="Colour"
                onChange={(e) => setStop(i, v, `${e.target.value}${hex2(a)}`)}
              />
              <input
                type="range"
                min={0}
                max={255}
                value={a}
                aria-label="Opacity"
                title={`Opacity ${Math.round((a / 255) * 100)} %`}
                onChange={(e) => setStop(i, v, `${rgb}${hex2(+e.target.value)}`)}
              />
              <Button
                small
                icon={TbTrash}
                label="Remove"
                disabled={s.stops.length <= 2}
                onClick={() => put(s.stops.filter((_, k) => k !== i))}
              />
            </div>
          );
        })}
      </div>
      <button
        className="btn"
        onClick={() => {
          const [lv, lc] = s.stops[s.stops.length - 1],
            prev = s.stops[s.stops.length - 2]?.[0] ?? lv - 1;
          put([...s.stops, [lv + (lv - prev || 1), lc]]);
        }}
      >
        <TbPlus /> Add a stop
      </button>
    </div>
  );
}
