// What a device and the accounts service say to each other to sync (docs/PLAN-accounts.md, "Sync"): the messages, and
// what an item must be to be kept. Used by both sides.

import type { LatLon } from './domain';
import type { Profile } from './profile';
import type { Report } from './report';
import type { StoredPhoto } from './routePhotos';
import type { SharedRoute } from './sharedRoute';
import type { LibraryRoute, RouteCredit, RouteMeta } from './routeLibrary';

export type SyncKind = 'route' | 'view' | 'heart' | 'setting';

/** A heart on a ready-made route: what it takes to list it and open it again. Its id is the route's (LibraryRoute). */
export type Heart = {
  id: string;
  name?: string;
  /** On the route, to move the map there. */
  at?: LatLon;
  meta: Pick<RouteMeta, 'activities' | 'grade'>;
  credit: RouteCredit;
};

/** The id of the ready-made route with this credit; undefined when its source gave none. */
export const libraryId = (c?: RouteCredit) => (c?.sourceId ? `${c.source}:${c.sourceId}` : undefined);

/** A hearted route, to open as one tapped on the map: its line is still to be asked for. */
export const heartedRoute = (h: Heart): LibraryRoute => ({ ...h, lines: [], partial: true });

/** One item to send: its body, or that it was deleted. */
export type SyncChange = {
  kind: SyncKind;
  id: string;
  /** Absent when deleted. */
  body?: unknown;
  deleted: boolean;
  /** The server's version it was made from; 0: none known. */
  rev: number;
  /** When it was edited (ms); 0: not known, from before there was sync, or a setting from before signing in here. */
  at: number;
};

/** An item as the server has it. `rev` goes up by one with each change to an account's items. */
export type SyncItem = { kind: SyncKind; id: string; rev: number; body?: unknown; deleted: boolean };

export type SyncRequest = {
  /** The account the device last synced with ('': none). When another one asks, nothing is written: it must start over. */
  user: string;
  /** The last `rev` the device has seen. */
  since: number;
  changes: SyncChange[];
};

/** Why an item isn't kept: not what it should be, too large, or the account is full. */
export type SyncRefusal = 'invalid' | 'large' | 'full';

/** What became of one change: kept as version `rev`, given way to the server's newer one, or refused. */
export type SyncResult = { rev: number } | { newer: SyncItem } | { refused: SyncRefusal };

export type SyncAnswer = {
  user: string;
  /** One for each change, in their order. */
  results: SyncResult[];
  /** What others changed after `since`, oldest first. */
  items: SyncItem[];
  /** Ask from here next time. */
  seen: number;
  /** There is more after `seen`. */
  more: boolean;
};

export const SYNC_LIMITS = {
  /** Characters in an id: some ready-made routes are known by their name. */
  id: 300,
  /** Characters of JSON in one item: a recorded track of about 15 000 points. */
  item: 600_000,
  heart: 5000,
  /** Characters of JSON in one request, and about that in one answer. */
  request: 2_000_000,
  /** Changes in one request. */
  changes: 50,
  /** Items an account can have, and their size together: about what a browser lets the app keep on a device. */
  items: 2000,
  total: 5_000_000,
} as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Whether this can be kept: the parts every version of the app needs in order to show it. Fields we don't know are fine,
 * and so is a setting we don't know: a newer app may have sent them.
 */
export function isSyncBody(kind: SyncKind, id: string, body: unknown): boolean {
  if (kind === 'setting') return /^[a-z][A-Za-z0-9-]{0,39}$/.test(id) && body !== undefined && body !== null;
  if (!isObject(body) || body.id !== id) return false;
  if (kind === 'heart')
    return (
      isObject(body.credit) &&
      typeof body.credit.source === 'string' &&
      id === `${body.credit.source}:${body.credit.sourceId}` &&
      isObject(body.meta) &&
      Array.isArray(body.meta.activities) &&
      (body.name === undefined || typeof body.name === 'string')
    );
  if (typeof body.name !== 'string') return false;
  if (kind === 'view') return isObject(body.state);
  return Array.isArray(body.points) && body.points.every((p) => isObject(p) && isNumber(p.lat) && isNumber(p.lon));
}

/** The most characters of JSON an item of this kind may have. */
export const itemLimit = (kind: SyncKind) => (kind === 'heart' ? SYNC_LIMITS.heart : SYNC_LIMITS.item);

/** Everything the server keeps about an account, for "Download my data". Times are ISO 8601. */
export type AccountExport = {
  app: 'whitelark';
  kind: 'account';
  version: 1;
  made: string;
  email: string;
  /** When the account was made. */
  since: string;
  /** The tag and avatar, when picked. */
  profile: Profile;
  /** Each device signed in: since when, when it was last renewed, and until when. */
  signedIn: { since: string; renewed: string; until: string }[];
  /** Routes shared with others. */
  shared: SharedRoute[];
  /** Those hidden or taken down, and whether a moderator stopped the sharing. */
  sharing: { strikes: number; stopped: boolean };
  /** What this account reported. */
  reports: (Report & { at: string })[];
  /** What is known of the photos on their routes; the pictures are asked for one by one. */
  photos: StoredPhoto[];
  routes: ExportedItem[];
  views: ExportedItem[];
  hearts: ExportedItem[];
  settings: ExportedItem[];
  /** What is left of deleted ones, so that no old device brings them back. */
  deleted: { kind: SyncKind | 'photo'; id: string; changed?: string }[];
};
/** `changed`: when, by the clock of the device it was done on; absent for a setting from before the account. */
export type ExportedItem = { id: string; changed?: string; value: unknown };

const KINDS: readonly unknown[] = ['route', 'view', 'heart', 'setting'] satisfies SyncKind[];

/** A request as it came over the network, or undefined when it isn't one. The bodies are checked one by one, later. */
export function readSyncRequest(v: unknown): SyncRequest | undefined {
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
  if (!isObject(v) || !count(v.since) || !Array.isArray(v.changes) || v.changes.length > SYNC_LIMITS.changes) return;
  if (typeof v.user !== 'string') return;
  const seen = new Set<string>();
  for (const c of v.changes) {
    if (!isObject(c) || !KINDS.includes(c.kind) || typeof c.id !== 'string' || !c.id || c.id.length > SYNC_LIMITS.id)
      return;
    if (typeof c.deleted !== 'boolean' || !count(c.rev) || !count(c.at)) return;
    const key = `${c.kind}/${c.id}`;
    if (seen.has(key)) return;
    seen.add(key);
  }
  return v as SyncRequest;
}
