// Settings → Account → Reported routes: for the accounts that look after shared routes (MODERATORS on the server;
// docs/PLAN-sharing.md).
import { useEffect, useState } from 'react';
import {
  REPORT_LIMITS,
  sharedAsLibrary,
  type LibraryRoute,
  type ModeratedPerson,
  type ModeratedRoute,
  type Moderation,
  type ModeratorAct,
  type OpenReport,
  type ReportReason,
} from '@whitelark/core';
import { REASONS } from '../route/reasons';
import { ReasonFields } from '../route/ReasonFields';
import { Chip } from '../ui/Button';
import { Avatar } from './Avatar';
import { client } from './store';
import { useTask } from './task';
import './Reported.css';
import '../route/ShareForm.css';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const tagOf = (p: { tag?: string }) => (p.tag ? `@${p.tag}` : 'No tag');

export function Reported({ offline, onOpen }: { offline: boolean; onOpen: (r: LibraryRoute) => void }) {
  const [list, setList] = useState<Moderation>();
  const { busy, error, run } = useTask();
  const act = (a?: ModeratorAct) => run(async () => setList(await client.moderate(a)));
  useEffect(() => {
    if (!offline) void act();
    // biome-ignore lint/correctness/useExhaustiveDependencies: asked for when it opens, and when the network is back
  }, [offline]);
  const off = busy || offline;
  return (
    <section className="reported">
      <h3>Reported</h3>
      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
      {list && !list.routes.length && !list.people.length && <p className="hint">Nothing to look at.</p>}
      {list?.routes.map((r) => (
        <Item
          key={r.id}
          route={r}
          stopped={list.people.some((x) => x.stopped && x.id === r.author.id)}
          off={off}
          act={act}
          onOpen={() => onOpen(sharedAsLibrary(r, r.author))}
        />
      ))}
      {list?.people.map((p) => (
        <PersonItem key={p.id} person={p} off={off} act={act} />
      ))}
    </section>
  );
}

function Reports({ reports }: { reports: OpenReport[] }) {
  if (!reports.length) return null;
  return (
    <ul>
      {reports.map((x, i) => (
        <li key={i}>
          {REASONS[x.reason]}, {day(x.at)}
          {!x.signedIn && ' (not signed in)'}
          {x.note && <>: “{x.note}”</>}
        </li>
      ))}
    </ul>
  );
}

/** Someone whose tag or avatar was reported, or who can't share now. */
function PersonItem(p: { person: ModeratedPerson; off: boolean; act: (a: ModeratorAct) => Promise<boolean> }) {
  const { id, avatar, strikes, stopped, hidden, reports } = p.person;
  const barred = stopped || strikes >= REPORT_LIMITS.strikes,
    tagReported = hidden || reports.length > 0;
  const says = [
    hidden && 'Tag and avatar hidden',
    stopped ? 'Can’t share: stopped' : barred && `Can’t share: ${strikes} routes hidden`,
  ].filter(Boolean);
  const chip = (act: 'keep' | 'clear' | 'stop' | 'allow', words: string) => (
    <Chip disabled={p.off} onClick={() => void p.act({ act, person: id })}>
      {words}
    </Chip>
  );
  return (
    <article className="account-ask">
      <div className="reported-person">
        <Avatar avatar={avatar} />
        <div>
          <b>{tagOf(p.person)}</b>
          <br />
          {says.join('. ') || 'Tag and avatar shown'}
        </div>
      </div>
      <Reports reports={reports} />
      <div className="account-act">
        {tagReported && chip('keep', hidden ? 'Show tag and avatar again' : 'It is fine')}
        {tagReported && chip('clear', 'Take away tag and avatar')}
        {barred ? chip('allow', 'Let them share again') : chip('stop', 'Stop them from sharing')}
      </div>
    </article>
  );
}

function Item(p: {
  route: ModeratedRoute;
  /** Its author can't share already. */
  stopped: boolean;
  off: boolean;
  act: (a: ModeratorAct) => Promise<boolean>;
  onOpen: () => void;
}) {
  const { route: r, off, act } = p;
  const [taking, setTaking] = useState(false);
  const [reason, setReason] = useState<ReportReason>();
  const [note, setNote] = useState('');
  const state =
    r.state === 'hidden'
      ? 'Hidden'
      : r.state === 'down'
        ? `Taken down: ${r.why ? REASONS[r.why].toLowerCase() : ''}`
        : r.marks
          ? `On the map, marked as ${r.marks.join(' and ')}`
          : 'On the map';
  return (
    <article className="account-ask">
      <div>
        <b>{r.name}</b> by {tagOf(r.author)}, {day(r.shared)}
        <br />
        {state}
      </div>
      <Reports reports={r.reports} />
      {taking ? (
        <form
          className="share-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (reason && (await act({ act: 'down', route: r.id, reason, note: note.trim() || undefined })))
              setTaking(false);
          }}
        >
          <ReasonFields
            legend="Why? The author sees this."
            reason={reason}
            onReason={setReason}
            note={note}
            onNote={setNote}
            max={REPORT_LIMITS.note}
          />
          <div className="share-act">
            <button className="btn" disabled={off || !reason}>
              Take it down
            </button>
            <Chip onClick={() => setTaking(false)}>Cancel</Chip>
          </div>
        </form>
      ) : (
        <div className="account-act">
          <Chip onClick={p.onOpen}>See it on the map</Chip>
          <Chip disabled={off} onClick={() => void act({ act: 'keep', route: r.id })}>
            {r.state ? 'Show it again' : 'It is fine'}
          </Chip>
          {r.state !== 'down' && (
            <Chip
              onClick={() => {
                setReason(r.why ?? r.reports[0]?.reason);
                setTaking(true);
              }}
            >
              Take down…
            </Chip>
          )}
          {!p.stopped && (
            <Chip disabled={off} onClick={() => void act({ act: 'stop', person: r.author.id })}>
              Stop {r.author.tag ? tagOf(r.author) : 'them'} from sharing
            </Chip>
          )}
        </div>
      )}
    </article>
  );
}
