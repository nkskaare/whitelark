// The picker's entries (BasemapProvider, basemaps.ts) made from the maps (index.ts): each map's editions, a grey for a
// national map without one, its overlays drawn in Auto, and an Auto stack per kind that two or more maps have. Coverage,
// bounds, footprints and `fills` come from the map's outline; the order of the stacks from the registry's.
import type { BasemapKind, BasemapProvider } from '../basemaps';
import type { BBox } from '../domain';
import { growBox, shapeBox } from '../shapes';
import { fromOurApi } from '../tileSources';
import type { Desaturated, MapSource, Overlay, Variant } from './types';

const WORLD: BBox = { south: -85, west: -180, north: 85, east: 180 };
const KINDS: BasemapKind[] = ['topo', 'grey', 'satellite', 'winter'];
/** Each kind's world map calmed under the national maps (−1 grey … 0 as drawn). */
const BASE_SATURATION: Record<BasemapKind, number> = { topo: -0.5, grey: -1, winter: -0.5, satellite: 0 };
const SUFFIX: Record<BasemapKind, string> = { topo: '', grey: '-grey', satellite: '-ortho', winter: '-winter' };
const WORD: Record<BasemapKind, string> = { topo: '', grey: ' grey', satellite: ' orthophoto', winter: ' winter' };

type Under = NonNullable<BasemapProvider['under']>[number];

const isDesaturated = (v: Variant | Desaturated | undefined): v is Desaturated => !!v && 'desaturate' in v;
/** A map's edition of a kind with tiles of its own. */
const variant = (m: MapSource, k: BasemapKind): Variant | undefined => {
  const v = m.variants[k];
  return isDesaturated(v) ? undefined : v;
};
/** Its grey drawn from its topo: said so, or a national map with a topo and no grey. */
const desaturates = (m: MapSource): Desaturated | undefined =>
  isDesaturated(m.variants.grey)
    ? m.variants.grey
    : !m.variants.grey && m.variants.topo && m.outline
      ? { desaturate: true }
      : undefined;
/** The edition that carries the map's own id: its topo, else the first it has. */
const mainKind = (m: MapSource) => (['topo', 'satellite', 'grey', 'winter'] as const).find((k) => m.variants[k])!;

export const variantId = (m: MapSource, k: BasemapKind) => (k === mainKind(m) ? m.id : `${m.id}${SUFFIX[k]}`);
const overlayId = (m: MapSource, o: Overlay) => `${m.id}-${o.id}`;

/** Where the map has data, and where its tiles are asked for: its outline's box (grown with the map). */
function boxes(m: MapSource): { coverage: BBox[]; bounds?: BBox } {
  if (!m.outline) return { coverage: [WORLD] };
  const box = growBox(shapeBox(m.outline), Math.max(0, m.growKm ?? 0));
  return { coverage: [box], bounds: box };
}

/** The overlays a map draws over its part of an Auto stack. */
const autoOverlays = (m: MapSource): Overlay[] => (variant(m, 'topo')?.over ?? []).filter((o) => o.inAuto);

/** A map as one layer of a stack of kind `k`: its own edition, or its topo greyed. */
function layerOf(m: MapSource, k: BasemapKind): Under[] {
  const own = variant(m, k),
    base = m.baseFor?.includes(k);
  if (own) return [{ id: variantId(m, k), ...(base && BASE_SATURATION[k] && { saturation: BASE_SATURATION[k] }) }];
  // A world map without this edition: its topo, calmed (OpenTopoMap under the grey and the winter maps).
  if (base && m.variants.topo) return [{ id: m.id, saturation: BASE_SATURATION[k] }];
  if (k === 'grey' && desaturates(m) && m.variants.topo) return [{ id: m.id, saturation: -1 }];
  return [];
}

/** A map's layers in an Auto stack of kind `k`: itself, then its overlays over it. */
function stackPart(m: MapSource, k: BasemapKind): Under[] {
  const own = layerOf(m, k);
  if (!own.length) return [];
  const over = k === 'topo' || k === 'grey' ? autoOverlays(m) : (variant(m, k)?.over ?? []).filter((o) => o.inAuto);
  return [...own, ...over.map((o) => ({ id: overlayId(m, o) }))];
}

