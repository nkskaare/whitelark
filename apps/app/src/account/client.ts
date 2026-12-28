// The account's part of the server (`/api/account`, services/accounts), and what its refusals mean for the user.
import type {
  AccountExport,
  Moderation,
  ModeratorAct,
  OwnStanding,
  Profile,
  ProfileChange,
  Report,
  SharedRoute,
  StoredPhoto,
  SyncAnswer,
  SyncRequest,
} from '@whitelark/core';
import { readPhotoFacts } from '@whitelark/core/src/routePhotos';
import type { PhotoRefusal, PhotoServer } from './photoSync';
import type { TokenStore } from './token';

export type Problem =
  | 'address' // not an e-mail address
  | 'mail' // the code couldn't be sent
  | 'code' // wrong, old or used
  | 'spent' // too many wrong tries: a new code is needed
  | 'busy' // asked too often, `minutes` to wait
  | 'again' // signed in too long ago for this: a new code first
  | 'out' // no longer signed in
  | 'tag' // not a tag that can be used
  | 'taken' // someone else has the tag
  | 'picture' // not a picture that can be used
  | 'needed' // shared routes need a tag
  | 'route' // not a route that can be shared
  | 'full' // no room for more shared routes
  | 'link' // a web address in the text
  | 'stopped' // may not share now
  | 'gone' // the route isn't shared any more
  | 'unsent' // changes that couldn't be sent would be lost
  | 'offline'
  | 'failed';

export class AccountError extends Error {
  constructor(
    readonly problem: Problem,
    readonly minutes = 0,
  ) {
    super(problem);
  }
}

/** The user's own shared routes, and whether they look after everyone's. `own`: the id others know them by, with their hearts and badges, once they have shared something. */
export type Shared = { routes: SharedRoute[]; own?: { person: string; standing: OwnStanding }; moderator: boolean };

/** What the server says: it has no accounts, nobody is signed in, or who is. */
export type Session = 'no accounts' | undefined | { email: string };

