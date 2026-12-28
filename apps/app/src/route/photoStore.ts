// The photos on the user's own routes (docs/PLAN-route-photos.md): made ready and kept on this device, the pictures and
// what is known of each together in IndexedDB. Nothing here talks to the network: where the account keeps photos too,
// account/photoSync.ts does.
import { useQuery } from '@tanstack/react-query';
import { PHOTO_LIMITS, type PhotoState, type RoutePhoto } from '@whitelark/core';
import type { KeptPhoto, PhotoStore } from '../account/photoSync';
import { queryClient } from '../data/query';
import { photoFacts } from './exif';

/** One to show: addresses of its pictures, good while the page is open. `state`: when the account has it too. */
export type OwnPhoto = RoutePhoto & { largeUrl: string; smallUrl: string; state?: PhotoState };
/** The user deleted it here, and this account may have it. */
type Deleted = { id: string; to: string };

let opening: Promise<IDBDatabase> | undefined;
const database = () =>
  (opening ??= new Promise<IDBDatabase>((done, fail) => {
    const ask = indexedDB.open('whitelark-photos', 2);
    ask.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) ask.result.createObjectStore('photos', { keyPath: 'id' }).createIndex('route', 'route');
      ask.result.createObjectStore('deleted', { keyPath: 'id' });
    };
    ask.onsuccess = () => {
      // The browser may close it (its storage cleared, a newer version in another tab): then it opens anew.
      ask.result.onclose = () => (opening = undefined);
      ask.result.onversionchange = () => {
        ask.result.close();
        opening = undefined;
      };
      done(ask.result);
    };
    ask.onerror = () => fail(ask.error);
  }).catch((e) => {
    opening = undefined;
    throw e;
  }));

/** Runs `f` in one transaction; done when what it wrote is safe. */
async function run<T>(
  mode: IDBTransactionMode,
  f: (s: IDBObjectStore) => IDBRequest<T>,
  store: 'photos' | 'deleted' = 'photos',
): Promise<T> {
  const t = (await database()).transaction(store, mode);
  const asked = f(t.objectStore(store));
  return new Promise((done, fail) => {
    t.oncomplete = () => done(asked.result);
    t.onerror = t.onabort = () => fail(t.error ?? asked.error);
  });
}

const urls = new Map<string, { largeUrl: string; smallUrl: string }>();
const urlsOf = ({ id, large, small }: KeptPhoto) => {
  let u = urls.get(id);
  if (!u) urls.set(id, (u = { largeUrl: URL.createObjectURL(large), smallUrl: URL.createObjectURL(small) }));
  return u;
};
const forget = (id: string) => {
  const u = urls.get(id);
  if (u) for (const url of Object.values(u)) URL.revokeObjectURL(url);
  urls.delete(id);
};

const keyOf = (route?: string) => ['route-photos', route];
const changed = (route: string) => queryClient.invalidateQueries({ queryKey: keyOf(route) });

const NONE: OwnPhoto[] = [];
/** The photos of one of the user's routes, in no order. */
export function useRoutePhotos(route?: string): OwnPhoto[] {
  const { data } = useQuery({
    queryKey: keyOf(route),
    enabled: !!route,
    queryFn: async () => {
      const kept: KeptPhoto[] = await run('readonly', (s) => s.index('route').getAll(route!));
      return kept.map((k): OwnPhoto => {
        const { large: _l, small: _s, route: _r, to: _t, there, edits: _e, state, ...photo } = k;
        return { ...photo, ...(there && { state }), ...urlsOf(k) };
      });
    },
    staleTime: Infinity,
  });
  return data ?? NONE;
}

/** How many photos are on this device alone. */
export const countOnlyHere = async () => (await photos.all()).filter((p) => !p.there).length;

const edited = new Set<() => void>();
/** Calls `f` after the user adds, changes or deletes one in this page. */
export const onPhotosEdited = (f: () => void) => (edited.add(f), () => void edited.delete(f));
const tellEdited = () => edited.forEach((f) => f());

/**
 * One photo, read and written with nothing in between. `f` gets it as it is and the list of deletions, with whether it is on it,
 * and answers what it is to be; undefined takes it away.
 */
