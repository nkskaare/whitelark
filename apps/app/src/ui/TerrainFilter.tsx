// The terrain filter's editor (docs/PLAN-terrain-filter.md): rules of steepness, aspect and height, any of which may
// match, each with its own name, colour and on/off. "From the forecast" copies the forecast's problems at the map centre into
// rules (the danger layer is that filter, ready-made); after that the two are independent.
import { Button, Chip } from './Button';
import {
  ASPECTS,
  MAX_TERRAIN_RULES,
  RULE_COLORS,
  ruleColor,
  ruleName,
  rulesFromProblems,
  type Aspect,
  type AvalancheProblem,
  type TerrainRule,
} from '@whitelark/core';
import { TbEye, TbEyeOff, TbPlus, TbX } from 'react-icons/tb';
import { AspectRose } from './AspectRose';
import { InfoTip } from './InfoTip';
import './TerrainFilter.css';

const NEW_RULE: TerrainRule = { slope: [30, 60], aspects: [] };

const num = (v: string) => (v.trim() === '' || Number.isNaN(Number(v)) ? undefined : Number(v));

/** The height slider's span: an end at either limit means "any" (open). */
const H_MIN = 0,
  H_MAX = 4500;

/**
 * A range with both ways in: a number field at each end for precise values, a two-handled slider between them for
 * quick ones. `lo`/`hi` undefined: that end is open ("any"), shown as the slider at its limit and an empty field.
 */
function RangeField({
  label,
  unit,
  min,
  max,
  step,
  lo,
  hi,
  open,
  onChange,
}: {
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  lo: number | undefined;
  hi: number | undefined;
  /** Ends may be left open (empty field, slider at its limit). */
  open?: boolean;
  onChange: (lo: number | undefined, hi: number | undefined) => void;
}) {
  const l = lo ?? min,
    h = hi ?? max,
    pct = (v: number) => `${(100 * (Math.min(max, Math.max(min, v)) - min)) / (max - min)}%`;
  const fromSlider = (v: number, end: 'lo' | 'hi') => {
    if (end === 'lo') {
      const x = Math.min(v, h);
      onChange(open && x <= min ? undefined : x, hi);
    } else {
      const x = Math.max(v, l);
      onChange(lo, open && x >= max ? undefined : x);
    }
  };
  return (
    <div className="rfield">
      <span className="rf-label">{label}</span>
      <input
        type="number"
        step={step}
        value={lo ?? ''}
        placeholder={open ? 'any' : undefined}
        aria-label={`${label} from (${unit})`}
        onChange={(e) => onChange(num(e.target.value) ?? (open ? undefined : min), hi)}
      />
      <div className="rf-slider" style={{ ['--a' as string]: pct(l), ['--b' as string]: pct(h) }}>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={Math.min(max, Math.max(min, l))}
          aria-label={`${label} from, slider`}
          onChange={(e) => fromSlider(Number(e.target.value), 'lo')}
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={Math.min(max, Math.max(min, h))}
          aria-label={`${label} to, slider`}
          onChange={(e) => fromSlider(Number(e.target.value), 'hi')}
        />
      </div>
      <input
        type="number"
        step={step}
        value={hi ?? ''}
        placeholder={open ? 'any' : undefined}
        aria-label={`${label} to (${unit})`}
        onChange={(e) => onChange(lo, num(e.target.value) ?? (open ? undefined : max))}
      />
      <span className="rf-unit">{unit}</span>
    </div>
  );
}

/** A rule in words: "30–60°, N NE, above 1 800 m". */
export function ruleText(r: TerrainRule) {
  const asp =
    r.aspects.length === 0 || r.aspects.length === 8
      ? 'any aspect'
      : ASPECTS.filter((a) => r.aspects.includes(a)).join(' ');
  const h =
    r.minM !== undefined && r.maxM !== undefined
      ? `${r.minM}–${r.maxM} m`
      : r.minM !== undefined
        ? `above ${r.minM} m`
        : r.maxM !== undefined
          ? `below ${r.maxM} m`
          : 'any height';
  return `${r.slope[0]}–${r.slope[1]}°, ${asp}, ${h}`;
}