export function accountClient(base: string, token?: TokenStore, send: typeof fetch = (...a) => fetch(...a)) {
  async function request(path: string, body?: object) {
    const secret = await token?.get();
    return send(`${base}/api/account${path}`, {
      method: body ? 'POST' : 'GET',
      credentials: token ? 'omit' : 'same-origin',
      cache: 'no-store',
      headers: {
        // A form says its own type.
        ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(secret ? { Authorization: `Bearer ${secret}` } : {}),
      },
      ...(body ? { body: body instanceof FormData ? body : JSON.stringify(body) } : {}),
    }).catch(() => {
      throw new AccountError('offline');
    });
  }

  async function ask(path: string, body?: object) {
    const res = await request(path, body);
    return { res, body: (await res.json().catch(() => undefined)) as Record<string, unknown> | null | undefined };
  }

  async function post(path: string, body: object) {
    const a = await ask(path, body);
    if (!a.res.ok) throw refusal(a.res, a.body?.code);
    return a;
  }

  const photos: PhotoServer = {
    async list() {
      const { res, body } = await ask('/photos/list', {});
      if (res.status === 404) return;
      if (!res.ok) throw refusal(res, body?.code);
      if (!Array.isArray(body?.photos) || !Array.isArray(body.deleted)) throw new AccountError('failed');
      return {
        photos: body.photos as StoredPhoto[],
        deleted: body.deleted as string[],
        reviewed: body.reviewed !== false,
      };
    },
    async add({ id, route, large, small, state: _, ...facts }) {
      const form = new FormData();
      form.set('id', id);
      form.set('route', route);
      form.set('facts', JSON.stringify(facts));
      form.set('large', large);
      form.set('small', small);
      const { res, body } = await ask('/photos/add', form);
      if (res.ok) return;
      const why = PHOTO_CODES[String(body?.code)];
      if (!why) throw refusal(res, body?.code);
      return why;
    },
    async change({ id, ...facts }) {
      const { res, body } = await ask('/photos/change', { ...readPhotoFacts(facts), id });
      // 404: deleted since it was listed. The next round tells.
      if (!res.ok && res.status !== 404) throw refusal(res, body?.code);
    },
    async remove(id) {
      await post('/photos/remove', { id });
    },
    async picture(id, size) {
      const res = await request('/photos/picture', { id, size });
      if (res.status === 404) return;
      if (!res.ok) throw refusal(res, undefined);
      return res.blob().catch(() => {
        throw new AccountError('offline');
      });
    },
  };

  return {
    /** The photos on the user's own routes (photoSync.ts). */
    photos,

    async session(): Promise<Session> {
      const { res, body } = await ask('/get-session');
      if (res.status === 404) return 'no accounts';
      if (!res.ok || body === undefined) throw new AccountError('failed');
      const email = (body?.user as { email?: string } | undefined)?.email;
      return email ? { email } : undefined;
    },

    async sendCode(email: string) {
      await post('/email-otp/send-verification-otp', { email, type: 'sign-in' });
    },

    async signIn(email: string, code: string): Promise<{ email: string }> {
      const { res, body } = await post('/sign-in/email-otp', { email, otp: code });
      if (token) {
        const secret = res.headers.get('set-auth-token');
        if (!secret) throw new AccountError('failed');
        await token.set(secret);
      }
      return { email: (body?.user as { email: string }).email };
    },

    async signOut() {
      await post('/sign-out', {});
      await token?.clear();
    },

    /** Sends changes and gets the others'. When another account is signed in than the request says: only who. */
    async sync(req: SyncRequest): Promise<SyncAnswer | { other: string }> {
      const { res, body } = await ask('/sync', req);
      if (res.status === 409 && typeof body?.user === 'string') return { other: body.user };
      if (!res.ok) throw refusal(res, body?.code);
      if (!Array.isArray(body?.items)) throw new AccountError('failed');
      return body as SyncAnswer;
    },

    /** How many have a heart on this route. Asked without saying who asks. */
    async hearts(route: string): Promise<number | 'no accounts'> {
      const res = await send(`${base}/api/account/hearts?route=${encodeURIComponent(route)}`, {
        credentials: 'omit',
        cache: 'no-store',
      }).catch(() => {
        throw new AccountError('offline');
      });
      if (res.status === 404) return 'no accounts';
      const n = res.ok && ((await res.json().catch(() => undefined)) as { hearts?: unknown } | undefined)?.hearts;
      if (typeof n !== 'number') throw new AccountError('failed');
      return n;
    },

    /** The signed-in user's tag and avatar, after changing what `change` names. */
    async profile(change: ProfileChange = {}): Promise<Profile> {
      const { body } = await post('/profile', change);
      if (!body) throw new AccountError('failed');
      const { tag, avatar, refused } = body as Profile;
      return { tag, avatar, refused };
    },

    /** The signed-in user's shared routes, after adding, changing or taking back one; null where routes can't be shared. */
    async shared(act: 'list' | 'add' | 'edit' | 'remove', body: object = {}): Promise<Shared | null> {
      const { res, body: got } = await ask(`/shared/${act}`, body);
      if (res.status === 404) return null;
      if (!res.ok) throw refusal(res, got?.code);
      if (!Array.isArray(got?.shared)) throw new AccountError('failed');
      const own =
        typeof got.person === 'string' && got.standing
          ? { person: got.person, standing: got.standing as OwnStanding }
          : undefined;
      return { routes: got.shared as SharedRoute[], own, moderator: got.moderator === true };
    },

    /** Something is wrong with a shared route: from anyone, signed in or not. */
    async report(report: Report) {
      await post('/report', report);
    },

    /** The reported routes, after doing `act`. For moderators. */
    async moderate(act?: ModeratorAct): Promise<Moderation> {
      const { body } = await post('/moderate', act ?? {});
      if (!Array.isArray(body?.routes) || !Array.isArray(body?.people)) throw new AccountError('failed');
      return body as Moderation;
    },

    /** Everything the server keeps about the signed-in user. */
    async everything(): Promise<AccountExport> {
      const { body } = await post('/export', {});
      if (body?.kind !== 'account') throw new AccountError('failed');
      return body as AccountExport;
    },

    /** The address, everything kept with it, and every device's session. */
    async deleteAccount() {
      await post('/delete-user', {});
      await token?.clear();
    },
  };
}

const PHOTO_CODES: Record<string, PhotoRefusal | undefined> = {
  PHOTOS_FULL: 'full',
  PHOTO_LARGE: 'large',
  PHOTO_INVALID: 'invalid',
  PHOTO_GONE: 'deleted',
  ROUTE_GONE: 'later',
};

const CODES: Record<string, Problem> = {
  INVALID_EMAIL: 'address',
  INVALID_OTP: 'code',
  OTP_EXPIRED: 'code',
  TOO_MANY_ATTEMPTS: 'spent',
  SESSION_EXPIRED: 'again',
  TAG_INVALID: 'tag',
  TAG_TAKEN: 'taken',
  PICTURE_INVALID: 'picture',
  TAG_NEEDED: 'needed',
  ROUTE_INVALID: 'route',
  SHARED_FULL: 'full',
  HAS_ADDRESS: 'link',
  SHARING_STOPPED: 'stopped',
  ROUTE_GONE: 'gone',
};

function refusal(res: Response, code: unknown): AccountError {
  if (res.status === 429) return new AccountError('busy', Math.ceil(Number(res.headers.get('Retry-After') ?? 60) / 60));
  if (typeof code === 'string' && CODES[code]) return new AccountError(CODES[code]);
  if (res.status === 401) return new AccountError('out');
  return new AccountError(res.status === 502 ? 'mail' : 'failed');
}
