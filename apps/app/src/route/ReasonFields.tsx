// A reason, and a few words if one likes: for a report, and for a moderator who takes a route down.
import { useId } from 'react';
import { isReportReason, type ReportReason } from '@whitelark/core';
import { REASONS } from './reasons';

export function ReasonFields(p: {
  legend: string;
  /** Those that fit; all of them when left out. */
  only?: readonly ReportReason[];
  reason?: ReportReason;
  onReason: (r: ReportReason) => void;
  note: string;
  onNote: (note: string) => void;
  max: number;
}) {
  const name = useId();
  return (
    <>
      <fieldset className="share-reasons">
        <legend>{p.legend}</legend>
        {(p.only ?? Object.keys(REASONS).filter(isReportReason)).map((id) => (
          <label key={id} className="share-tick">
            <input type="radio" name={name} checked={p.reason === id} onChange={() => p.onReason(id)} />
            {REASONS[id]}
          </label>
        ))}
      </fieldset>
      <label>
        In a few words (optional)
        <textarea rows={2} maxLength={p.max} value={p.note} onChange={(e) => p.onNote(e.target.value)} />
      </label>
    </>
  );
}
