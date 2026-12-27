// The photos on the user's own routes (docs/PLAN-route-photos.md): made ready and kept on this device, the pictures and
// what is known of each together in IndexedDB. They aren't synced, and nothing here talks to the network.
import { useQuery } from '@tanstack/react-query';
import { PHOTO_LIMITS, type RoutePhoto } from '@whitelark/core';
import { queryClient } from '../data/query';
import { photoFacts } from './exif';

type Pictures = { large: Blob; small: Blob };
type Kept = RoutePhoto & Pictures & { route: string };
/** One to show: addresses of its pictures, good while the page is open. */
export type OwnPhoto = RoutePhoto & { largeUrl: string; smallUrl: string };

let opening: Promise<IDBDatabase> | undefined;
const database = () =>
  (opening ??= new Promise<IDBDatabase>((done, fail) => {
    const ask = indexedDB.open('whitelark-photos', 1);
    ask.onupgradeneeded = () => ask.result.createObjectStore('photos', { keyPath: 'id' }).createIndex('route', 'route');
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
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const t = (await database()).transaction('photos', mode);
  const asked = f(t.objectStore('photos'));
  return new Promise((done, fail) => {
    t.oncomplete = () => done(asked.result);
    t.onerror = t.onabort = () => fail(t.error ?? asked.error);
  });
}

const urls = new Map<string, { largeUrl: string; smallUrl: string }>();
const urlsOf = ({ id, large, small }: Kept) => {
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
      const kept: Kept[] = await run('readonly', (s) => s.index('route').getAll(route!));
      return kept.map((k): OwnPhoto => {
        const { large: _l, small: _s, route: _r, ...photo } = k;
        return { ...photo, ...urlsOf(k) };
      });
    },
    staleTime: Infinity,
  });
  return data ?? NONE;
}

/** How many photos this device has, on all routes. */
export const countPhotos = () => run('readonly', (s) => s.count());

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
    await run('readwrite', (s) => s.add({ ...photo, route, large: large.blob, small: small.blob } satisfies Kept));
    // They are nowhere else: ask the browser not to clear them when it is short of room.
    void navigator.storage?.persist?.().catch(() => false);
    await changed(route);
    return photo;
  } finally {
    image.close();
  }
}

/** Changes what is known of a photo; undefined takes a field away. */
export async function changePhoto(route: string, id: string, change: Partial<Omit<RoutePhoto, 'id'>>) {
  const t = (await database()).transaction('photos', 'readwrite'),
    s = t.objectStore('photos');
  await new Promise<void>((done, fail) => {
    const ask = s.get(id) as IDBRequest<Kept | undefined>;
    ask.onsuccess = () => ask.result && s.put({ ...ask.result, ...change });
    t.oncomplete = () => done();
    t.onerror = t.onabort = () => fail(t.error);
  });
  await changed(route);
}

export async function removePhoto(route: string, id: string) {
  await run('readwrite', (s) => s.delete(id));
  await changed(route);
  forget(id);
}

/** All of a route that is gone. */
export async function removePhotosOf(route: string) {
  const ids = await run('readonly', (s) => s.index('route').getAllKeys(route));
  for (const id of ids) await removePhoto(route, String(id));
}
