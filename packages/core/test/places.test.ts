import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchName, matchPlace, mergePlaces, normalize, rankPlaces, type Place } from '../src/places';
import { formatLatLon, parseCoordinate } from '../src/coords';

const place = (p: Partial<Place> & Pick<Place, 'id' | 'name' | 'at'>): Place => ({
  kind: 'peak',
  sourceKind: 'Fjell',
  source: 'test',
  ...p,
});

const galdhopiggen = place({ id: 'ssr:313058', name: 'Galdhøpiggen', at: { lat: 61.63644, lon: 8.31248 } });
const lom = { lat: 61.84, lon: 8.57 };

test('normalize: case, accents and the Nordic and German letters folded', () => {
  assert.equal(normalize('  Galdhøpiggen '), 'galdhopiggen');
  assert.equal(normalize('Großglockner'), 'grossglockner');
  assert.equal(normalize('Ærfugl Åsen'), 'aerfugl asen');
  assert.equal(normalize('Čohkkaš  Šuolu'), 'cohkkas suolu');
  assert.equal(normalize('Piz Ela'), 'piz ela');
});

test('matchName: whole, start, a later word, all words; the matched letters in the original', () => {
  assert.deepEqual(matchName('galdhøpiggen', 'Galdhøpiggen'), {
    quality: 'exact',
    spelling: 'Galdhøpiggen',
    from: 0,
    to: 12,
  });
  const start = matchName('galdho', 'Galdhøpiggen');
  assert.equal(start.quality, 'start');
  assert.equal('Galdhøpiggen'.slice(start.from, start.to), 'Galdhø', 'ø typed as o still marks ø');
  const word = matchName('galdh', 'Vesle Galdhøpiggen');
  assert.equal(word.quality, 'word');
  assert.equal('Vesle Galdhøpiggen'.slice(word.from, word.to), 'Galdh');
  assert.equal(matchName('aerf', 'Ærfuglneset').to, 3, 'æ typed as ae marks Ærf');
  assert.equal(matchName('vesle galdh', 'Vesle Galdhøpiggen').quality, 'start');
  assert.equal(matchName('galdh vesle', 'Vesle Galdhøpiggen').quality, 'words');
  assert.equal(matchName('piggen', 'Galdhøpiggen').quality, 'fuzzy', 'not the start of a word');
  assert.equal(matchName('galdhopigen', 'Galdhøpiggen').quality, 'fuzzy', 'a typo: the source found it');
  assert.equal(matchName('galdhopigge', 'Galdhøpiggvegen').quality, 'fuzzy', 'a typo at the start');
  assert.equal(matchName('galdhopiggen', 'Goldbuck').quality, 'none', 'nothing like it');
  assert.equal(matchName('galdhopiggen', 'Guspiggen').quality, 'none', 'too many letters off');
});

test('matchPlace: an alternative spelling when it matches better', () => {
  const m = matchPlace('monte cerv', { name: 'Matterhorn', alt: ['Mont Cervin', 'Monte Cervino'] });
  assert.equal(m.alt, true);
  assert.equal(m.spelling, 'Monte Cervino');
  assert.equal(
    matchPlace('matter', { name: 'Matterhorn', alt: ['Matterhorn'] }).alt,
    false,
    'the main name wins a tie',
  );
});

test('rank: a better match first, then the kind, then nearness', () => {
  const ranked = rankPlaces(
    'galdh',
    [
      [
        place({ id: 'a', name: 'Galdhøpiggvegen', kind: 'other', sourceKind: 'Adressenavn', at: galdhopiggen.at }),
        place({ id: 'b', name: 'Vesle Galdhøpiggen', at: { lat: 61.64068, lon: 8.30603 } }),
        galdhopiggen,
        place({ id: 'c', name: 'Galdhøe', at: { lat: 61.6498, lon: 8.31834 } }),
        place({ id: 'd', name: 'Goldbuck', kind: 'village', at: { lat: 47.6, lon: 8.8 } }),
      ],
    ],
    lom,
  );
  assert.deepEqual(
    ranked.map((h) => h.place.name),
    // Galdhøe and Galdhøpiggen start alike: the nearer first. A peak's later word beats a road's start.
    ['Galdhøe', 'Galdhøpiggen', 'Vesle Galdhøpiggen', 'Galdhøpiggvegen'],
  );
  // A far peak with a whole-name match beats a nearby farm that only starts with it.
  const far = rankPlaces(
    'matterhorn',
    [
      [
        place({ id: 'f', name: 'Matterhornbakken', kind: 'farm', sourceKind: 'Gard', at: lom }),
        place({ id: 'm', name: 'Matterhorn', at: { lat: 45.976, lon: 7.659 } }),
      ],
    ],
    lom,
  );
  assert.equal(far[0].place.id, 'm');
  // Two equal peaks: the nearer first; inside the view, distance costs nothing.
  const two = [
    place({ id: 'n', name: 'Storhø', at: { lat: 61.7, lon: 8.4 } }),
    place({ id: 's', name: 'Storhø', at: { lat: 59.5, lon: 7.0 } }),
  ];
  assert.equal(rankPlaces('storhø', [two], lom)[0].place.id, 'n');
  const view = { south: 59, west: 6, north: 62, east: 9 };
  const inView = rankPlaces('storhø', [two], lom, view);
  assert.equal(inView[0].score, inView[1].score);
});

