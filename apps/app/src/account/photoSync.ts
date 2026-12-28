// One round of sync for photos (docs/PLAN-route-photos.md): tells the server what was deleted, compares what each side has,
// then sends and fetches one at a time. When it runs is syncing.ts's business; the items come first, as a photo needs its route.
import {
  passesOf,
  photosAlong,
  readPhotoFacts,
  type LatLon,
  type PhotoState,
  type RoutePhoto,
  type StoredPhoto,
} from '@whitelark/core';

export type Pictures = { large: Blob; small: Blob };
/** A photo on this device, with where it is with the server. */
export type KeptPhoto = RoutePhoto &
  Pictures & {
    route: string;
    /** The account it was sent to, or was being sent to. `there`: that account has it. */
    to?: string;
    there?: boolean;
    /** Changes to what is known of it that the server hasn't got. */
    edits?: number;
    state?: PhotoState;
  };

/** The photos on this device (route/photoStore.ts). */
export interface PhotoStore {
  all(): Promise<KeptPhoto[]>;
  /**
   * Changes one, with nothing in between: `f` gets it as it is now, or undefined, and answers what it is to be; undefined takes it away.
   * Not asked about one the user has deleted here.
   */
  update(id: string, f: (now?: KeptPhoto) => KeptPhoto | undefined): Promise<void>;
  /** Those the user deleted here that `user`'s account may have. */
  deleted(user: string): Promise<string[]>;
  /** The server knows. */
  deletionSent(id: string): Promise<void>;
}

/** Why one isn't in the account. `deleted`: it was, on another device. `later`: its route was deleted there. */
export type PhotoRefusal = 'full' | 'large' | 'invalid' | 'deleted' | 'later';

export interface PhotoServer {
  /** Undefined: photos aren't kept there. `reviewed`: a new one waits until it has been looked at. */
  list(): Promise<{ photos: StoredPhoto[]; deleted: string[]; reviewed: boolean } | undefined>;
  add(p: StoredPhoto & Pictures): Promise<PhotoRefusal | undefined>;
  change(p: RoutePhoto): Promise<void>;
  remove(id: string): Promise<void>;
  /** Undefined: it isn't there any more. */
  picture(id: string, size: keyof Pictures): Promise<Blob | undefined>;
}

export type PhotoRound = {
  user: string;
  /** The line of a route that both this device and the account have. */
  line: (route: string) => LatLon[] | undefined;
  /** Whether it may still go on: not signed out or in an offline pack since. */
  may: () => boolean;
  /** What was refused before, by id: not sent again until there may be room. This round adds to it. */
  refused: Map<string, PhotoRefusal>;
};

/** What the server is told, in one order so that two can be compared. */
const factsOf = (p: RoutePhoto) => readPhotoFacts(p);
const same = (a: RoutePhoto, b: RoutePhoto) => JSON.stringify(factsOf(a)) === JSON.stringify(factsOf(b));

/** Answers whether the server keeps photos. */
export async function syncPhotos(store: PhotoStore, server: PhotoServer, on: PhotoRound): Promise<boolean> {
  const { user, line, may, refused } = on;
  const answer = await server.list();
  if (!answer) return false;

  const fresh: PhotoState = answer.reviewed ? 'waiting' : 'clear';
  const gone = new Set([...answer.deleted, ...(await store.deleted(user))]);
  for (const id of await store.deleted(user)) {
    if (!may()) return true;
    await server.remove(id);
    await store.deletionSent(id);
    refused.clear(); // there may be room now
  }
  const theirs = new Map(answer.photos.flatMap((p) => (gone.has(p.id) ? [] : [[p.id, p]])));
  const ours = await store.all();
  const here = new Set(ours.map((p) => p.id));

  for (const p of ours) {
    if (!may()) return true;
    const there = theirs.get(p.id);
    // Only when the server says so: one it merely doesn't have is sent again, not lost.
    if (gone.has(p.id)) await store.update(p.id, () => undefined);
    else if (there) await agree(p, there);
    else if (!refused.has(p.id)) await send(p);
  }
  for (const p of theirs.values()) {
    if (!may()) return true;
    if (here.has(p.id) || p.state === 'refused' || !line(p.route)) continue;
    const large = await server.picture(p.id, 'large'),
      small = await server.picture(p.id, 'small');
    if (!large || !small || !may() || !line(p.route)) continue;
    await store.update(p.id, (now) => now ?? { ...p, large, small, to: user, there: true });
  }
  return true;

  /** Both have it: an edit made here goes there, else theirs counts. */
  async function agree(p: KeptPhoto, there: StoredPhoto) {
    if (p.edits) await server.change(await settled(p));
    if (!p.edits && p.there && p.to === user && p.state === there.state && same(p, there)) return;
    await store.update(p.id, (now) => {
      if (!now) return;
      const marks = { to: user, there: true, state: there.state };
      if (now.edits) return { ...now, ...marks, edits: now.edits - (p.edits ?? 0) };
      const { caption: _c, at: _a, pass: _p, heading: _h, ...rest } = now;
      return { ...rest, ...factsOf(there), ...marks };
    });
  }

  async function send(p: KeptPhoto) {
    if (!line(p.route)) return;
    const { route, large, small, edits = 0 } = p;
    // Marked first: were it deleted here while on its way, the server must be told.
    await store.update(p.id, (now) => now && { ...now, to: user, there: false, state: undefined });
    const facts = factsOf(await settled(p));
    const no = facts ? await server.add({ ...facts, id: p.id, route, state: fresh, large, small }) : 'invalid';
    if (no === 'deleted') return store.update(p.id, () => undefined);
    if (no === 'later') return; // the next round, or the route goes here too
    if (no) return void refused.set(p.id, no);
    await store.update(
      p.id,
      (now) => now && { ...now, there: true, state: fresh, edits: Math.max(0, (now.edits ?? 0) - edits) },
    );
  }

  /**
   * On a line that passes one place more than once, the time taken says which pass it was. The time stays here, so what it
   * says is kept with the photo instead, for the other devices.
   */
  async function settled(p: KeptPhoto): Promise<KeptPhoto> {
    const points = line(p.route);
    if (!points || !p.at || p.pass !== undefined || passesOf(points, p.at).length < 2) return p;
    const pass = photosAlong(
      points,
      ours.filter((o) => o.route === p.route),
    ).find((o) => o.photo.id === p.id)?.d;
    if (pass === undefined) return p;
    await store.update(p.id, (now) => now && (now.edits === p.edits ? { ...now, pass } : now));
    return { ...p, pass };
  }
}
