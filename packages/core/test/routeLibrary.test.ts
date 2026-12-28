import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { LatLon } from '../src/domain';
import {
  densify,
  MUNTER_FOOT,
  MUNTER_SKI,
  munterHours,
  PACE_MTB,
  parseGpx,
  pausesH,
  simplify,
  toGpx,
  withPauses,
  type Route,
} from '../src/route';
import {
  filterMonths,
  joinParts,
  libraryGpx,
  openLibraryRoute,
  routeSeason,
  thinForMap,
  withActivity,
  type LibraryRoute,
  type RouteMeta,
} from '../src/routeLibrary';

/** A point `x`, `y` hundred metres east and north of a place in Jotunheimen. */
const at = (x: number, y: number): LatLon => ({ lat: 61.5 + y * 0.0009, lon: 8.3 + x * 0.00189 });
const line = (...xy: [number, number][]) => xy.map(([x, y]) => at(x, y));

test('joinParts: pieces in any order and direction become one line', () => {
  const whole = line([0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [5, 0], [6, 0]);
  const parts = [whole.slice(4, 7), whole.slice(0, 3), whole.slice(2, 5).reverse()];
  assert.deepEqual(joinParts(parts), { line: whole, rest: [], gap: false });
});

test('joinParts: runs the way most of it was drawn', () => {
  const whole = line([0, 0], [1, 0], [2, 0], [9, 0]);
  const j = joinParts([whole.slice(0, 3), whole.slice(2).reverse()]);
  assert.deepEqual(j.line, [...whole].reverse());
});

test('joinParts: ends a few metres apart meet, ends farther apart are a gap that is not bridged', () => {
  const a = line([0, 0], [1, 0], [2, 0]);
  const close = joinParts([a, line([2.03, 0], [3, 0])]);
  assert.equal(close.gap, false);
  assert.equal(close.line.length, 4);
  const apart = joinParts([line([2.5, 0], [3, 0]), a]);
  assert.equal(apart.gap, true);
  assert.deepEqual(apart.line, a);
  assert.equal(apart.rest.length, 1);
});

test('joinParts: a branch is left out, also where it leaves the middle of a part', () => {
  const main = line([0, 0], [1, 0], [2, 0], [3, 0], [4, 0]),
    branch = line([2, 0], [2, 1]);
  const j = joinParts([branch, main]);
  assert.deepEqual(j.line, main);
  assert.deepEqual(j.rest, [branch]);
  assert.equal(j.gap, false);
});

test('joinParts: of two ways round a hill, the shorter is followed', () => {
  const j = joinParts([
    line([0, 0], [2, 0]),
    line([2, 0], [3, 0], [4, 0]),
    line([2, 0], [3, 3], [4, 0]),
    line([4, 0], [6, 0]),
  ]);
  assert.deepEqual(j.line, line([0, 0], [2, 0], [3, 0], [4, 0], [6, 0]));
  assert.deepEqual(j.rest, [line([2, 0], [3, 3], [4, 0])]);
});

test('joinParts: a loop and a loop with a way in are followed whole', () => {
  const loop = joinParts([line([0, 0], [1, 0], [1, 1]), line([0, 0], [0, 1], [1, 1])]);
  assert.equal(loop.line.length, 5);
  assert.deepEqual(loop.line[0], loop.line[4]);
  const lollipop = joinParts([line([0, 0], [1, 0], [1, 1]), line([-3, 0], [0, 0]), line([0, 0], [0, 1], [1, 1])]);
  assert.equal(lollipop.rest.length, 0);
  assert.equal(lollipop.line.length, 6);
});

test('joinParts: a part given twice counts once; nothing gives nothing', () => {
  const a = line([0, 0], [1, 0], [2, 0]);
  assert.deepEqual(joinParts([a, [...a].reverse()]), { line: a, rest: [], gap: false });
  assert.deepEqual(joinParts([[], [at(0, 0)]]), { line: [], rest: [], gap: false });
});

test('routeSeason: the source first, then the usual months of its activities, else none', () => {
  assert.deepEqual(routeSeason({ activities: ['ski-tour'], months: [4, 3] }), { months: [3, 4], stated: true });
  assert.deepEqual(routeSeason({ activities: ['ski-tour'] }), { months: [1, 2, 3, 4, 5, 12], stated: false });
  assert.equal(routeSeason({ activities: ['hike', 'snowshoe'] })?.months.length, 11);
  assert.equal(routeSeason({ activities: ['climb'] }), undefined);
  assert.equal(routeSeason({ activities: [] }), undefined);
});

const library: LibraryRoute = {
  id: 'test:1',
  name: 'To the "top" & back',
  lines: [line([0, 0], [1, 1], [2, 0])],
  meta: { activities: ['ski-tour'], grade: { value: 'PD', scale: 'Test scale' } },
  credit: { source: 'test', licence: 'CC BY 4.0', attribution: '© Test & Co', url: 'https://example.org/?a=1&b=2' },
};

test('openLibraryRoute: a route of the user’s own, with its credit and a pace for its activity', () => {
  const { route, gap } = openLibraryRoute(library, 'mine');
  assert.equal(gap, false);
  assert.deepEqual([route.id, route.name, route.pace], ['mine', library.name, MUNTER_SKI]);
  assert.deepEqual([route.from, route.meta], [library.credit, library.meta]);
  const hike = openLibraryRoute({ ...library, name: undefined, meta: { activities: ['hike'] } }, 'x').route;
  assert.deepEqual([hike.name, hike.pace], ['Unnamed route', MUNTER_FOOT]);
});

test('simplify keeps a loop, whose ends are one place', () => {
  const loop = line([0, 0], [0.5, 0], [1, 0], [1, 1], [0, 1], [0, 0]);
  assert.deepEqual(simplify(loop), line([0, 0], [1, 0], [1, 1], [0, 1], [0, 0]));
});

test('filterMonths: the stated months first, then the usual ones; every month when nothing tells', () => {
  assert.deepEqual(filterMonths({ activities: ['ski-tour'] }), [1, 2, 3, 4, 5, 12]);
  assert.deepEqual(filterMonths({ activities: ['hike'], months: [12, 1, 2] }), [1, 2, 12]);
  assert.deepEqual(filterMonths({ activities: ['hike'], months: [5] }), [5]);
  assert.equal(filterMonths({ activities: ['climb'] }).length, 12);
});

test('openLibraryRoute: a bike goes faster than feet', () => {
  const pace = (a: LibraryRoute['meta']['activities'][number]) =>
    openLibraryRoute({ ...library, meta: { activities: [a] } }, 'x').route.pace;
  assert.ok(pace('bike').up > pace('mtb').up && pace('mtb').up > pace('hike').up);
  assert.deepEqual(pace('ski-tour'), MUNTER_SKI);
});

test('thinForMap: points on a straight line go, the shape and the rest stay', () => {
  const r = thinForMap({ ...library, lines: [line([0, 0], [1, 0], [2, 0], [2, 1])] });
  assert.equal(r.lines[0].length, 3);
  assert.deepEqual([r.id, r.meta, r.credit], [library.id, library.meta, library.credit]);
});

test('GPX: the credit goes along, and the file reads back; a route of one’s own names nobody', () => {
  const { route } = openLibraryRoute(library, 'mine');
  const gpx = toGpx(route);
  assert.match(gpx, /<desc>Adapted from © Test &amp; Co \(CC BY 4\.0\)<\/desc>/);
  assert.match(gpx, /<link href="https:\/\/example\.org\/\?a=1&amp;b=2"\/>/);
  assert.match(gpx, /<type>ski-tour<\/type>/);
  const back = parseGpx(gpx);
  assert.equal(back.name, library.name);
  assert.equal(back.points.length, route.points.length);
  const own: Route = { id: 'o', name: 'Mine', points: route.points, pace: MUNTER_SKI };
  assert.doesNotMatch(toGpx(own), /<desc>|<copyright|<link|<type>/);
});

test('libraryGpx: every point, the credit and grade; a branch is kept but not read back as the way', () => {
  const way = line([0, 0], [1, 0], [2, 0], [3, 0], [4, 0]),
    branch = line([2, 0], [2, 1]);
  const r: LibraryRoute = {
    ...library,
    lines: [way.slice(0, 3), way.slice(2), branch],
    meta: { activities: ['hike'], grade: { value: 'Red', scale: 'Trail <grade>' }, description: 'Up & down.' },
  };
  const gpx = libraryGpx(r);
  assert.equal(gpx.match(/<trkpt /g)!.length, way.length + branch.length);
  assert.equal(gpx.match(/<trk>/g)!.length, 2);
  assert.match(gpx, /<desc>Trail &lt;grade&gt;: Red\. Up &amp; down\.<\/desc>/);
  assert.match(gpx, /<desc>Adapted from © Test &amp; Co \(CC BY 4\.0\)<\/desc>/);
  const back = parseGpx(gpx);
  assert.equal(back.name, library.name);
  assert.ok(
    back.points.every((p) => Math.abs(p.lat - way[0].lat) < 1e-5),
    'the branch is not in the way',
  );
  assert.equal(libraryGpx({ ...r, lines: [way] }).match(/<trk>/g)!.length, 1);
});

test('an activity on one’s own route: its pace comes along, but not over a pace they set, and GPX keeps it', () => {
  const plain: Route = { id: 'r', name: 'R', points: [{ lat: 61, lon: 8 }], pace: MUNTER_SKI };
  const hike = withActivity(plain, 'hike');
  assert.deepEqual([hike.pace, hike.meta], [MUNTER_FOOT, { activities: ['hike'] }]);
  assert.deepEqual(withActivity(hike, 'mtb').pace, PACE_MTB);
  const own = withActivity({ ...hike, pace: { up: 5, down: 7 } }, 'mtb');
  assert.deepEqual([own.pace, own.meta?.activities], [{ up: 5, down: 7 }, ['mtb']]);
  assert.deepEqual(withActivity(hike), { ...plain, meta: undefined });
  assert.equal(parseGpx(toGpx(hike)).type, 'hike');
  assert.equal(parseGpx(toGpx(plain)).type, undefined);
});

test('pauses: counted from the next stretch on, and not at the start or the end', () => {
  const points = line([0, 0], [10, 0], [20, 0], [30, 0]).map((p) => ({ ...p, pause: 30 }));
  const p = densify(points, 500).map((s) => ({ ...s, elevation: 1000 }));
  const moving = munterHours(p, MUNTER_SKI),
    hours = withPauses(p, moving, points);
  const rested = p.map((s, i) => [s.leg, Math.round((hours[i] - moving[i]) * 60)]);
  assert.deepEqual([...new Set(rested.map(String))], ['0,0', '1,30', '2,60']);
  assert.equal(pausesH(points), 1);
  assert.deepEqual(withPauses(p, moving, points.slice(0, 2)), moving);
});

test('GPX: the user’s own words go out and come back; a point’s and the credit are not taken for them', () => {
  const { route } = openLibraryRoute(library, 'mine');
  const description = 'Park at <the hut> & go "up".\n\nBack the same way.';
  assert.equal(parseGpx(toGpx({ ...route, description })).description, description);
  assert.equal(parseGpx(toGpx(route)).description, undefined);
  const cdata = '<trk><desc><![CDATA[Up & <b>down</b>]]></desc><trkseg><trkpt lat="61" lon="8"/></trkseg></trk>';
  assert.equal(parseGpx(cdata).description, 'Up & <b>down</b>');
  const point = '<trk><trkseg><trkpt lat="61" lon="8"><desc>A bend</desc></trkpt></trkseg></trk>';
  assert.equal(parseGpx(point).description, undefined);
});
