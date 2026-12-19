// The terrain filter: rules of slope, aspect and height, any of which may match, and the forecast as rules.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  matchesRule,
  matchingProblems,
  matchingRule,
  ruleColor,
  ruleName,
  rulesFromProblems,
  RULE_COLORS,
  MAX_TERRAIN_RULES,
  type AvalancheProblem,
  type TerrainRule,
} from '../src';

const cell = (slopeDeg: number, aspectDeg: number, elevation: number) => ({ slopeDeg, aspectDeg, elevation });
const north: TerrainRule = { slope: [25, 35], aspects: ['N', 'NE', 'NW'] };

test('a rule: slope range with its ends, aspect sectors, open or closed height ends', () => {
  assert.ok(matchesRule(cell(25, 0, 1000), north), 'the lower end counts');
  assert.ok(matchesRule(cell(35, 0, 1000), north), 'the upper end counts');
  assert.ok(!matchesRule(cell(35.1, 0, 1000), north));
  assert.ok(matchesRule(cell(30, 337.6, 1000), north), '337.6° is in N');
  assert.ok(matchesRule(cell(30, 22.4, 1000), north), '22.4° is in N');
  assert.ok(matchesRule(cell(30, 67, 1000), north), '67° is in NE');
  assert.ok(!matchesRule(cell(30, 68, 1000), north), '68° is in E');
  const high = { ...north, minM: 1400 };
  assert.ok(!matchesRule(cell(30, 0, 1399), high));
  assert.ok(matchesRule(cell(30, 0, 1400), high));
  assert.ok(!matchesRule(cell(30, 0, 2001), { ...high, maxM: 2000 }));
});

test('flat ground has no aspect: a rule with aspects skips it, a rule for any aspect keeps it', () => {
  const flat = cell(3, 0, 1000);
  assert.ok(!matchesRule(flat, { slope: [0, 10], aspects: ['N'] }));
  assert.ok(matchesRule(flat, { slope: [0, 10], aspects: [] }));
  assert.ok(
    matchesRule(flat, { slope: [0, 10], aspects: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] }),
    'all eight: any',
  );
});

test('a filter: the first rule that matches, or −1', () => {
  const rules: TerrainRule[] = [north, { slope: [30, 60], aspects: ['S'] }];
  assert.equal(matchingRule(cell(30, 0, 1000), rules), 0);
  assert.equal(matchingRule(cell(40, 180, 1000), rules), 1);
  assert.equal(matchingRule(cell(40, 90, 1000), rules), -1);
  assert.equal(matchingRule(cell(40, 90, 1000), []), -1);
});

test('the forecast as rules: one per band, outside bands split in two, same ones merged, at most four', () => {
  const p = (aspects: AvalancheProblem['aspects'], elevation: AvalancheProblem['elevation']): AvalancheProblem => ({
    type: 'wind-slab',
    label: 'Wind slab',
    aspects,
    elevation,
  });
  assert.deepEqual(
    rulesFromProblems([p(['NW', 'N'], { kind: 'above', m: 1800 })]),
    [{ slope: [30, 60], aspects: ['N', 'NW'], name: 'Wind slab', minM: 1800 }],
    "compass order, the problem's name",
  );
  assert.deepEqual(rulesFromProblems([p(['S'], { kind: 'outside', lower: 800, upper: 1500 })]), [
    { slope: [30, 60], aspects: ['S'], name: 'Wind slab', maxM: 800 },
    { slope: [30, 60], aspects: ['S'], name: 'Wind slab', minM: 1500 },
  ]);
  assert.equal(rulesFromProblems([p(['N'], { kind: 'all' }), p(['N'], { kind: 'all' })]).length, 1);
  const wet = { ...p(['N'], { kind: 'all' }), label: 'Wet snow' };
  assert.deepEqual(
    rulesFromProblems([p(['N'], { kind: 'all' }), wet]).map((r) => r.name),
    ['Wind slab, Wet snow'],
    'merged: both names',
  );
  const many = (['N', 'E', 'S', 'W', 'NE'] as const).map((a) => p([a], { kind: 'all' }));
  assert.equal(rulesFromProblems(many).length, MAX_TERRAIN_RULES);
});

test('"From the forecast" matches the same cells as the danger layer (slopes up to 60°)', () => {
  const problems: AvalancheProblem[] = [
    { type: 'wind-slab', label: 'Wind slab', aspects: ['NE', 'E', 'SE'], elevation: { kind: 'above', m: 1200 } },
    { type: 'wet', label: 'Wet snow', aspects: ['S', 'SW'], elevation: { kind: 'outside', lower: 800, upper: 1500 } },
    { type: 'pwl', label: 'Persistent', aspects: ['N'], elevation: { kind: 'between', lower: 1000, upper: 1600 } },
  ];
  const rules = rulesFromProblems(problems);
  let n = 0;
  for (let s = 0; s <= 60; s += 2.5)
    for (let a = 0; a < 360; a += 7.5)
      for (let h = 500; h <= 2000; h += 50) {
        const c = cell(s, a, h);
        assert.equal(matchingRule(c, rules) >= 0, matchingProblems(c, problems).length > 0, JSON.stringify(c));
        n++;
      }
  assert.equal(n, 25 * 48 * 31);
});

test('a rule turned off never matches; names and colours fall back to its place', () => {
  const rules: TerrainRule[] = [
    { ...north, off: true },
    { slope: [0, 90], aspects: [] },
  ];
  assert.equal(matchingRule(cell(30, 0, 1000), rules), 1, 'the first is off: the second');
  assert.equal(matchingRule(cell(30, 0, 1000), [{ ...north, off: true }]), -1);
  assert.equal(ruleName(north, 0), 'Rule 1');
  assert.equal(ruleName({ ...north, name: '  Powder ' }, 0), 'Powder');
  assert.equal(ruleColor(north, 1), RULE_COLORS[1]);
  assert.equal(ruleColor({ ...north, color: '#ff8800' }, 1), '#ff8800');
});
