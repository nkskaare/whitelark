// Notation parsing, against the handbook's examples and values seen in real Regobs data (December 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  grainInfo,
  isPersistentGrain,
  parseFracture,
  parseGrain,
  parseHardness,
  parseTest,
  parseWetness,
} from '../src/snowNotation';

test('hardness: single, with steps, and ranges', () => {
  const h = (s: string) => {
    const r = parseHardness(s);
    return (
      r &&
      [r.from.base + ['-', '', '+'][r.from.mod + 1], r.to && r.to.base + ['-', '', '+'][r.to.mod + 1]]
        .filter(Boolean)
        .join('..')
    );
  };
  assert.equal(h('F'), 'F');
  assert.equal(h('4F'), '4F');
  assert.equal(h('P+'), 'P+');
  assert.equal(h('4F-'), '4F-');
  assert.equal(h('K-'), 'K-');
  assert.equal(h('4F-1F'), '4F..1F');
  assert.equal(h(' F-4F'), 'F..4F');
  assert.equal(h('P-K'), 'P..K');
  assert.equal(h('K-I'), 'K..I');
  assert.equal(h('1F-P'), '1F..P');
  assert.equal(h('1f'), '1F');
  assert.equal(parseHardness(''), undefined);
  assert.equal(parseHardness('soft'), undefined);
  // index orders them: F− 1 … I+ 18, one step 3
  assert.equal(parseHardness('F-')!.from.index, 1);
  assert.equal(parseHardness('F')!.from.index, 2);
  assert.equal(parseHardness('4F')!.from.index, 5);
  assert.equal(parseHardness('I+')!.from.index, 18);
});

test('wetness', () => {
  assert.deepEqual(parseWetness('D'), { from: 'D' });
  assert.deepEqual(parseWetness('D-M'), { from: 'D', to: 'M' });
  assert.deepEqual(parseWetness('w-v'), { from: 'W', to: 'V' });
  assert.equal(parseWetness('Not given'), undefined);
});

test('grain forms: classes, subclasses, dictionary', () => {
  assert.deepEqual(parseGrain('RG'), { cls: 'RG', raw: 'RG' });
  assert.deepEqual(parseGrain('MFcr'), { cls: 'MF', sub: 'MFcr', raw: 'MFcr' });
  assert.deepEqual(parseGrain('FCxr'), { cls: 'FC', sub: 'FCxr', raw: 'FCxr' });
  assert.equal(parseGrain('XX'), undefined);
  assert.equal(parseGrain(null), undefined);
  assert.equal(grainInfo(parseGrain('MFcr')!)?.en, 'Melt-freeze crust');
  assert.equal(grainInfo(parseGrain('SH')!)?.no, 'Overflaterim');
  assert.equal(isPersistentGrain(parseGrain('FCxr')), true);
  assert.equal(isPersistentGrain(parseGrain('DH')), true);
  assert.equal(isPersistentGrain(parseGrain('RGxf')), false);
});

test('fracture character', () => {
  assert.deepEqual(parseFracture('Q1'), { quality: 'Q1' });
  assert.deepEqual(parseFracture('(SC)'), { type: 'SC' });
  assert.deepEqual(parseFracture('Resistant planar (RP)'), { type: 'RP' });
  assert.deepEqual(parseFracture('Non-planar break (BRK)'), { type: 'BRK' });
  assert.deepEqual(parseFracture('Sudden planar'), { type: 'SP' });
  assert.equal(parseFracture('Not  specified'), undefined);
});

test('ECT', () => {
  assert.deepEqual(parseTest('ECTP12@85cmQ1'), {
    kind: 'ECT',
    result: 'P',
    taps: 12,
    raw: 'ECTP12@85cmQ1',
    depthCm: 85,
    fracture: { quality: 'Q1' },
  });
  assert.deepEqual(parseTest('ECTP21@100cm(Q2)'), {
    kind: 'ECT',
    result: 'P',
    taps: 21,
    raw: 'ECTP21@100cm(Q2)',
    depthCm: 100,
    fracture: { quality: 'Q2' },
  });
  assert.deepEqual(parseTest('ECTPV@48cm'), { kind: 'ECT', result: 'PV', raw: 'ECTPV@48cm', depthCm: 48 });
  assert.deepEqual(parseTest('ECTX'), { kind: 'ECT', result: 'X', raw: 'ECTX' });
  assert.deepEqual(parseTest('ECTN21@55cmQ3'), {
    kind: 'ECT',
    result: 'N',
    taps: 21,
    raw: 'ECTN21@55cmQ3',
    depthCm: 55,
    fracture: { quality: 'Q3' },
  });
  assert.deepEqual(parseTest('ECTP11@25cm(SP)'), {
    kind: 'ECT',
    result: 'P',
    taps: 11,
    raw: 'ECTP11@25cm(SP)',
    depthCm: 25,
    fracture: { type: 'SP' },
  });
  assert.deepEqual(parseTest('ECTPV@40cm(SC)'), {
    kind: 'ECT',
    result: 'PV',
    raw: 'ECTPV@40cm(SC)',
    depthCm: 40,
    fracture: { type: 'SC' },
  });
  assert.deepEqual(parseTest('ectp 12 @ 85 cm'), {
    kind: 'ECT',
    result: 'P',
    taps: 12,
    raw: 'ectp 12 @ 85 cm',
    depthCm: 85,
  });
  assert.deepEqual(parseTest('ECTP12/13@60cm'), {
    kind: 'ECT',
    result: 'P',
    taps: 12,
    tapsPropagation: 13,
    raw: 'ECTP12/13@60cm',
    depthCm: 60,
  });
});

