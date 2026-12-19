// Plain-language reading: the handbook's stability classes at their edges, test wording, and a profile's weak layer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseGrain, parseHardness, parseTest } from '../src/snowNotation';
import { layerText, profileInsight, testStability, testText } from '../src/snowInsight';
import type { SnowLayer, SnowProfile } from '../src/snowpack';

const cls = (s: string) => testStability(parseTest(s)!);

test('ECT classes (handbook p. 8)', () => {
  assert.equal(cls('ECTPV'), 'very-poor');
  assert.equal(cls('ECTP13'), 'very-poor');
  assert.equal(cls('ECTP14'), 'poor');
  assert.equal(cls('ECTP22'), 'poor');
  assert.equal(cls('ECTP23'), 'moderate');
  assert.equal(cls('ECTN10'), 'moderate');
  assert.equal(cls('ECTN11'), 'good');
  assert.equal(cls('ECTX'), 'good');
});

test('Rutschblock classes: whole block vs part', () => {
  assert.equal(cls('RB1 (pR)'), 'very-poor');
  assert.equal(cls('RB2 (wB)'), 'very-poor');
  assert.equal(cls('RB2 (pR)'), 'poor');
  assert.equal(cls('RB3 (wB)'), 'poor');
  assert.equal(cls('RB3 (pR)'), 'moderate');
  assert.equal(cls('RB5 (wB)'), 'moderate');
  assert.equal(cls('RB5 (pR)'), 'good');
  assert.equal(cls('RB6'), 'good');
});

test('no class where the handbook gives none', () => {
  assert.equal(cls('CTM12@85cm'), undefined);
  assert.equal(cls('LBT@27cm(Q2)'), undefined);
});

test('test wording', () => {
  assert.equal(
    testText(parseTest('ECTP12@85cmQ1')!).text,
    'A crack spread across the whole column after 12 taps, 85 cm down. A clean, sudden break: a crack could spread easily.',
  );
  assert.equal(
    testText(parseTest('ECTN21@55cm(Q3)')!).text,
    'It cracked after 21 taps, 55 cm down, but the crack did not spread across the column. A rough, uneven break: less likely to spread.',
  );
  assert.equal(
    testText(parseTest('CTM12@85cm')!).text,
    'It broke with moderate taps from the elbow (12 taps), 85 cm down.',
  );
  assert.equal(
    testText(parseTest('PST 25/100 END 74')!).text,
    'Saw test: after sawing 25 of 100 cm along the weak layer, 74 cm down, the crack ran to the end of the column.',
  );
});

const L = (
  topCm: number,
  thicknessCm: number,
  grain: string,
  hard: string,
  extra: Partial<SnowLayer> = {},
): SnowLayer => ({
  topCm,
  thicknessCm,
  grain: parseGrain(grain),
  hardness: parseHardness(hard),
  wetness: { from: 'D' },
  ...extra,
});

test('layer wording', () => {
  assert.equal(
    layerText(L(0, 20, 'RG', 'P', { grainSizeMm: { avg: 0.5 } })),
    'hard (a pencil goes in) rounded grains, 0.5 mm, dry, 20 cm thick',
  );
});

test('profile: the faceted layer under a soft slab, where the ECT propagated', () => {
  const p: SnowProfile = {
    totalCm: 120,
    toGround: true,
    layers: [
      L(0, 15, 'PP', 'F'),
      L(15, 30, 'RG', '4F'),
      L(45, 2, 'FCxr', '4F', { grainSizeMm: { avg: 1.5 } }),
      L(47, 40, 'RG', 'P'),
      L(87, 33, 'DH', '1F'),
    ],
    temperatures: [
      { depthCm: 0, c: -12 },
      { depthCm: 10, c: -9 },
      { depthCm: 20, c: -6 },
      { depthCm: 120, c: -0.5 },
    ],
    densities: [],
    tests: [parseTest('ECTP12@46cmQ1')!],
  };
  const r = profileInsight(p);
  assert.equal(r.weak[0].layer.topCm, 45);
  assert.deepEqual(r.weak[0].lemons, { easy: true, thin: true, softAbove: true, crystals: true, shallow: true });
  assert.equal(r.stability, 'very-poor');
  assert.equal(
    r.headline,
    'Weak layer of rounding faceted particles 46 cm down; a crack spread across the test column (very poor stability).',
  );
  assert.ok(r.notes.some((n) => /about 30 °C per metre between 10 and 20 cm/.test(n))); // 3 °C over 10 cm
  assert.ok(r.weak.some((w) => w.layer.grain?.cls === 'DH')); // depth hoar listed too, lower down
});
