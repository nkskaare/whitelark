// France's place names: a saved real answer (the Géoplateforme's geocoding, index poi, 2026-12-22).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { rankPlaces } from '@whitelark/core';
import { IgnPlaces, placesFromIgn, type IgnAnswer } from '../../src/france/ign';

const midi = (): IgnAnswer =>
  JSON.parse(readFileSync(new URL('../fixtures/ign-aiguille-du-midi.json', import.meta.url), 'utf8'));

test('Aiguille du Midi: kinds in our words, the municipality and department; car parks and bus stops left out', () => {
  const p = placesFromIgn(midi());
  assert.ok(!p.some((x) => /^(Parking|Arrêt)/.test(x.name)));
  const ranked = rankPlaces('aiguille du midi', [p], { lat: 45.9, lon: 6.9 });
  assert.equal(ranked[0].place.kind, 'peak');
  assert.equal(ranked[0].place.sourceKind, 'pic');
  assert.equal(ranked[0].place.context, 'Chamonix-Mont-Blanc, dép. 74');
  assert.ok(Math.abs(ranked[0].place.at.lat - 45.8785) < 1e-3 && Math.abs(ranked[0].place.at.lon - 6.8883) < 1e-3);
  assert.match(ranked[0].place.id, /^ign:\w+/);
  assert.equal(p.find((x) => x.name.startsWith('Téléphérique'))?.kind, 'transport');
});

test('search: outdoor places and all of them, once each; a short last word waits; a refusal throws', async () => {
  const seen: URL[] = [],
    real = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const u = new URL(new Request(input, init).url);
    seen.push(u);
    return u.searchParams.get('q') === 'busy' ? new Response('', { status: 429 }) : Response.json(midi());
  };
  try {
    const s = new IgnPlaces();
    const p = await s.search({ text: 'aiguille du mi' });
    assert.equal(new Set(p.map((x) => x.id)).size, p.length);
    assert.deepEqual(
      seen.map((u) => [u.searchParams.get('q'), u.searchParams.has('category')]),
      [
        ['aiguille du', true],
        ['aiguille du', false],
      ],
    );
    assert.deepEqual(await s.search({ text: 'mo' }), [], 'the API wants three letters');
    assert.equal(seen.length, 2);
    await assert.rejects(s.search({ text: 'busy' }), (e: { status?: number }) => e.status === 429);
  } finally {
    globalThis.fetch = real;
  }
});
