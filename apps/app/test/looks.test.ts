// The looks of the vector maps (src/map/vector/looks.ts): colours only, and none of the light map's left in Night.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MapLook } from '../src/map/vector/looks';
import * as papers from '../src/map/vector/papers';
import { topo } from '../src/map/vector/topo';

const PAPERS = Object.entries(papers) as [string, papers.Paper][];

test('a look changes no layer, filter, zoom or lettering, so a change of look needs no new tiles', () => {
  for (const [name, paper] of PAPERS) {
    const shape = (look: MapLook) =>
      topo('s', paper, look).map(({ paint, ...l }) => ({ ...l, paint: Object.keys(paint ?? {}) }));
    for (const look of ['winter', 'contrast', 'night'] as const)
      assert.deepEqual(shape(look), shape('standard'), `${name} ${look}`);
  }
});

test('Night leaves none of the light map: no pale ground, no dark name', () => {
  const light = (hex: string) => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0) / 3;
  const colours = (v: unknown) => JSON.stringify(v ?? '').match(/#[0-9a-f]{6}/gi) ?? [];
  for (const [name, paper] of PAPERS)
    for (const l of topo('s', paper, 'night')) {
      if (l.type === 'fill' && !['building', 'hachure'].includes(l.id))
        for (const c of colours(l.paint?.['fill-color'])) assert.ok(light(c) < 70, `${name} ${l.id}: ${c}`);
      if (l.type === 'symbol')
        for (const c of colours(l.paint?.['text-color'])) assert.ok(light(c) > 130, `${name} ${l.id}: ${c}`);
    }
});
