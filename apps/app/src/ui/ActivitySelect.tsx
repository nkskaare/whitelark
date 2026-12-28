// Picks what a route is for: on the card of one of the user's own, and when sharing it.
import { isActivity, type Activity } from '@whitelark/core';
import { ACTIVITY_SYMBOLS } from './activities';

export function ActivitySelect({
  value,
  none,
  required,
  onPick,
}: {
  value?: Activity;
  /** What it says with none picked. */
  none: string;
  required?: boolean;
  onPick: (a?: Activity) => void;
}) {
  return (
    <select
      aria-label="Activity"
      required={required}
      value={value ?? ''}
      onChange={(e) => onPick(isActivity(e.target.value) ? e.target.value : undefined)}
    >
      <option value="">{none}</option>
      {Object.entries(ACTIVITY_SYMBOLS).map(([id, a]) => (
        <option key={id} value={id}>
          {id === 'other' ? 'Other' : a.name}
        </option>
      ))}
    </select>
  );
}
