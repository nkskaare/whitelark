// Settings → Account: sign in with an e-mail address and a code, tag and avatar, what syncs, download it all, sign out, delete the account.
import { countPhotos } from '../route/photoStore';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { LibraryRoute, SyncRefusal } from '@whitelark/core';
import { TbDownload, TbLogout, TbMail, TbRefresh, TbTrash, TbX } from 'react-icons/tb';
import { Chip } from '../ui/Button';
import { AccountError } from './client';
import { showPerson, useHiddenPeople } from '../route/hiddenPeople';
import { useModerator } from '../route/shared';
import { Reported } from './Reported';
import { OwnHearts } from './OwnHearts';
import { ProfileSettings } from './ProfileSettings';
import { SOURCE_URL } from '../releaseNotes';
import { saveFile } from '../data/saveFile';
import { deleteAccount, sendCode, signIn, useAccount } from './store';
import { everything, leave, syncNow, useSyncState, type Syncing } from './syncing';
import { useTask } from './task';
import './AccountSettings.css';

function Field({ onSubmit, children, error }: { onSubmit: () => void; children: ReactNode; error?: string }) {
  return (
    <form
      className="account-form"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      {children}
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/** The code sent to `email`; `act` is what it is for. */
function CodeForm(p: { email: string; act: string; offline: boolean; onCode: (code: string) => Promise<unknown> }) {
  const [code, setCode] = useState('');
  const [again, setAgain] = useState(false);
  const { busy, error, run } = useTask();
  return (
    <Field error={error} onSubmit={() => void run(() => p.onCode(code))}>
      <p>
        Enter the code we sent to <b>{p.email}</b>.
      </p>
      <label>
        Code
        <input
          className="account-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        />
      </label>
      <div className="account-act">
        <button className="btn" disabled={busy || p.offline || code.length < 6}>
          {p.act}
        </button>
        <Chip
          disabled={busy || p.offline}
          onClick={async () => {
            setCode('');
            setAgain(await run(() => sendCode(p.email)));
          }}
        >
          {again ? 'New code sent' : 'Send a new code'}
        </Chip>
      </div>
    </Field>
  );
}

function SignIn({ offline }: { offline: boolean }) {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string>();
  const { busy, error, run } = useTask();
  if (sentTo)
    return (
      <>
        <CodeForm email={sentTo} act="Sign in" offline={offline} onCode={(code) => signIn(sentTo, code)} />
        <Chip onClick={() => setSentTo(undefined)}>Use another address</Chip>
      </>
    );
  return (
    <Field
      error={error}
      onSubmit={async () => {
        const to = email.trim();
        if (await run(() => sendCode(to))) setSentTo(to);
      }}
    >
      <label>
        E-mail address
        <input
          type="email"
          autoComplete="email"
          required
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <div className="account-act">
        <button className="btn" disabled={busy || offline || !email.trim()}>
          <TbMail /> Send me a code
        </button>
      </div>
      <p className="hint">No password, just a code by e-mail.</p>
    </Field>
  );
}

const WHY: Record<SyncRefusal, string> = {
  large: 'too large to sync',
  full: 'no more room in your account',
  invalid: 'this version of Whitelark can’t sync it',
};

/** "just now", "5 min ago", or the day and time. */
function ago(at: number, now: number) {
  const min = Math.floor((now - at) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  return new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function syncWords({ busy, at, problem }: Syncing, offline: boolean, now: number) {
  const last = at ? `Last synced ${ago(at, now)}.` : 'Not synced yet.';
  if (offline) return `${last} Waiting for the network.`;
  if (problem === 'room') return 'This device has no room for everything in your account.';
  if (problem) return `${last} Trying again soon.`;
  if (busy && !at) return 'Syncing…';
  return last;
}

function SyncStatus({ offline }: { offline: boolean }) {
  const sync = useSyncState();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="account-sync">
      <div className="account-act">
        <span role="status">{syncWords(sync, offline, Math.max(now, sync.at ?? 0))}</span>
        <Chip disabled={sync.busy || offline} onClick={() => void syncNow()}>
          <TbRefresh /> Sync now
        </Chip>
      </div>
      {sync.refused.length > 0 && (
        <>
          <p>Only on this device:</p>
          <ul>
            {sync.refused.map((r, i) => (
              <li key={i}>
                <b>{r.name}</b>: {WHY[r.why]}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function SignedIn({ email, offline, onPerson }: { email: string; offline: boolean; onPerson: (id: string) => void }) {
  const [deleting, setDeleting] = useState<'ask' | 'code'>();
  const [leaving, setLeaving] = useState(false);
  const [photos, setPhotos] = useState(0);
  const { busy, error, run } = useTask();
  /** The server wants a sign-in from the last day before it deletes: a new code, then. */
  const remove = () =>
    run(() =>
      deleteAccount().catch(async (e) => {
        if (!(e instanceof AccountError && e.problem === 'again')) throw e;
        await sendCode(email);
        setDeleting('code');
      }),
    );
  /** Made, and waiting for one more tap (iOS). */
  const [file, setFile] = useState<[name: string, text: string, type: string]>();
  const save = () =>
    run(async () => {
      let made = file;
      if (!made) {
        const all = await everything();
        const name = `whitelark-account-${all.made.slice(0, 10)}.json`;
        made = [name, JSON.stringify(all, null, 2), 'application/json'];
      }
      setFile((await saveFile(...made)) ? undefined : made);
    });
  return (
    <>
      <p>
        Signed in as <b>{email}</b>.
      </p>
      <ProfileSettings offline={offline} />
      <OwnHearts offline={offline} onPerson={onPerson} />
      <SyncStatus offline={offline} />
      {!deleting && !leaving && (
        <div className="account-act">
          <button
            className="btn"
            title="A file with everything your account holds"
            disabled={busy || offline}
            onClick={() => void save()}
          >
            <TbDownload /> {file ? 'Save the file' : 'Download my data'}
          </button>
          <button
            className="btn"
            disabled={busy || offline}
            onClick={() => {
              setLeaving(true);
              countPhotos().then(setPhotos, () => {});
            }}
          >
            <TbLogout /> Sign out…
          </button>
          <button className="btn" disabled={busy || offline} onClick={() => setDeleting('ask')}>
            <TbTrash /> Delete account…
          </button>
        </div>
      )}
      {leaving && (
        <div className="account-ask" role="group" aria-label="Sign out">
          <p>
            <b>Keep your routes and views on this device?</b>
            {photos > 0 &&
              ` Removing them deletes the ${photos === 1 ? 'photo' : `${photos} photos`} on your routes: they are only here.`}
          </p>
          <div className="account-act">
            <button className="btn" disabled={busy || offline} onClick={() => void run(() => leave(false))}>
              Keep and sign out
            </button>
            <button className="btn" disabled={busy || offline} onClick={() => void run(() => leave(true))}>
              Remove and sign out
            </button>
          </div>
          <Chip onClick={() => setLeaving(false)}>Stay signed in</Chip>
        </div>
      )}
      {deleting && (
        <div className="account-ask" role="group" aria-label="Delete account">
          <p>
            <b>Delete your account and everything in it?</b> This can’t be undone.
          </p>
          {deleting === 'ask' ? (
            <button className="btn" disabled={busy || offline} onClick={() => void remove()}>
              <TbTrash /> Delete for good
            </button>
          ) : (
            <CodeForm
              email={email}
              act="Delete for good"
              offline={offline}
              onCode={async (code) => {
                await signIn(email, code);
                await deleteAccount();
              }}
            />
          )}{' '}
          <Chip onClick={() => setDeleting(undefined)}>Keep my account</Chip>
        </div>
      )}
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

/** Who runs this copy and how to reach them: VITE_OPERATOR, set when it is built (services/accounts/README.md). */
const OPERATOR: string | undefined = import.meta.env.VITE_OPERATOR;

/** People whose shared routes the user has hidden. */
function HiddenPeople() {
  const people = useHiddenPeople();
  if (!people.length) return null;
  return (
    <div className="account-act">
      <b>Hidden people</b>
      {people.map((p) => (
        <Chip key={p.id} title="Show their routes again" onClick={() => showPerson(p.id)}>
          {p.tag ? `@${p.tag}` : 'No tag'} <TbX />
        </Chip>
      ))}
    </div>
  );
}

type Props = {
  offline: boolean;
  /** Opens a shared route on the map. */
  onRoute: (r: LibraryRoute) => void;
  /** Opens everything a person shares. */
  onPerson: (id: string) => void;
};
export function AccountSettings({ offline, onRoute, onPerson }: Props) {
  const moderator = useModerator(!offline);
  const { email } = useAccount();
  return (
    <div className="account">
      {!email && <p>Your routes, views and settings on all your devices, and hearts for routes you like.</p>}
      {offline && <p className="hint">Needs the network.</p>}
      {email ? <SignedIn email={email} offline={offline} onPerson={onPerson} /> : <SignIn offline={offline} />}
      <HiddenPeople />
      {email && moderator && <Reported offline={offline} onOpen={onRoute} />}
      <p className="hint">
        <a href={`${SOURCE_URL}/blob/main/PRIVACY.md`} target="_blank" rel="noopener noreferrer">
          Privacy
        </a>
        {OPERATOR && ` · Run by ${OPERATOR}`}
      </p>
    </div>
  );
}
