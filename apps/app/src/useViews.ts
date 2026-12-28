// The views and the one picked: its unsaved edits, saving, and autosave (docs/PLAN-one-menu.md, D to J).
import { useEffect, useRef, useState } from 'react';
import { allViews, NEW_VIEW, nextName, sameLook, startView, withView } from './viewChanges';
import {
  BUILTIN_VIEWS,
  loadViewEdits,
  loadViews,
  newView,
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
    return { ...e, picked: startView(allViews(BUILTIN_VIEWS, saved), e.picked, look) };
  });
  // The new one first, until it is saved or discarded.
  const hasNew = picked === NEW_VIEW || NEW_VIEW in drafts;
  const all = [...(hasNew ? [newView(saved)] : []), ...allViews(BUILTIN_VIEWS, saved)],
    // Always one: a view deleted elsewhere gives way to the first, below.
    view = all.find((v) => v.id === picked) ?? all[0],
    isNew = view.id === NEW_VIEW,
    edited = !sameLook(view.state, look);
  /** The drafts to leave behind when another view shows: this one's edits, and a new one whether edited or not. */
  const left = () => ((edited || isNew) && !view.autosave ? { ...drafts, [view.id]: look } : drafts);
  const put = (v: SavedView) => setSaved((list) => withView(BUILTIN_VIEWS, list, v));
  /** Saves the picked view so. The new one becomes one of the user's, as it looks now. */
  const keep = (change: Partial<SavedView>, v = isNew ? asNow(view) : view) => {
    if (!isNew) return put({ ...v, ...change });
    const id = crypto.randomUUID();
    put({ ...v, ...change, id });
    setEdits({ picked: id, drafts });
  };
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
  const now = useRef({ view, isNew, edited, drafts, show });
  now.current = { view, isNew, edited, drafts, show };
  useEffect(
    () =>
      onViewsElsewhere((list) => {
        const { view, isNew, edited, drafts, show } = now.current,
          there = allViews(BUILTIN_VIEWS, list),
          next = there.find((v) => v.id === view.id);
        setSaved(list);
        if (isNew) return;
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
    /** The picked view isn't saved yet: anything saved about it saves it. */
    isNew,
    /** This view has changes that aren't saved. */
    unsaved: (id: string) => (id === view.id ? isNew || (edited && !view.autosave) : id in drafts),
    /** Shows a view with the edits it was left with. The one left keeps its own. */
    pick(v: SavedView) {
      if (v.id === view.id) return v.state.camera && onCamera(v.state.camera, v.id);
      if (view.autosave && edited) put(asNow(view));
      setEdits({
        picked: v.id,
        drafts: without(left(), v.id),
      });
      show(drafts[v.id] ?? v.state);
      if (v.state.camera) onCamera(v.state.camera, v.id);
    },
    save: () => keep({}, asNow(view)),
    nextName: nextName(all),
    saveAs(name: string) {
      const id = crypto.randomUUID();
      put({ id, name, state: look });
      setEdits({ picked: id, drafts });
    },
    undo: () => show(view.state),
    /** What is changed meanwhile is saved with it, when it is turned on. */
    setAutosave(on: boolean) {
      keep({ autosave: on || undefined }, on ? asNow(view) : undefined);
    },
    rename: (name: string) => keep({ name }),
    /** The view goes to where the map is now each time it is picked; or, off, leaves the map where it is. */
    setPlace: (on: boolean) => keep({ state: { ...(isNew ? look : view.state), camera: on ? place() : undefined } }),
    /** Deletes one of the user's own (or discards the new one), and the one before it shows; a built-in one goes back to how it came. */
    remove() {
      setSaved((list) => list.filter((v) => v.id !== view.id));
      const original = BUILTIN_VIEWS.find((b) => b.id === view.id);
      if (original) return show(original.state);
      const i = all.indexOf(view),
        next = all[i - 1] ?? all[i + 1];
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
