// When this device syncs: signed in, online and not in an offline pack, it does so at start, a moment after a change,
// when the app is looked at again, and every few minutes while it is open. Signed out, nothing is ever sent.
import { useEffect, useSyncExternalStore } from 'react';
import type { SyncRefusal } from '@whitelark/core';
import { items } from '../store';
import { AccountError, type Problem } from './client';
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
};

let state: Syncing = { busy: false, at: items.server()?.at, refused: [] };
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
const alone = <T>(f: () => Promise<T>): Promise<T> =>
  navigator.locks ? (navigator.locks.request('whitelark.sync', f) as Promise<T>) : f();

export const syncNow = () => alone(round);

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
    const { problem, minutes }: { problem: Syncing['problem']; minutes: number } =
      e instanceof AccountError
        ? e
        : { problem: e instanceof DOMException && e.name === 'QuotaExceededError' ? 'room' : 'failed', minutes: 0 };
    show({ problem });
    if (problem === 'out') noLongerSignedIn();
    next = Math.max(AFTER_FAILURE, minutes * 60_000);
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
      onAccount(() => {
        const now = getAccount().email;
        if (now !== email) {
          email = now;
          show({ problem: undefined, refused: [] });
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

/** Everything the account holds, with what waits here sent first. */
export async function everything() {
  await syncNow();
  return client.everything().catch((e) => {
    if (e instanceof AccountError && e.problem === 'out') noLongerSignedIn();
    throw e;
  });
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
    await signOut();
    items.takeOff(remove ? ['route', 'view', 'heart'] : ['heart']);
  });
}
