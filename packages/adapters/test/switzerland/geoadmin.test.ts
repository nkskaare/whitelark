// geo.admin.ch's place names: a saved real answer (SearchServer, origins=gazetteer, 2026-12-20).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rankPlaces } from '@whitelark/core';
import { GeoAdminPlaces, parseLabel, placesFromGeoAdmin, type GeoAdminAnswer } from '../../src/switzerland/geoadmin';

const matterhorn = (): GeoAdminAnswer =>
  JSON.parse(readFileSync(new URL('../fixtures/geoadmin-matterhorn.json', import.meta.url), 'utf8'));

test('the label: kind, names in several languages, canton and municipality', () => {
  assert.deepEqual(parseLabel('<i>Alpiner Gipfel</i> <b>Piz Bernina</b> (GR) - Pontresina'), {
    kind: 'Alpiner Gipfel',
    names: ['Piz Bernina'],
    canton: 'GR',
    place: 'Pontresina',
  });
  assert.deepEqual(parseLabel('<i>Alpiner Gipfel</i> <b>Matterhorn Mont Cervin|Monte Cervino</b> () - '), {
    kind: 'Alpiner Gipfel',
    names: ['Matterhorn Mont Cervin', 'Monte Cervino'],
    canton: undefined,
    place: undefined,
  });
  assert.deepEqual(parseLabel('<b>Hütte</b> (LU) - Buttisholz'), {
    kind: undefined,
    names: ['Hütte'],
    canton: 'LU',
    place: 'Buttisholz',
  });
});

test('Matterhorn: single houses left out, kinds in our words, and the peak first once ranked', () => {
  const p = placesFromGeoAdmin(matterhorn());
  assert.ok(!p.some((x) => x.sourceKind === 'Gebaeude Einzelhaus'), 'the copy of each building');
  const peak = p.find((x) => x.id === 'geoadmin:149915')!;
  assert.equal(peak.kind, 'peak');
  assert.equal(peak.sourceKind, 'Alpiner Gipfel');
  assert.deepEqual(peak.alt, ['Monte Cervino']);
  assert.ok(Math.abs(peak.at.lat - 45.9764) < 1e-3 && Math.abs(peak.at.lon - 7.6586) < 1e-3);
  assert.equal(p.find((x) => x.sourceKind === 'Gondelbahn')?.kind, 'transport');
  assert.equal(p.find((x) => x.sourceKind === 'Gletscher')?.kind, 'glacier');
  assert.equal(p[0].sourceKind, 'Gondelbahn', 'the API puts a gondola first');
  const ranked = rankPlaces('matterhorn', [p], { lat: 46.02, lon: 7.75 });
  assert.equal(ranked[0].place.id, 'geoadmin:149915');
});

test('a building named as a hut is a hut', () => {
  const [h] = placesFromGeoAdmin({
    results: [
      {
        id: 72030,
        attrs: {
          label: '<i>Gebaeude</i> <b>Monte-Rosa-Hütte SAC</b> (VS) - Zermatt',
          objectclass: 'TLM_GEBAEUDE',
          lat: 45.95,
          lon: 7.81,
        },
      },
    ],
  });
  assert.equal(h.kind, 'hut');
  assert.equal(h.context, 'Zermatt, VS');
});

test('search: the gazetteer in WGS84, our User-Agent; a refusal throws', async () => {
  const seen: Request[] = [],
    real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const r = new Request(input, init);
    seen.push(r);
    return new URL(r.url).searchParams.get('searchText') === 'busy'
      ? new Response('', { status: 429 })
      : new Response(JSON.stringify(matterhorn()));
  };
  try {
    const g = new GeoAdminPlaces('Whitelark (test@example.org)');
    assert.ok((await g.search({ text: 'matterhorn' })).length > 10);
    const q = new URL(seen[0].url).searchParams;
    assert.deepEqual(
      [q.get('type'), q.get('origins'), q.get('sr'), q.get('limit')],
      ['locations', 'gazetteer', '4326', '50'],
    );
    assert.equal(seen[0].headers.get('User-Agent'), 'Whitelark (test@example.org)');
    await assert.rejects(g.search({ text: 'busy' }), (e: { status?: number }) => e.status === 429);
  } finally {
    globalThis.fetch = real;
  }
});