export function TerrainFilterEditor({
  rules,
  onChange,
  forecast,
  mix,
  onMix,
}: {
  rules: TerrainRule[];
  onChange: (rules: TerrainRule[]) => void;
  /** Where rules overlap: mix their colours (true) or show the higher rule's. */
  mix: boolean;
  onMix: (mix: boolean) => void;
  /** The forecast at the map centre, when avalanche insight is on and there is one. */
  forecast?: { region: string; problems: AvalancheProblem[] };
}) {
  const set = (i: number, r: Partial<TerrainRule>) => onChange(rules.map((x, k) => (k === i ? { ...x, ...r } : x)));
  const toggle = (i: number, a: Aspect) => {
    const has = rules[i].aspects.includes(a);
    set(i, { aspects: ASPECTS.filter((x) => (x === a ? !has : rules[i].aspects.includes(x))) });
  };
  return (
    <div className="tfilter">
      <p className="hint">
        Slopes that match a rule, in its colour.{' '}
        <InfoTip label="About the terrain filter">
          The terrain model is coarser than real slopes: a short steep roll or a narrow gully reads gentler than it is
          (online about 20–40 m cells; offline packs 10 m in Norway, about 6 m in Switzerland). So the colour means
          "terrain to look at", never "safe outside it". It shows your rules on the terrain; it is not an assessment of
          a slope. Aspects count only on slopes of 5° and more. The eye hides a rule without removing it. Type a value
          for precision or drag the slider; an empty height field means any height.
        </InfoTip>
      </p>
      {rules.map((r, i) => (
        <div key={i} className={`tfilter-rule ${r.off ? 'off' : ''}`}>
          <div className="tfilter-head">
            <Button
              small
              label={r.off ? 'Hidden: show this rule' : 'Shown: hide this rule'}
              aria-pressed={!r.off}
              onClick={() => set(i, { off: !r.off || undefined })}
            >
              {r.off ? <TbEyeOff /> : <TbEye />}
            </Button>
            <input
              type="color"
              value={ruleColor(r, i)}
              title="Colour"
              aria-label="Rule colour"
              onChange={(e) => set(i, { color: e.target.value })}
            />
            <input
              className="tfilter-name"
              value={r.name ?? ''}
              placeholder={ruleName(r, i)}
              aria-label="Rule name"
              maxLength={40}
              onChange={(e) => set(i, { name: e.target.value || undefined })}
            />
            <Button
              small
              icon={TbX}
              label="Remove this rule"
              onClick={() => onChange(rules.filter((_, k) => k !== i))}
            />
          </div>
          <div className="tfilter-body">
            <div className="tfilter-fields">
              <RangeField
                label="Slope"
                unit="°"
                min={0}
                max={60}
                step={1}
                lo={r.slope[0]}
                hi={r.slope[1]}
                onChange={(a, b) =>
                  set(i, { slope: [Math.max(0, Math.min(a ?? 0, b ?? 90)), Math.min(90, Math.max(a ?? 0, b ?? 90))] })
                }
              />
              <RangeField
                label="Height"
                unit="m"
                min={H_MIN}
                max={H_MAX}
                step={50}
                lo={r.minM}
                hi={r.maxM}
                open
                onChange={(a, b) => set(i, { minM: a, maxM: b })}
              />
            </div>
            <div className="tfilter-aspect">
              <span className="rf-label">Aspect</span>
              <AspectRose
                aspects={r.aspects.length ? r.aspects : []}
                size={52}
                fill={ruleColor(r, i)}
                onToggle={(a) => toggle(i, a)}
              />
              <span className="muted">
                {r.aspects.length ? ruleText(r).split(', ')[1] : 'Any: tap the rose to choose'}
              </span>
            </div>
          </div>
        </div>
      ))}
      {rules.filter((r) => !r.off).length > 1 && (
        <div className="tfilter-mix" role="group" aria-label="Where rules overlap">
          <span className="muted">Where rules overlap</span>
          <Chip on={!mix} title="The higher rule's colour" onClick={() => onMix(false)}>
            Top rule
          </Chip>
          <Chip on={mix} title="The colours of every matching rule, mixed" onClick={() => onMix(true)}>
            Mix colours
          </Chip>
        </div>
      )}
      <div className="chips">
        {rules.length < MAX_TERRAIN_RULES && (
          <Chip
            onClick={() =>
              onChange([
                ...rules,
                { ...NEW_RULE, color: RULE_COLORS.find((c) => !rules.some((r, i) => ruleColor(r, i) === c)) },
              ])
            }
          >
            <TbPlus /> Rule
          </Chip>
        )}
        {forecast && forecast.problems.length > 0 && (
          <Chip
            title={`The avalanche problems of ${forecast.region} as rules (slopes 30–60°). Replaces the rules above.`}
            onClick={() => onChange(rulesFromProblems(forecast.problems))}
          >
            From the forecast ({forecast.region})
          </Chip>
        )}
      </div>
    </div>
  );
}
