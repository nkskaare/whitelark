// The contract every map file meets (src/maps/, docs/PLAN-maps.md): no map is named here, so a new map needs no test
// code. Borders are walked between every two national maps of an Auto stack whose countries meet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BASEMAPS,
  basemap,
  createMaps,
  growBox,
  inShape,
  inShapeGrown,
  MAPS,
  MAX_UNDER,
  shape,
  shapeBox,
  type BasemapProvider,
  type LatLon,
  type MapSource,
  type Shape,
  type TileSource,
} from '../src/index';

const NAME = /^[a-z0-9-]+$/;

function checkTiles(where: string, t: TileSource, packable = false) {
  assert.ok(t.maxzoom >= (t.minzoom ?? 0) && t.tileSize > 0, `${where}: zooms and tile size`);
  if ('url' in t || 'upstream' in t) {
    const url = 'url' in t ? t.url : t.upstream;
    assert.match(url, /^https:\/\//, `${where}: https`);
    for (const p of ['{z}', '{x}', '{y}']) assert.ok(url.includes(p), `${where}: ${p} in ${url}`);
  }
  if ('relay' in t) assert.match(t.relay, NAME, `${where}: relay name`);
  if ('tileset' in t) assert.match(t.tileset, NAME, `${where}: tile set name`);
  if ('tileset' in t && t.vector) assert.ok(!packable, `${where}: packs keep pictures, not vector tiles`);
  if ('pmtiles' in t) assert.match(t.pmtiles, /^https:\/\/.+\.pmtiles$/, `${where}: archive`);
}

test('every map says who makes it, its licence, its credit and where its terms were read', () => {
  assert.equal(new Set(MAPS.map((m) => m.id)).size, MAPS.length, 'map ids are unique');
  for (const m of MAPS) {
    assert.match(m.id, NAME, m.id);
    assert.ok(m.name && m.note && m.attribution, `${m.id}: name, note, attribution`);
    assert.ok(m.provider.name && /^https:\/\//.test(m.provider.url), `${m.id}: provider`);
    assert.ok(m.terms.licence.name && m.terms.source, `${m.id}: licence and where the terms are`);
    assert.equal(typeof m.terms.packable, 'boolean', `${m.id}: packable`);
  }
});

test("every map's editions have tiles that can be asked for", () => {
  for (const m of MAPS) {
    const editions = Object.entries(m.variants);
    assert.ok(editions.length, `${m.id}: an edition`);
    for (const [kind, v] of editions) {
      if (!v || 'desaturate' in v) continue;
      checkTiles(`${m.id} ${kind}`, v.tiles, v.packable ?? m.terms.packable);
      if (v.packTiles) checkTiles(`${m.id} ${kind} pack`, v.packTiles);
      for (const o of v.over ?? []) {
        checkTiles(`${m.id} ${kind} ${o.name}`, o.tiles);
      }
      if (v.packKb)
        assert.ok(
          v.packKb.every((kb) => kb > 0),
          `${m.id} ${kind}: pack sizes`,
        );
    }
  }
});

test("every national map's country has an outline, and its boxes come from it", () => {
  for (const m of MAPS) {
    if (!m.outline) {
      assert.ok(m.baseFor || !m.growKm, `${m.id}: a world map has no footprint`);
      continue;
    }
    assert.ok(
      m.outline.rings.length,
      `${m.id}: no outline for ${m.outline.id}: run scripts/outlines.ts with Natural Earth's countries and ${m.outline.id}`,
    );
    assert.equal(shape(m.outline.id), m.outline, `${m.id}: its outline is in the shape library`);
    const box = shapeBox(m.outline);
    assert.ok(box.east - box.west < 60 && box.north - box.south < 60, `${m.id}: ${m.outline.id}'s box is one region`);
  }
});

test('the entries: unique ids, every map a stack names exists, and the stacks fit the map', () => {
  assert.equal(new Set(BASEMAPS.map((p) => p.id)).size, BASEMAPS.length, 'entry ids are unique');
  for (const p of BASEMAPS) {
    for (const u of p.under ?? []) assert.equal(basemap(u.id).id, u.id, `${p.id}: ${u.id}`);
    assert.ok(p.tiles || p.under?.length, `${p.id}: something to draw`);
  }
  assert.equal(MAX_UNDER, Math.max(...BASEMAPS.map((p) => p.under?.length ?? 0)));
});

test("keys change nothing but a keyed map's addresses", () => {
  const plain = createMaps(),
    keyed = createMaps({ any: 'secret' });
  assert.deepEqual(
    keyed.map((m) => m.id),
    plain.map((m) => m.id),
  );
});

/** Which national map of a stack draws at a place, top first (overlays left out). */
const topAt = (stack: BasemapProvider, p: LatLon) =>
  [...(stack.under ?? [])]
    .reverse()
    .map((u) => basemap(u.id))
    .find((m) => m.footprint && inShapeGrown(shape(m.footprint.shape), p, m.footprint.growKm))?.id;

/** Places along the border of two outlines: around each of a's points within 3 km of b, a grid 400 m apart. */
function* along(a: MapSource, b: MapSource) {
  const sa = a.outline!,
    sb = b.outline!,
    near = growBox(shapeBox(sb), 3);
  for (const ring of sa.rings)
    for (const [lon, lat] of ring) {
      if (lon < near.west || lon > near.east || lat < near.south || lat > near.north) continue;
      if (!inShapeGrown(sb, { lat, lon }, 3)) continue;
      for (const dy of [-1, 0, 1])
        for (const dx of [-1, 0, 1])
          yield { lat: lat + dy * 0.0036, lon: lon + (dx * 0.0036) / Math.cos((lat * Math.PI) / 180) };
    }
}

/**
 * The places where the two maps' rule holds, none if their countries don't meet: inside either country, or in a sliver
 * between the two outlines (within 1 km of both); not near a third country, where that pair's
 * rule holds (Austria and Italy, at the Reschen pass).
 */
function placesBetween(a: MapSource, b: MapSource, others: Shape[]): LatLon[] | undefined {
  const [sa, sb] = [a.outline!, b.outline!],
    places = [...along(a, b), ...along(b, a)];
  if (!places.length) return undefined;
  return places.filter(
    (p) =>
      (inShape(sa, p) || inShape(sb, p) || (inShapeGrown(sa, p, 1) && inShapeGrown(sb, p, 1))) &&
      inShapeGrown(sa, p, 3) &&
      inShapeGrown(sb, p, 3) &&
      !others.some((o) => inShapeGrown(o, p, 3)),
  );
}

test('Auto: where two national maps meet, every place gets one of them', () => {
  const autos = BASEMAPS.filter((p) => p.label === 'Auto');
  const national = (stack: BasemapProvider) =>
    [...new Set((stack.under ?? []).map((u) => basemap(u.id).map).filter((m): m is MapSource => !!m?.outline))].filter(
      (m) => m.growKm !== undefined,
    );
  let pairs = 0;
  const walked = new Map<string, LatLon[] | undefined>();
  for (const stack of autos) {
    const maps = national(stack);
    for (const [i, a] of maps.entries())
      for (const b of maps.slice(i + 1)) {
        if (a.outline!.name === b.outline!.name) continue; // Italy has two outlines, one from our tiles
        // Neither grows past its border and one stops short of it: the strip between them goes to the world map, by
        // design (basemap.at stops 100 m short of Austria, IGMI is white past Italy). Two maps that stop at
        // their borders must still cover the slivers between the outlines.
        if (Math.max(a.growKm!, b.growKm!) <= 0 && Math.min(a.growKm!, b.growKm!) < 0) continue;
        // Nor where one outline is exact and the other coarse (Austria's and Italy's): slivers are the coarse one's error,
        // and our own drawing of Italy, never cut, fills them online.
        const exact = (m: MapSource) => m.outline!.tolerance < 0.001;
        if (Math.max(a.growKm!, b.growKm!) <= 0 && exact(a) !== exact(b)) continue;
        // Also a country without a map in this stack (Italy has no photos): its border is not this pair's.
        const others = MAPS.flatMap((m) => (m.outline && m.growKm !== undefined ? [m.outline] : [])).filter(
          (o) => o.name !== a.outline!.name && o.name !== b.outline!.name,
        );
        // The places depend on the outlines only, and several maps share one: worked out once.
        const key = [a.outline!.id, b.outline!.id, ...others.map((o) => o.id)].join();
        if (!walked.has(key)) walked.set(key, placesBetween(a, b, others));
        const both = walked.get(key);
        if (!both) continue; // they don't meet
        pairs++;
        assert.ok(both.length > 50, `${stack.id}: ${both.length} places between ${a.id} and ${b.id}`);
        for (const p of both)
          assert.ok(
            topAt(stack, p),
            `${stack.id}: no national map at ${p.lat.toFixed(4)}, ${p.lon.toFixed(4)}, between ${a.id} and ${b.id}`,
          );
      }
  }
  assert.ok(pairs >= 4, `${pairs} borders walked`);
});
