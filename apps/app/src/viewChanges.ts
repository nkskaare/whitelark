// What a view's changes are, apart from the screen and the storage (views.ts, useViews.ts; docs/PLAN-one-menu.md).
import { basemap } from '@whitelark/core';

/**
 * The map a view shows, now that there are two (docs/PLAN-one-menu.md, K): one saved with a single country's map gets the
 * stack it is part of, and one with a grey map the topo map with its colour taken out.
 */
export const mainMap = (id: string): { basemap: 'topo' | 'satellite'; grey: boolean } => {
  const { kind } = basemap(id);
  return { basemap: kind === 'satellite' ? 'satellite' : 'topo', grey: kind === 'grey' };
};

/** What is read of a view's state (ViewState) and of a view (SavedView): not those types, so that the tests need no map. */
type State = {
  camera?: unknown;
  options: unknown;
  terrainFilter: unknown;
  filterMix: unknown;
  routeKinds: readonly string[];
  layers: { filter: boolean };
};
type View = { id: string; name: string; builtin?: boolean; autosave?: boolean; state: State };

/** With its keys in one order, so that two equal looks read the same. */
const ordered = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(ordered)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([k, x]) => [k, ordered(x)]),
        )
      : v;

/**
 * What shows of a look. Left out: its place on the map, the option each weather button remembers, and the terrain
 * filter's rules while the filter is off.
 */
const shown = ({ camera: _c, options: _o, terrainFilter, filterMix, ...s }: State) =>
  JSON.stringify(
    ordered({ ...s, routeKinds: [...s.routeKinds].sort(), ...(s.layers.filter && { terrainFilter, filterMix }) }),
  );

/** The two show the same. */
export const sameLook = (a: State, b: State) => shown(a) === shown(b);

/** The views to pick from: the built-in ones, each as the user saved over it, then the user's own. */
export const allViews = <V extends View>(builtin: V[], saved: V[]): V[] => [
  ...builtin.map((b) => {
    const own = saved.find((v) => v.id === b.id);
    return own ? { ...own, name: b.name, builtin: true } : b;
  }),
  ...saved.filter((v) => !builtin.some((b) => b.id === v.id)),
];

/** The id of the view that isn't saved yet: what someone new starts in, like an untitled document. */
export const NEW_VIEW = 'new';

/**
 * The id of the view to start with, as there is always one: the one picked last; else the one that looks like the map does
 * now; else a new one, not saved yet.
 */
export const startView = (all: View[], picked: string | undefined, look: State): string =>
  picked === NEW_VIEW
    ? NEW_VIEW
    : ((all.find((v) => v.id === picked) ?? all.find((v) => sameLook(v.state, look)))?.id ?? NEW_VIEW);

/** "View 1", or the first number not taken. */
export function nextName(all: View[]): string {
  let n = 1;
  while (all.some((v) => v.name === `View ${n}`)) n++;
  return `View ${n}`;
}

/** `saved` with this view in it. A built-in one that is as it came isn't kept: it follows the app's own again. */
export function withView<V extends View>(builtin: V[], saved: V[], view: V): V[] {
  const original = builtin.find((b) => b.id === view.id),
    own = { ...view };
  delete own.builtin;
  if (original && !view.autosave && !view.state.camera && sameLook(original.state, view.state))
    return saved.filter((v) => v.id !== view.id);
  return saved.some((v) => v.id === view.id) ? saved.map((v) => (v.id === view.id ? own : v)) : [...saved, own];
}
