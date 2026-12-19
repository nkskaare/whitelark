// Regobs registrations (real, December 2026, observer names removed) mapped onto the domain model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { regobsObservation, type RegobsRegistration } from '../../src/norway/regobs';

const regs: RegobsRegistration[] = JSON.parse(
  readFileSync(new URL('../fixtures/regobs.json', import.meta.url), 'utf8'),
);
const obs = (id: number) => regobsObservation(regs.find((r) => r.RegId === id)!, 'regobs', 'test');

test('snow profile: layers, temperatures, the test inside it', () => {
  const o = obs(472998),
    p = o.detail!.profile!;
  assert.deepEqual(o.kinds.includes('snow-profile'), true);
  assert.equal(p.totalCm, 123);
  assert.equal(p.toGround, true);
  assert.equal(p.slopeDeg, 15);
  // top down, in cm; codes parsed
  assert.deepEqual(
    p.layers.slice(0, 3).map((l) => [l.topCm, l.thicknessCm, l.grain?.cls, l.hardness?.from.base, l.wetness?.from]),
    [
      [0, 1, 'SH', 'F', 'D'],
      [1, 15, 'DF', '1F', 'D'],
      [16, 20, 'RG', 'P', 'D'],
    ],
  );
  assert.equal(p.layers[0].grainSizeMm?.avg, 2); // surface hoar, 2 mm
  for (let i = 1; i < p.layers.length; i++) assert.ok(p.layers[i].topCm >= p.layers[i - 1].topCm);
  assert.ok(p.temperatures.length > 5);
  assert.deepEqual(p.temperatures[0], { depthCm: 0, c: -8.8 });
  // ECTP21@100cm(Q2), rated medium by the observer, with their comment
  assert.equal(p.tests.length, 1);
  const t = p.tests[0];
  assert.equal(t.kind, 'ECT');
  assert.ok(t.kind === 'ECT' && t.result === 'P' && t.taps === 21);
  assert.equal(t.depthCm, 100);
  assert.deepEqual(t.fracture, { quality: 'Q2' });
  assert.equal(t.observerRating, 'medium');
  assert.equal(t.raw, 'ECTP21@100cm(Q2)');
  assert.match(t.comment ?? '', /kantkorn/); // free text stays Norwegian
});

test('problems: typed like the forecasts, lemons, elevation', () => {
  const ps = obs(472998).detail!.problems!;
  const deep = ps.find((p) => p.type === 'persistent-slab')!;
  assert.deepEqual(deep.aspects, ['N', 'NE', 'E', 'SE', 'S']);
  assert.deepEqual(deep.elevation, { kind: 'above', m: 1200 });
  assert.deepEqual(deep.lemons, { crystal: true });
  // "above 0 m" is everywhere
  assert.deepEqual(ps.find((p) => p.type === 'new-snow-slab')!.elevation, { kind: 'all' });
});

test('small block test from its fields: depth and fracture type', () => {
  const tests = [...(obs(472950).detail!.profile?.tests ?? []), ...(obs(472950).detail!.tests ?? [])];
  const t = tests.find((x) => x.kind === 'LBT')!;
  assert.equal(t.depthCm, 18);
  assert.deepEqual(t.fracture, { type: 'SC' });
  assert.equal(t.observerRating, undefined); // "Not given"
});

test('a detected avalanche: start, stop, heights; no placeholders', () => {
  const a = obs(472873).detail!.avalanches![0];
  assert.ok(a.start && a.stop);
  assert.equal(a.startM, 1028);
  assert.equal(a.trigger, 'Naturaly released');
  assert.equal(a.type, undefined); // "Unknown"
  assert.equal(a.size, undefined);
});
