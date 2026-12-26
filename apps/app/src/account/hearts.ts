// Hearts on ready-made routes (docs/PLAN-accounts.md): the signed-in user's own, kept on the device and synced, and how
// many a route has from everyone.
import { useSyncExternalStore } from 'react';
import { queryOptions, skipToken, useQuery } from '@tanstack/react-query';
import type { Heart } from '@whitelark/core';
import { items } from '../store';
import { client, getAccount, learnServed, useAccount } from './store';

const read = () => items.list('heart').map((i) => i.body as Heart);
let hearts = read();
const subs = new Set<() => void>();
const changed = () => {
  hearts = read();
  subs.forEach((f) => f());
};
items.onElsewhere('heart', changed);
const NONE: Heart[] = [];

/** The user's own; none when signed out. */
export function useHearts(): Heart[] {
  const mine = useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => hearts,
  );
  return useAccount().email ? mine : NONE;
}

/** Gives a heart, or takes it back. Works offline: it goes up later. */
export function toggleHeart(h: Heart) {
  if (!getAccount().email) return;
  if (items.get('heart', h.id)) items.remove('heart', h.id);
  else items.put('heart', h.id, h);
  changed();
}

/** `counted`: whether the number has the user's own heart in it. So another account asks again. */
const countQuery = (id: string | undefined, email: string | undefined, ask: boolean) =>
  queryOptions({
    queryKey: ['hearts', id, email],
    queryFn:
      id && ask
        ? async () => {
            const counted = items.onServer('heart', id);
            const n = await client.hearts(id);
            learnServed(n !== 'no accounts');
            return n === 'no accounts' ? null : { n, counted };
          }
        : skipToken,
    staleTime: 0,
    gcTime: 60_000,
    retry: false,
  });

/** The heart of one route: the user's own, and the total where it could be asked. Undefined: no hearts here. */
export function useHeart(id: string | undefined, online: boolean) {
  const account = useAccount(),
    on = useHearts().some((h) => h.id === id);
  const { data } = useQuery(countQuery(id, account.email, online && account.served !== false));
  if (!id || !(account.served || account.email)) return undefined;
  const total = data ? Math.max(0, data.n - (data.counted ? 1 : 0)) + (on ? 1 : 0) : undefined;
  return { on, total, signedIn: !!account.email };
}
