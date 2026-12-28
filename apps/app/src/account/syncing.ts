// When this device syncs: signed in, online and not in an offline pack, it does so at start, a moment after a change,
// when the app is looked at again, and every few minutes while it is open. Signed out, nothing is ever sent.
import { useEffect, useSyncExternalStore } from 'react';
import type { AccountExport, Route, SyncRefusal } from '@whitelark/core';
import { zip } from '../data/zip';
import { onPhotosEdited, photos } from '../route/photoStore';
import { items } from '../store';
import { AccountError, type Problem } from './client';
import { syncPhotos, type PhotoRefusal } from './photoSync';
import { client, getAccount, noLongerSignedIn, onAccount, signOut } from './store';
import { syncOnce } from './sync';

const AFTER_EDIT = 2000,
  AFTER_FAILURE = 60_000,
  WHILE_OPEN = 5 * 60_000;

/** `room`: the browser has no room for what came. `refused`: names of what the server won't keep, and why. */
export type Syncing = {
  busy: boolean;
  /** When both sides last had the same (ms). */
  at?: number;
  problem?: Problem | 'room';
  refused: { name: string; why: SyncRefusal }[];
  photosRefused: { name: string; why: SyncRefusal }[];
  /** The account keeps photos too. */
  photos?: boolean;
};

/** Whether the server keeps photos, once it has been asked; not asked again while the page is open when it doesn't. */
let photosKept: boolean | undefined;
const refusedPhotos = new Map<string, PhotoRefusal>();

let state: Syncing = { busy: false, at: items.server()?.at, refused: [], photosRefused: [] };
const subs = new Set<() => void>();
const show = (next: Partial<Syncing>) => {
  state = { ...state, ...next };
  subs.forEach((f) => f());
};
export const useSyncState = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => state,
  );

let allowed = false;
const may = () => allowed && !!getAccount().email;
let timer: ReturnType<typeof setTimeout> | undefined;
function syncIn(ms: number) {
  clearTimeout(timer);
  if (may()) timer = setTimeout(() => void syncNow(), ms);
}

/** One tab at a time: they share what is on the device. (No locks on a page without https: then each for itself.) */
const alone = <T>(f: () => Promise<T>, lock = 'whitelark.sync'): Promise<T> =>
  navigator.locks ? (navigator.locks.request(lock, f) as Promise<T>) : f();

export async function syncNow() {
  await alone(round);
  await syncPhotosNow();
}

/** The user's line of a route that the account has too. */
const lineOf = (id: string) =>
  items.onServer('route', id) ? (items.get('route', id) as Route | undefined)?.points : undefined;

/** After the items, and with a lock of its own: photos take their time, and a change to a route shouldn't wait for them. */
const syncPhotosNow = () => alone(photoRound, 'whitelark.photos');

async function photoRound() {
  const user = items.server()?.user;
  // When the items didn't get through, nor will these.
  if (!may() || !user || state.problem || photosKept === false) return;
  show({ busy: true });
  try {
    photosKept = await syncPhotos(photos, client.photos, { user, line: lineOf, may, refused: refusedPhotos });
    show({ photos: photosKept, photosRefused: await refusals() });
  } catch (e) {
    failed(e);
  } finally {
    show({ busy: false });
  }
}

/** By route, as a photo has no name. */
async function refusals(): Promise<Syncing['refused']> {
  const by = new Map<string, Syncing['refused'][number]>();
  for (const { id, route } of refusedPhotos.size ? await photos.all() : []) {
    const why = refusedPhotos.get(id),
      { name } = (items.get('route', route) as Route | undefined) ?? {};
    if (name && why && why !== 'later' && why !== 'deleted')
      by.set(`${route} ${why}`, { name: `Photos on ${name}`, why });
  }
  return [...by.values()];
}

