import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tagProblem } from '../src/profile';
import { wordsProblem } from '../src/report';

test('addresses are found, and ordinary writing is let through', () => {
  for (const t of ['https://a.b', 'www.example', 'see spam.com', 'me@mail.no', 'Mer på ut.no/tur', 'blåbær.no'])
    assert.equal(wordsProblem(t), 'address', t);
  for (const t of [
    'Starts at the hut.No water after that.',
    'Ca. 5.5 km, 1.200 m up. Start at 07.30.',
    'Park at Gjendesheim (fee), then S/SW to the col.',
    'From St. Moritz to Hora, slutt ved hytta. Fag og slut.',
    'Scunthorpe, Shitterton and Cockermouth',
    'Go to P.1743 e.g. by the ridge...then down',
  ])
    assert.equal(wordsProblem(t), undefined, t);
});

test('blocked words are found whole, in any case, also in a tag and from one’s own list', () => {
  assert.equal(wordsProblem('What a SHIT route!'), 'word');
  assert.equal(wordsProblem('Ein Blödsinn', ['blödsinn']), 'word');
  assert.equal(tagProblem('fuck_99'), 'blocked');
  assert.equal(tagProblem('snowy_owl'), undefined);
});
