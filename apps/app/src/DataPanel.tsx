// Advanced offline settings for conditions data: which parts to download and keep, with their sizes.
import { TbAdjustmentsHorizontal, TbCheck, TbDatabase } from 'react-icons/tb';
import type { BundleIndex } from '@whitelark/core';
import { canSkip } from './data/bundleStore';
import { Section } from './ui/Section';
import './DataPanel.css';

const kb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1e6).toFixed(1)} MB`);

export function DataPanel({
  index,
  skip,
  kept,
  onChange,
}: {
  index: BundleIndex;
  skip: ReadonlySet<string>;
  kept: string[];
  onChange: (skip: Set<string>) => void;
}) {
  const on = (id: string) => !skip.has(id);
  const total = index.parts.filter((p) => p.kind === 'core' || on(p.id)).reduce((s, p) => s + p.bytes, 0);
  const all = index.parts.reduce((s, p) => s + p.bytes, 0);
  const toggle = (id: string) => {
    const next = new Set(skip);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onChange(next);
  };

  return (
    <Section
      id="data"
      defaultClosed
      title={
        <>
          <TbAdjustmentsHorizontal size={14} /> Conditions data kept offline
        </>
      }
      extra={kb(total)}
    >
      <p className="hint">
        Downloaded with every update and kept for use without signal. Sizes are per update (compressed).
      </p>
      {index.parts.map((p) => (
        <label key={p.id} className="part">
          <input
            type="checkbox"
            checked={p.kind === 'core' || on(p.id)}
            disabled={!canSkip(index, skip, p.id)}
            onChange={() => toggle(p.id)}
          />
          <span className="what">
            <span>{p.label}</span>
            <span className="muted">{p.detail}</span>
          </span>
          <span className="size">
            {kept.includes(p.id) && <TbCheck size={12} title="kept offline" />}
            {kb(p.bytes)}
          </span>
          <span className="sizebar" style={{ width: `${(100 * p.bytes) / all}%` }} />
        </label>
      ))}
      <div className="row muted">
        <TbDatabase size={13} /> {kb(total)} of {kb(all)} selected · last model must stay
      </div>
    </Section>
  );
}
