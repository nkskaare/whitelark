// Who is signed in, for the whole app. The address, tag and avatar are kept on the device too, so that they show offline; the server has
// the last word when it is asked: while Settings is open, and by sync (syncing.ts). Signed out, only the first; the number
// of hearts on a route (hearts.ts) is asked without saying who asks.
import { useSyncExternalStore } from 'react';
import { isAvatar, type Profile, type ProfileChange } from '@whitelark/core';
import { DATA_BASE } from '../data/base';
import { log } from '../log/log';
import { photosStartOver } from '../route/photoStore';
import { items } from '../store';
import { AccountError, accountClient } from './client';
import { token } from './token';

/** `served`: whether the server has accounts at all; undefined until it has been asked. */
export type Account = { served?: boolean; email?: string; profile?: Profile };

const KEY = 'whitelark.account';
export const client = accountClient(DATA_BASE, token);

const kept = (): Pick<Account, 'email' | 'profile'> => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { email?: unknown; profile?: Partial<Profile> } | null;
    if (typeof v?.email !== 'string') return {};
    const { tag, avatar } = v.profile ?? {};
    return {
      email: v.email,
      profile: { tag: typeof tag === 'string' ? tag : undefined, avatar: isAvatar(avatar) ? avatar : undefined },
    };
  } catch {
    return {};
  }
};

let account: Account = kept();
const subs = new Set<() => void>();
function show(next: Account) {
  account = next;
  subs.forEach((f) => f());
}
function became(email?: string, profile = email === account.email ? account.profile : undefined) {
  if (email) localStorage.setItem(KEY, JSON.stringify({ email, profile }));
  else localStorage.removeItem(KEY);
  show({ served: true, email, profile });
}
// Signed in or out in another tab.
addEventListener('storage', (e) => {
  if (e.key === KEY || e.key === null) show({ served: account.served, ...kept() });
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

/** Changes the tag or avatar; without a change, only asks for them, as another device may have. */
export async function changeProfile(change?: ProfileChange) {
  const { email } = account;
  try {
    const profile = await client.profile(change);
    if (email && account.email === email) became(email, profile);
  } catch (e) {
    if (e instanceof AccountError && e.problem === 'out') noLongerSignedIn();
    throw e;
  }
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
  await photosStartOver().catch((err) => log.error('the photos still count as in the account', { err }));
};
