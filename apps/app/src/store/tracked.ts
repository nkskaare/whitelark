// The app holds its routes and views as whole lists, and a setting as one value. These save only what changed since
// this page last read or wrote it, so that an unchanged item is never sent, and another tab's new one isn't undone.
import type { ItemStore, Kind } from './items';
import type { SettingId } from './localItems';

/** `complete` fills in what an older version of the app didn't save; that alone is not a change. */
export function trackedList<T extends { id: string }>(
  items: ItemStore,
  kind: Exclude<Kind, 'setting'>,
  complete: (saved: T) => T,
) {
  let last = new Map<string, string>();
  const remember = (list: T[]) => (last = new Map(list.map((x) => [x.id, JSON.stringify(x)])));
  const load = () => {
    const list = items.list(kind).map((i) => complete(i.body as T));
    remember(list);
    return list;
  };
  return {
    load,
    save(list: T[]) {
      const before = last;
      remember(list);
      for (const x of list) if (before.get(x.id) !== last.get(x.id)) items.put(kind, x.id, x);
      for (const id of before.keys()) if (!last.has(id)) items.remove(kind, id);
      items.arrange(
        kind,
        list.map((x) => x.id),
      );
    },
    /** Calls `f` with the list when another tab or sync changed it. */
    onElsewhere: (f: (list: T[]) => void) => items.onElsewhere(kind, () => f(load())),
  };
}

/** `read` makes sense of what is saved (undefined: nothing). `old`: where the setting was kept before, moved over once. */
export function trackedSetting<T>(
  items: ItemStore,
  id: SettingId,
  read: (saved: unknown) => T,
  old?: () => T | undefined,
) {
  let last: string | undefined;
  const load = () => {
    let saved = items.get('setting', id);
    if (saved === undefined) {
      saved = old?.();
      if (saved !== undefined) items.put('setting', id, saved);
    }
    const value = read(saved);
    last = JSON.stringify(value);
    return value;
  };
  return {
    load,
    save(value: T) {
      const next = JSON.stringify(value);
      if (next === last) return;
      last = next;
      items.put('setting', id, value);
    },
    /** Calls `f` with the value when sync changed it. */
    onElsewhere: (f: (value: T) => void) =>
      items.onElsewhere('setting', () => {
        const before = last,
          value = load();
        if (last !== before) f(value);
      }),
  };
}
