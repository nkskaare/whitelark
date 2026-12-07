// Eight aspect sectors, the ones given filled: avalanche problems' aspects, or one slope's.
import { ASPECTS, type Aspect } from '@snowy/core';

export function AspectRose({ aspects, size = 48 }: { aspects: readonly Aspect[]; size?: number }) {
  return (
    <svg viewBox="-22 -22 44 44" width={size} height={size}>
      {ASPECTS.map((a, i) => {
        const a0 = ((i * 45 - 22.5 - 90) * Math.PI) / 180, a1 = ((i * 45 + 22.5 - 90) * Math.PI) / 180;
        const r = 18;
        return (
          <path key={a} d={`M0 0 L${r * Math.cos(a0)} ${r * Math.sin(a0)} A${r} ${r} 0 0 1 ${r * Math.cos(a1)} ${r * Math.sin(a1)} Z`}
            fill={aspects.includes(a) ? 'var(--fg)' : 'var(--bg)'} stroke="var(--fg)" strokeWidth={0.8} />
        );
      })}
      <text y={-19.5} textAnchor="middle" fontSize={6} fill="var(--fg)" stroke="var(--bg)" strokeWidth={2} paintOrder="stroke">N</text>
    </svg>
  );
}