test('merge: the same id once; the same place from two sources once; different kinds or far apart stay', () => {
  const a = place({ id: 'ssr:1', name: 'Storsylen', at: { lat: 62.9581, lon: 12.2178 } });
  const b = place({ id: 'lm:9', name: 'Storsylen', at: { lat: 62.9584, lon: 12.2185 }, source: 'lm' });
  const farm = place({ id: 'ssr:2', name: 'Storsylen', kind: 'farm', at: a.at });
  const other = place({ id: 'ssr:3', name: 'Storsylen', at: { lat: 63.5, lon: 12.2 } });
  assert.deepEqual(
    mergePlaces([
      [a, farm],
      [a, b, other],
    ]).map((p) => p.id),
    ['ssr:1', 'ssr:2', 'ssr:3'],
  );
});

test('merge: a place told in two languages is one; a peak and the glacier of the same name are two', () => {
  const at = { lat: 46.5091, lon: 10.5448 };
  const both = place({ id: 'bz:1', name: 'Ortler', alt: ['Ortles'], at }),
    italian = place({ id: 'igmi:1', name: 'Ortles', at: { lat: 46.5095, lon: 10.545 } }),
    ice = place({ id: 'igmi:2', name: 'Ortles', kind: 'glacier', at: { lat: 46.513, lon: 10.5367 } });
  assert.deepEqual(
    mergePlaces([[both], [italian, ice]]).map((p) => p.id),
    ['bz:1', 'igmi:2'],
  );
});

test('matchName: a hyphen is a space, either way', () => {
  assert.equal(matchName("val d'isere", "Val-d'Isère").quality, 'exact');
  assert.equal(matchName('mont-blanc', 'Mont Blanc').quality, 'exact');
  assert.equal(matchName('mont blanc', 'Chamonix-Mont-Blanc').quality, 'word');
});

test('coordinates: decimal degrees, with a comma or a point, letters before or after', () => {
  const g = { lat: 61.6364, lon: 8.3125 };
  for (const t of [
    '61.6364, 8.3125',
    '61.6364 8.3125',
    '61.6364,8.3125',
    '61,6364 8,3125',
    '61,6364, 8,3125',
    '61.6364N 8.3125E',
    '61.6364 N, 8.3125 Ø',
    'N 61.6364 E 8.3125',
    '8.3125E 61.6364N',
    '8.3125 E, 61.6364',
  ]) {
    assert.deepEqual(parseCoordinate(t), g, t);
  }
  assert.deepEqual(parseCoordinate('-33.9, 18.4'), { lat: -33.9, lon: 18.4 });
  assert.deepEqual(parseCoordinate('45.9764 S, 7.6586 W'), { lat: -45.9764, lon: -7.6586 });
  assert.deepEqual(parseCoordinate('120.5, 8.3'), { lat: 8.3, lon: 120.5 }, 'only the other way fits');
});

test('coordinates: degrees, minutes and seconds', () => {
  const near = (p: { lat: number; lon: number } | undefined, lat: number, lon: number) =>
    assert.ok(p && Math.abs(p.lat - lat) < 1e-6 && Math.abs(p.lon - lon) < 1e-6, JSON.stringify(p));
  near(parseCoordinate(`61°38'11"N 8°18'45"E`), 61.636389, 8.3125);
  near(parseCoordinate('61°38.18′ N, 8°18.75′ E'), 61.636333, 8.3125);
  near(parseCoordinate('N 45° 58′ 35″ E 7° 39′ 31″'), 45.976389, 7.658611);
  near(parseCoordinate(`61°38'11''N 8°18'45''E`), 61.636389, 8.3125);
});

test('coordinates: not one', () => {
  for (const t of [
    'Galdhøpiggen',
    '2469',
    '61 8',
    '61.6',
    '61.6 8.3 9.1',
    '61.6N 8.3N',
    '95.1, 200.2',
    `61°75'N 8°E`,
    'Storhø 61.6',
    '',
  ]) {
    assert.equal(parseCoordinate(t), undefined, t);
  }
});

test('formatLatLon: five decimals with the hemisphere', () => {
  assert.equal(formatLatLon({ lat: 61.63644, lon: -8.31248 }), '61.63644° N, 8.31248° W');
});
