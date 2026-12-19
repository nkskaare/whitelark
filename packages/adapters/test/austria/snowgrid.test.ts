import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SnowgridAdapter, depthsFromSnowgrid, type SnowgridData } from '../../src/austria/snowgrid';

const fixture = readFileSync(new URL('../fixtures/snowgrid-points.json', import.meta.url), 'utf8');

test('SNOWGRID: metres to cm per asked point and day; outside Austria and missing days are NaN', () => {
  const doc = JSON.parse(fixture) as SnowgridData;
  const d = depthsFromSnowgrid(doc, ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
  assert.deepEqual(d[0], [NaN, 223, 208, 199, NaN], 'Sonnblick');
  assert.deepEqual(d[1], [NaN, 0, 0, 0, NaN], 'Innsbruck');
  assert.ok(d[2].every(Number.isNaN), "Bavaria: in the grid's box, not in Austria");
});

test("SNOWGRID adapter: points outside the grid's box are never asked for (they fail the request), answers in order", async () => {
  const real = globalThis.fetch;
  const asked: string[] = [];
  globalThis.fetch = (async (url: string) => {
    asked.push(String(url));
    return new Response(fixture);
  }) as typeof fetch;
  try {
    const points = [
      { lat: 47.05, lon: 12.96 },
      { lat: 60, lon: 8 },
      { lat: 47.27, lon: 11.39 },
      { lat: 47.7, lon: 11.0 },
    ];
    const s = await new SnowgridAdapter().dailyPoints({ points, pastDays: 400, forecastDays: 0 });
    assert.equal(asked.length, 1);
    assert.ok(!asked[0].includes('lat_lon=60.0000'), 'Norway left out');
    const at = s.days.indexOf('2026-12-16');
    assert.deepEqual(
      s.values.snowDepth![at].map((v) => (Number.isNaN(v) ? null : v)),
      [208, null, 0, null],
    );
  } finally {
    globalThis.fetch = real;
  }
});