/** Shows what went wrong, and answers when to try again (ms). */
function failed(e: unknown) {
  const { problem, minutes }: { problem: Syncing['problem']; minutes: number } =
    e instanceof AccountError
      ? e
      : { problem: e instanceof DOMException && e.name === 'QuotaExceededError' ? 'room' : 'failed', minutes: 0 };
  show({ problem });
  if (problem === 'out') noLongerSignedIn();
  return Math.max(AFTER_FAILURE, minutes * 60_000);
}

async function round() {
  if (!may()) return;
  clearTimeout(timer);
  show({ busy: true });
  let next = WHILE_OPEN;
  try {
    const refused = await syncOnce(items, client.sync, may);
    show({
      at: items.server()?.at,
      problem: undefined,
      refused: refused.map(({ change: { kind, id, body }, why }) => ({
        name: (kind !== 'setting' && (body as { name?: string } | undefined)?.name) || id,
        why,
      })),
    });
  } catch (e) {
    next = failed(e);
  } finally {
    show({ busy: false });
    if (document.visibilityState === 'visible') syncIn(next);
  }
}

/** Runs sync while `on`: online, and no offline pack open. */
export function useSyncing(on: boolean) {
  useEffect(() => {
    allowed = on;
    syncIn(0);
    // Looked at again: get what is new. Put away: send what waits, if there is time.
    const looked = () => {
      if (document.visibilityState === 'visible' || items.changes().length) syncIn(0);
    };
    let email = getAccount().email;
    const stop = [
      items.onEdited(() => syncIn(AFTER_EDIT)),
      onPhotosEdited(() => photosKept !== false && syncIn(AFTER_EDIT)),
      onAccount(() => {
        const now = getAccount().email;
        if (now !== email) {
          email = now;
          refusedPhotos.clear();
          show({ problem: undefined, refused: [], photosRefused: [] });
          syncIn(0);
        }
      }),
    ];
    document.addEventListener('visibilitychange', looked);
    return () => {
      allowed = false;
      clearTimeout(timer);
      stop.forEach((f) => f());
      document.removeEventListener('visibilitychange', looked);
    };
  }, [on]);
}

/** A file with everything the account holds, with what waits here sent first. With photos it is a zip file. */
export async function everything(): Promise<{ name: string; data: Blob }> {
  await syncNow();
  try {
    const all = await client.everything(),
      name = `whitelark-account-${all.made.slice(0, 10)}`,
      data = new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' });
    if (!all.photos?.length) return { name: `${name}.json`, data };
    const files = [{ name: 'account.json', data }, ...(await picturesOf(all))];
    return { name: `${name}.zip`, data: await zip(files) };
  } catch (e) {
    if (e instanceof AccountError && e.problem === 'out') noLongerSignedIn();
    throw e;
  }
}

/** Named by the photo's id in account.json. From this device where it has them, as they are the same. */
async function picturesOf({ photos: all }: AccountExport) {
  const here = new Map((await photos.all()).map((p) => [p.id, p]));
  const files: { name: string; data: Blob }[] = [];
  for (const { id } of all)
    for (const size of ['large', 'small'] as const) {
      const ours = here.get(id);
      // None: a refused one, which the server shows to nobody.
      const data = ours?.there ? ours[size] : await client.photos.picture(id, size);
      if (data) files.push({ name: `photos/${id}-${size}.jpg`, data });
    }
  return files;
}

/** Signs out. `remove`: takes the routes and views off this device, but only once the account has them all. Hearts always go: they are the account's. */
export async function leave(remove: boolean) {
  await syncNow();
  if (remove) {
    if (state.problem && state.problem !== 'out')
      throw new AccountError(state.problem === 'room' ? 'failed' : state.problem);
  }
  await alone(async () => {
    if (remove && items.changes().some((c) => c.kind !== 'setting')) throw new AccountError('unsent');
    // Those the account won't have are said before (AccountSettings); one that is only late must not be lost.
    if (
      remove &&
      photosKept &&
      (await photos.all()).some((p) => !p.there && lineOf(p.route) && !refusedPhotos.has(p.id))
    )
      throw new AccountError('unsent');
    await signOut();
    items.takeOff(remove ? ['route', 'view', 'heart'] : ['heart']);
  });
}
