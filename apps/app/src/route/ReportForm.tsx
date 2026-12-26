// Reporting a route somebody shared, on its card, or that person, on their page; or no longer seeing what they share
// (docs/PLAN-sharing.md).
import { useState, type FormEvent } from 'react';
import { PERSON_REASONS, REPORT_LIMITS, type ReportReason } from '@whitelark/core';
import { client } from '../account/store';
import { useTask } from '../account/task';
import { Chip } from '../ui/Button';
import { hidePerson } from './hiddenPeople';
import { ReasonFields } from './ReasonFields';
import './ShareForm.css';

export function ReportForm({
  route,
  person,
  onClose,
  onHidden,
}: {
  /** The route's id among the shared ones; without one, it is about the person. */
  route?: string;
  /** Who shared it. */
  person?: { id: string; tag?: string };
  onClose: () => void;
  onHidden: () => void;
}) {
  const [reason, setReason] = useState<ReportReason>();
  const [note, setNote] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useTask();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const about = route ? { route } : person && { person: person.id };
    if (!reason || !about) return;
    if (await run(() => client.report({ ...about, reason, note: note.trim() || undefined }))) setSent(true);
  };
  const hide = person && (
    <Chip
      onClick={() => {
        hidePerson(person);
        onHidden();
      }}
    >
      Hide everything from {person.tag ? `@${person.tag}` : 'this person'}
    </Chip>
  );
  if (sent)
    return (
      <div className="share-form">
        <p role="status">Thank you. Your report is sent.</p>
        <div className="share-act">
          <Chip onClick={onClose}>Close</Chip>
          {hide}
        </div>
      </div>
    );
  return (
    <form className="share-form" onSubmit={submit}>
      <ReasonFields
        legend={route ? 'What is wrong?' : 'What is wrong with their tag or picture?'}
        only={route ? undefined : PERSON_REASONS}
        reason={reason}
        onReason={setReason}
        note={note}
        onNote={setNote}
        max={REPORT_LIMITS.note}
      />
      {error && (
        <p className="share-error" role="alert">
          {error}
        </p>
      )}
      <div className="share-act">
        <button className="btn" disabled={busy || !reason}>
          Report
        </button>
        <Chip onClick={onClose}>Cancel</Chip>
        {hide}
      </div>
    </form>
  );
}
