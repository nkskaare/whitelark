// Who is signed in, for the whole app. The address is kept on the device too, so that it shows offline; the server has
// the last word when it is asked: while Settings is open, and by sync (syncing.ts). Signed out, only the first; the number
// of hearts on a route (hearts.ts) is asked without saying who asks.
import { useSyncExternalStore } from 'react';
import { DATA_BASE } from '../data/base';
import { items } from '../store';
import { AccountError, accountClient } from './client';
import { token } from './token';

/** `served`: whether the server has accounts at all; undefined until it has been asked. */
export type Account = { served?: boolean; email?: string };

const KEY = 'whitelark.account';
export const client = accountClient(DATA_BASE, token);

const kept = (): string | undefined => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { email?: unknown } | null;
    return typeof v?.email === 'string' ? v.email : undefined;
  } catch {
    return undefined;
  }
};

let account: Account = { email: kept() };
const subs = new Set<() => void>();
function show(next: Account) {
  account = next;
  subs.forEach((f) => f());
}
function became(email?: string) {
  if (email) localStorage.setItem(KEY, JSON.stringify({ email }));
  else localStorage.removeItem(KEY);
  show({ served: true, email });
}
// Signed in or out in another tab.
addEventListener('storage', (e) => {
  if (e.key === KEY || e.key === null) show({ ...account, email: kept() });
});

export const getAccount = () => account;
export const onAccount = (f: () => void) => (subs.add(f), () => void subs.delete(f));
export const useAccount = () => useSyncExternalStore(onAccount, getAccount);
/** The server said so. What waits on the device stays, for the next sign-in. */
export const noLongerSignedIn = () => became();

/** Asks the server who is signed in. When it can't be reached, what we knew stands. */
export async function checkAccount() {
  const s = await client.session().catch(() => null);
  if (s === null) return;
  if (s === 'no accounts') show({ ...account, served: false });
  else became(s?.email);
}

/** What another answer told about the server: whether it has accounts. */
export const learnServed = (served: boolean) => {
  if (account.served !== served) show({ ...account, served });
};

export const sendCode = client.sendCode;
export const signIn = async (email: string, code: string) => became((await client.signIn(email, code)).email);
export const signOut = async () => {
  await client.signOut();
  became();
};
export const deleteAccount = async () => {
  await client.deleteAccount().catch((e) => {
    if (e instanceof AccountError && e.problem === 'out') became(); // signed out from elsewhere: show it
    throw e;
  });
  became();
  items.startOver();
};
