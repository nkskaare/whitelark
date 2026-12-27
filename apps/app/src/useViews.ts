// The views and the one picked: its unsaved edits, saving, and autosave (docs/PLAN-one-menu.md, D to J).
import { useEffect, useRef, useState } from 'react';
import { allViews, sameLook, startView, withView } from './viewChanges';
import {
  BUILTIN_VIEWS,
  loadViewEdits,
  loadViews,
  onViewsElsewhere,
  saveViewEdits,
  saveViews,
  type SavedView,
  type ViewState,
} from './views';
import type { Camera } from './map/MapView';

/** Autosave waits until the changes pause: a slider being dragged is saved once. */
const PAUSE = 500;

const without = <T>(all: Record<string, T>, id: string | undefined) =>
  Object.fromEntries(Object.entries(all).filter(([k]) => k !== id));

export function useViews({
  look,
  onLook,
  onCamera,
  place,
}: {
  look: ViewState;
  onLook: (s: ViewState) => void;
  /** Moves the map to a view's own place. */
  onCamera: (c: Camera, viewId: string) => void;
  /** Where the map is now. */
  place: () => Camera | undefined;
}) {
  const [saved, setSaved] = useState<SavedView[]>(loadViews);
  // The picked view, and the unsaved edits of the others: the picked one's are the look itself.
  const [{ picked, drafts }, setEdits] = useState(() => {
    const e = loadViewEdits();
    return { ...e, picked: startView(allViews(BUILTIN_VIEWS, saved), e.picked, look).id };
  });
  const all = allViews(BUILTIN_VIEWS, saved),
    // Always one: a view deleted elsewhere gives way to the first, below.
    view = all.find((v) => v.id === picked) ?? all[0],
    edited = !sameLook(view.state, look);
  const put = (v: SavedView) => setSaved((list) => withView(BUILTIN_VIEWS, list, v));
  const show = ({ camera: _, ...s }: ViewState) => onLook(s);
  /** The view as it looks now, at the place it already had. */
  const asNow = (v: SavedView): SavedView => ({ ...v, state: { ...look, camera: v.state.camera } });

  useEffect(() => saveViews(saved), [saved]);
  useEffect(() => saveViewEdits({ picked, drafts }), [picked, drafts]);

  const autosaving = !!view.autosave && edited;
  useEffect(() => {
    if (!autosaving) return;
    const t = setTimeout(() => put(asNow(view)), PAUSE);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autosaving, look, saved]);

  // Changed in another tab or on another device: the picked view follows, unless it has edits here.
  const now = useRef({ view, edited, drafts, show });
  now.current = { view, edited, drafts, show };
  useEffect(
    () =>
      onViewsElsewhere((list) => {
        const { view, edited, drafts, show } = now.current,
          there = allViews(BUILTIN_VIEWS, list),
          next = there.find((v) => v.id === view.id);
        setSaved(list);
        if (!next) {
          setEdits({ picked: there[0].id, drafts: without(drafts, there[0].id) });
          show(drafts[there[0].id] ?? there[0].state);
        } else if (!edited && !sameLook(next.state, view.state)) show(next.state);
      }),
    [],
  );

  return {
    all,
    view,
    edited,
    /** This view has changes that aren't saved. */
    unsaved: (id: string) => (id === view.id ? edited && !view.autosave : id in drafts),
    /** Shows a view with the edits it was left with. The one left keeps its own. */
    pick(v: SavedView) {
      if (v.id === view.id) return v.state.camera && onCamera(v.state.camera, v.id);
      if (view.autosave && edited) put(asNow(view));
      setEdits({
        picked: v.id,
        drafts: without(edited && !view.autosave ? { ...drafts, [view.id]: look } : drafts, v.id),
      });
      show(drafts[v.id] ?? v.state);
      if (v.state.camera) onCamera(v.state.camera, v.id);
    },
    save: () => put(asNow(view)),
    saveAs(name: string) {
      const id = crypto.randomUUID();
      put({ id, name, state: look });
      setEdits({ picked: id, drafts });
    },
    undo: () => show(view.state),
    /** What is changed meanwhile is saved with it, when it is turned on. */
    setAutosave(on: boolean) {
      put({ ...(on ? asNow(view) : view), autosave: on || undefined });
    },
    rename: (name: string) => put({ ...view, name }),
    /** The view goes to where the map is now each time it is picked; or, off, leaves the map where it is. */
    setPlace: (on: boolean) => put({ ...view, state: { ...view.state, camera: on ? place() : undefined } }),
    /** Deletes one of the user's own, and the one before it shows; a built-in one goes back to how it came. */
    remove() {
      setSaved((list) => list.filter((v) => v.id !== view.id));
      const original = BUILTIN_VIEWS.find((b) => b.id === view.id);
      if (original) return show(original.state);
      const next = all[all.indexOf(view) - 1];
      setEdits({ picked: next.id, drafts: without(drafts, next.id) });
      show(drafts[next.id] ?? next.state);
    },
    /** A built-in view that is not as it came. */
    changed: !!view.builtin && saved.some((v) => v.id === view.id),
    own: saved,
    add: (list: SavedView[]) => setSaved((s) => [...s, ...list]),
  };
}
export type Views = ReturnType<typeof useViews>;
