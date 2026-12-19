// Eight aspect sectors, the ones given filled: avalanche problems' aspects, or one slope's. With `onToggle`, each sector
// is a button (the terrain filter's rules).
import { ASPECTS, type Aspect } from '@whitelark/core';

export function AspectRose({
  aspects,
  size = 48,
  onToggle,
  fill = 'var(--fg)',
}: {
  aspects: readonly Aspect[];
  size?: number;
  onToggle?: (a: Aspect) => void;
  fill?: string;
}) {
  return (
    <svg
      viewBox="-22 -22 44 44"
      width={size}
      height={size}
      role={onToggle ? 'group' : undefined}
      aria-label={onToggle ? 'Aspects: tap to choose' : undefined}
    >
      {ASPECTS.map((a, i) => {
        const a0 = ((i * 45 - 22.5 - 90) * Math.PI) / 180,
          a1 = ((i * 45 + 22.5 - 90) * Math.PI) / 180;
        const r = 18,
          on = aspects.includes(a);
        return (
          <path
            key={a}
            d={`M0 0 L${r * Math.cos(a0)} ${r * Math.sin(a0)} A${r} ${r} 0 0 1 ${r * Math.cos(a1)} ${r * Math.sin(a1)} Z`}
            fill={on ? fill : 'var(--bg)'}
            stroke="var(--fg)"
            strokeWidth={0.8}
            {...(onToggle && {
              role: 'button',
              'aria-pressed': on,
              'aria-label': a,
              tabIndex: 0,
              style: { cursor: 'pointer' },
              onClick: () => onToggle(a),
              onKeyDown: (e: React.KeyboardEvent) =>
                (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onToggle(a)),
            })}
          >
            {onToggle && <title>{a}</title>}
          </path>
        );
      })}
      <text
        y={-19.5}
        textAnchor="middle"
        fontSize={6}
        fill="var(--fg)"
        stroke="var(--bg)"
        strokeWidth={2}
        paintOrder="stroke"
        pointerEvents="none"
      >
        N
      </text>
    </svg>
  );
}
