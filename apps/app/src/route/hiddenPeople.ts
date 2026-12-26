// People whose shared routes the user doesn't want to see (docs/PLAN-sharing.md). A setting, so it syncs, and it works
// signed out too.
import { useSyncExternalStore } from 'react';
import type { LibraryRoute } from '@whitelark/core';
import { items } from '../store';
import { trackedSetting } from '../store/tracked';

/** `id`: the one others know them by; `tag`: as it was, to show in the list. */
export type HiddenPerson = { id: string; tag?: string };

const saved = trackedSetting<HiddenPerson[]>(items, 'hiddenPeople', (v) =>
  Array.isArray(v) ? v.filter((p) => typeof p?.id === 'string') : [],
);
let people = saved.load();
const subs = new Set<() => void>();
const became = (next: HiddenPerson[]) => {
  people = next;
  subs.forEach((f) => f());
};
saved.onElsewhere(became);
const change = (next: HiddenPerson[]) => {
  saved.save(next);
  became(next);
};

/** Tells when the list has changed; answers how to stop. */
export const onHiddenPeople = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const useHiddenPeople = () => useSyncExternalStore(onHiddenPeople, () => people);
export const hidePerson = (p: HiddenPerson) => change([...people.filter((x) => x.id !== p.id), p]);
export const showPerson = (id: string) => change(people.filter((x) => x.id !== id));
export const fromHidden = (r: LibraryRoute) => people.some((p) => p.id === r.credit.authorId);
