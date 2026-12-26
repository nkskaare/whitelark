// What a user makes in the app, as items: routes, saved views and settings (docs/PLAN-accounts.md). The app reads and
// writes them only through this port; where they are kept is the implementation's business (localItems.ts).

import type { SyncAnswer, SyncChange, SyncKind, SyncRefusal } from '@whitelark/core';

export type Kind = SyncKind;
/** The kinds kept as lists. */
export type ListKind = Exclude<Kind, 'setting'>;
export type Item = { id: string; body: unknown };

/** One item to send. `edit`: which edit this is, so that one made while sending isn't taken for sent. */
export type Change = SyncChange & { edit: number };

export interface ItemStore {
  /** The items of a kind, in the user's order. */
  list(kind: Kind): Item[];
  get(kind: Kind, id: string): unknown;
  /** Saves an item; a new one goes last. */
  put(kind: Kind, id: string, body: unknown): void;
  remove(kind: Kind, id: string): void;
  /** Puts the items in this order; those not named keep theirs, last. The order isn't synced. */
  arrange(kind: Kind, ids: string[]): void;
  /** Calls `f` when items change from outside this page's own writes: another tab, or sync. */
  onElsewhere(kind: Kind, f: () => void): () => void;
}

/** Where this device is with the server: whose items these are, the last version seen, and when that was (ms). */
export type Server = { user: string; seen: number; at?: number };

/** What sync needs besides: the changes that wait, and putting in what the server has. */
export interface SyncedItems extends ItemStore {
  /** Everything the server doesn't have yet, items from before there was sync included. */
  changes(): Change[];
  /** Calls `f` after each change made in this page. */
  onEdited(f: () => void): () => void;
  /**
   * Puts in what the server answered to these changes, and what others changed. A route changed in both places is
   * kept twice, ours as a copy. An edit made since the changes were sent still waits. Answers what was refused.
   */
  apply(sent: Change[], answer: SyncAnswer): { change: Change; why: SyncRefusal }[];
  /** None before the first sync. */
  server(): Server | undefined;
  /** Another account, or none: items stay, as if never sent, and the account's settings go before ours. Hearts go. */
  startOver(user?: string): void;
  /** Takes these off this device only: nothing is deleted on the server. */
  takeOff(kinds: ListKind[]): void;
  /** Whether the server has this item, as far as this device knows. */
  onServer(kind: Kind, id: string): boolean;
}