test('CT and shovel shear', () => {
  assert.deepEqual(parseTest('CTM12@85cmQ1'), {
    kind: 'CT',
    load: 'M',
    taps: 12,
    raw: 'CTM12@85cmQ1',
    depthCm: 85,
    fracture: { quality: 'Q1' },
  });
  assert.deepEqual(parseTest('CTM11@0cm(Q2)'), {
    kind: 'CT',
    load: 'M',
    taps: 11,
    raw: 'CTM11@0cm(Q2)',
    depthCm: 0,
    fracture: { quality: 'Q2' },
  });
  assert.deepEqual(parseTest('CTV'), { kind: 'CT', load: 'V', raw: 'CTV' });
  assert.deepEqual(parseTest('CTN'), { kind: 'CT', load: 'N', raw: 'CTN' });
  assert.deepEqual(parseTest('CT24@30cm SC'), {
    kind: 'CT',
    load: 'H',
    taps: 24,
    raw: 'CT24@30cm SC',
    depthCm: 30,
    fracture: { type: 'SC' },
  });
  assert.deepEqual(parseTest('STM55cmQ1'), {
    kind: 'ST',
    load: 'M',
    raw: 'STM55cmQ1',
    depthCm: 55,
    fracture: { quality: 'Q1' },
  });
});

test('PST', () => {
  assert.deepEqual(parseTest('PST 25/100 END 74'), {
    kind: 'PST',
    cutCm: 25,
    columnCm: 100,
    result: 'End',
    raw: 'PST 25/100 END 74',
    depthCm: 74,
  });
  assert.deepEqual(parseTest('PST 45/100 (End)'), {
    kind: 'PST',
    cutCm: 45,
    columnCm: 100,
    result: 'End',
    raw: 'PST 45/100 (End)',
  });
  assert.deepEqual(parseTest('PST30/100Arr@60cm'), {
    kind: 'PST',
    cutCm: 30,
    columnCm: 100,
    result: 'Arr',
    raw: 'PST30/100Arr@60cm',
    depthCm: 60,
  });
});

test('Rutschblock', () => {
  assert.deepEqual(parseTest('RB3'), { kind: 'RB', score: 3, raw: 'RB3' });
  assert.deepEqual(parseTest('RB2 (wB)'), { kind: 'RB', score: 2, release: 'whole', raw: 'RB2 (wB)' });
  assert.deepEqual(parseTest('RB4-5'), { kind: 'RB', score: 4, scoreTo: 5, raw: 'RB4-5' });
  assert.deepEqual(parseTest('RB1 (pR) @40cm'), {
    kind: 'RB',
    score: 1,
    release: 'part',
    raw: 'RB1 (pR) @40cm',
    depthCm: 40,
  });
});

test('small block test', () => {
  assert.deepEqual(parseTest('LBT@27cm(Q2)'), {
    kind: 'LBT',
    raw: 'LBT@27cm(Q2)',
    depthCm: 27,
    fracture: { quality: 'Q2' },
  });
  assert.deepEqual(parseTest('LBT(Q3)'), { kind: 'LBT', raw: 'LBT(Q3)', fracture: { quality: 'Q3' } });
  assert.deepEqual(parseTest('LBT@18cm(SC)'), {
    kind: 'LBT',
    raw: 'LBT@18cm(SC)',
    depthCm: 18,
    fracture: { type: 'SC' },
  });
  assert.deepEqual(parseTest('LBT'), { kind: 'LBT', raw: 'LBT' });
});

test('nothing and the unknown', () => {
  assert.equal(parseTest(''), undefined);
  assert.equal(parseTest('Not given'), undefined);
  assert.equal(parseTest(null), undefined);
  assert.deepEqual(parseTest('DTN'), { kind: 'unknown', raw: 'DTN' });
});
