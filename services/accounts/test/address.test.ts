import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasAddress } from '../src/shared';

test('web and e-mail addresses are found, and ordinary writing is let through', () => {
  for (const t of ['https://a.b', 'www.example', 'see spam.com', 'me@mail.no', 'Mer på ut.no/tur', 'blåbær.no'])
    assert.equal(hasAddress({ name: 'A route', description: t }), true, t);
  for (const t of [
    'Starts at the hut.No water after that.',
    'Ca. 5.5 km, 1.200 m up. Start at 07.30, or 9 a.m.',
    'Park at Gjendesheim (fee), then S/SW to the col.',
    'Go to P.1743 e.g. by the ridge...then down',
  ])
    assert.equal(hasAddress({ name: t }), false, t);
});