async function inOne(
  id: string,
  f: (now: KeptPhoto | undefined, deletions: IDBObjectStore, deleted: boolean) => KeptPhoto | undefined,
): Promise<void> {
  const t = (await database()).transaction(['photos', 'deleted'], 'readwrite'),
    s = t.objectStore('photos');
  let route: string | undefined,
    away = false;
  await new Promise<void>((done, fail) => {
    const deletions = t.objectStore('deleted'),
      listed = deletions.getKey(id),
      ask = s.get(id) as IDBRequest<KeptPhoto | undefined>;
    ask.onsuccess = () => {
      const now = ask.result,
        next = f(now, deletions, listed.result !== undefined);
      if (next === now) return;
      route = (next ?? now)!.route;
      away = !next;
      if (next) s.put(next);
      else s.delete(id);
    };
    t.oncomplete = () => done();
    t.onerror = t.onabort = () => fail(t.error);
  });
  if (route) await changed(route);
  if (away) forget(id);
}

/** For sync (account/photoSync.ts). */
export const photos: PhotoStore = {
  all: () => run('readonly', (s) => s.getAll()) as Promise<KeptPhoto[]>,
  update: (id, f) => inOne(id, (now, _, deleted) => (deleted ? now : f(now))),
  deleted: async (user) =>
    ((await run('readonly', (s) => s.getAll(), 'deleted')) as Deleted[]).flatMap((d) => (d.to === user ? [d.id] : [])),
  deletionSent: (id) => run('readwrite', (s) => s.delete(id), 'deleted'),
};

/** The picture drawn anew, so that nothing the camera wrote goes along. */
async function drawn(image: ImageBitmap, side: number): Promise<{ blob: Blob; width: number; height: number }> {
  const scale = Math.min(1, side / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#fff'; // behind a see-through one: a JPEG has no such thing
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82));
  if (!blob) throw new Error('the picture could not be drawn');
  return { blob, width: canvas.width, height: canvas.height };
}

/** Not a picture this browser can read. */
export class NotAPicture extends Error {}

/** Adds one photo; `place` may change what the file says of where it was taken. Answers what is kept of it. */
export async function addPhoto(
  route: string,
  file: Blob,
  place: (p: Pick<RoutePhoto, 'at' | 'heading' | 'taken'>) => Pick<RoutePhoto, 'at' | 'heading' | 'taken'>,
): Promise<RoutePhoto> {
  const facts = place(photoFacts(new Uint8Array(await file.arrayBuffer())));
  // Turned the right way up, as the camera held it.
  const image = await createImageBitmap(file).catch(() => {
    throw new NotAPicture();
  });
  try {
    const large = await drawn(image, PHOTO_LIMITS.large),
      small = await drawn(image, PHOTO_LIMITS.small);
    const photo: RoutePhoto = { id: crypto.randomUUID(), ...facts, width: large.width, height: large.height };
    await run('readwrite', (s) => s.add({ ...photo, route, large: large.blob, small: small.blob } satisfies KeptPhoto));
    // They are nowhere else: ask the browser not to clear them when it is short of room.
    void navigator.storage?.persist?.().catch(() => false);
    await changed(route);
    tellEdited();
    return photo;
  } finally {
    image.close();
  }
}

/** Changes what is known of a photo; undefined takes a field away. */
export async function changePhoto(id: string, change: Partial<Omit<RoutePhoto, 'id'>>) {
  await inOne(id, (now) => now && { ...now, ...change, edits: (now.edits ?? 0) + 1 });
  tellEdited();
}

/** Deleted by the user: in the account too, if it is there. */
export async function removePhoto(id: string) {
  await inOne(id, (now, deletions) => {
    if (now?.to) deletions.put({ id, to: now.to } satisfies Deleted);
    return undefined;
  });
  tellEdited();
}

/** The account is deleted: what it had is only here now. */
export async function photosStartOver() {
  await run('readwrite', (s) => s.clear(), 'deleted');
  for (const { id } of await photos.all())
    await inOne(id, (now) => now && { ...now, to: undefined, there: undefined, state: undefined });
}

/** All of a route that is gone from this device. The account is not told: there, they go with the route, or stay with it. */
export async function removePhotosOf(route: string) {
  const ids = await run('readonly', (s) => s.index('route').getAllKeys(route));
  for (const id of ids) await inOne(String(id), () => undefined);
}