export function deriveBasemaps(maps: MapSource[]): BasemapProvider[] {
  const byId = new Map(maps.map((m) => [m.id, m]));
  const baseOf = (k: BasemapKind) => maps.find((m) => m.baseFor?.includes(k));
  /** Under a map picked by name: its kind's world map, then the maps of its country it names. */
  const underByName = (m: MapSource, k: BasemapKind): Under[] | undefined => {
    if (m.baseFor) return undefined;
    const base = baseOf(k);
    const local = (m.under ?? []).flatMap((id) => {
      const u = byId.get(id);
      if (!u) throw new Error(`${m.id}: no map called ${id} to go under it`);
      return layerOf(u, k);
    });
    const out = [...(base ? layerOf(base, k) : []), ...local];
    return out.length ? out : undefined;
  };
  const footprint = (m: MapSource, v?: Variant) =>
    m.outline && m.growKm !== undefined && v?.cut !== false ? { shape: m.outline.id, growKm: m.growKm } : undefined;

  const singles: BasemapProvider[] = [];
  for (const m of maps) {
    const { coverage, bounds } = boxes(m);
    for (const k of KINDS) {
      const v = variant(m, k);
      if (v) {
        singles.push({
          id: variantId(m, k),
          name: v.name ?? (k === mainKind(m) ? m.name : `${m.name}${WORD[k]}`),
          label: m.name,
          kind: k,
          coverage,
          ...(bounds && { bounds }),
          tiles: v.tiles,
          ...(v.packTiles && { packTiles: v.packTiles }),
          attribution: v.attribution ?? m.attribution,
          hillshade: k !== 'satellite' && (v.hillshade ?? m.hillshade),
          packable: v.packable ?? m.terms.packable,
          ...(v.packKb && { packKb: v.packKb }),
          ...(m.outline && !fromOurApi(v.tiles) && { fills: m.outline.id }),
          ...(footprint(m, v) && { footprint: footprint(m, v) }),
          ...(underByName(m, k) && { under: underByName(m, k) }),
          ...(v.over?.length && { over: v.over.map((o) => ({ name: o.name, tiles: o.tiles })) }),
          note: v.note ?? (k === mainKind(m) ? m.note : `${m.note}, ${k === 'grey' ? 'greyscale' : k}`),
          map: m,
        });
        // Its overlays drawn in Auto: layers of their own there, kept to the map's footprint, never filling.
        for (const o of v.over ?? [])
          if (o.inAuto)
            singles.push({
              id: overlayId(m, o),
              name: `${m.name} ${o.name.toLowerCase()}`,
              label: m.name,
              kind: k,
              coverage,
              ...(bounds && { bounds }),
              tiles: o.tiles,
              ...(footprint(m, v) && { footprint: footprint(m, v) }),
              attribution: o.attribution ?? m.attribution,
              hillshade: false,
              packable: v.packable ?? m.terms.packable,
              layerOnly: true,
              map: m,
            });
      } else if (k === 'grey' && desaturates(m)) {
        // A grey without tiles of its own: its topo at saturation −1, over the world map's grey.
        const d = desaturates(m)!;
        singles.push({
          id: variantId(m, 'grey'),
          name: `${m.name} grey`,
          label: m.name,
          kind: 'grey',
          coverage,
          attribution: m.attribution,
          hillshade: variant(m, 'topo')?.hillshade ?? m.hillshade,
          packable: variant(m, 'topo')?.packable ?? m.terms.packable,
          under: [...(underByName(m, 'grey') ?? []), ...stackPart(m, 'grey')],
          note: d.note ?? `${m.note}, greyscale`,
          map: m,
        });
      }
    }
  }

  // An Auto stack for each kind two or more maps have, bottom first: the world map, then the national maps in the
  // registry's order turned over, so the first is on top.
  const autos: BasemapProvider[] = [];
  for (const k of KINDS) {
    const base = baseOf(k);
    const national = maps.filter((m) => m.outline && stackPart(m, k).length);
    if (!base || national.length < 2) continue;
    const imagery = k === 'satellite';
    const countries = new Map<string, string[]>();
    for (const m of national) countries.set(m.outline!.name, [...(countries.get(m.outline!.name) ?? []), m.name]);
    const which = [...countries].map(([country, names]) => `${names.join(' and ')} in ${country}`).join(', ');
    autos.push({
      id: k,
      name: { topo: 'Topo', grey: 'Topo grey', satellite: 'Satellite', winter: 'Winter' }[k],
      label: 'Auto',
      kind: k,
      coverage: [WORLD],
      attribution: `Each country's own ${imagery ? 'imagery' : 'map'}, ${base.name} elsewhere`,
      hillshade: !imagery,
      packable: true,
      under: [...layerOf(base, k), ...[...national].reverse().flatMap((m) => stackPart(m, k))],
      note: `${k === 'grey' ? 'Greyscale: weather colours stand out. ' : ''}The national ${imagery ? 'imagery' : 'map'} where there is one: ${which}; ${base.name} elsewhere`,
    });
  }
  return [...autos, ...singles];
}
