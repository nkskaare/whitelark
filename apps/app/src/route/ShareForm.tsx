// Sharing a route, on its card (docs/PLAN-sharing.md): its words, and where its line starts and ends. For one that is
// shared already: changing the words, or taking it back.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  cutEnds,
  isActivity,
  randomCut,
  SHARE_LICENCE,
  SHARE_LIMITS,
  simplify,
  type Activity,
  type LatLon,
  type Route,
  type SharedRoute,
} from '@whitelark/core';
import { changeProfile, getAccount, useAccount } from '../account/store';
import { ProfileEdit } from '../account/ProfileSettings';
import { useTask } from '../account/task';
import { SOURCE_URL } from '../releaseNotes';
import { ACTIVITY_SYMBOLS } from '../ui/activities';
import { Chip } from '../ui/Button';
import { MonthBar } from '../ui/MonthBar';
import { REASONS } from './reasons';
import { ClosedAreas } from './ClosedAreas';
import { editShared, shareRoute, takeBack } from './shared';
import './ShareForm.css';

/** More points than anyone draws by hand: a recorded track, also one imported before that was noted. */
const RECORDED = 40;

type Props = {
  route: Route;
  /** Its shared copy, when it has one. */
  copy?: SharedRoute;
  /** The line others will see, to show on the map. */
  onPreview: (points?: LatLon[]) => void;
  onClose: () => void;
};

export function ShareForm(p: Props) {
  const { profile } = useAccount(),
    tag = profile?.tag;
  // It may have been picked on another device.
  useEffect(() => {
    if (!tag) void changeProfile().catch(() => {});
  }, [tag]);
  return tag ? (
    <Words {...p} tag={tag} />
  ) : (
    <div className="share-form">
      <ProfileEdit offline={false} onDone={() => getAccount().profile?.tag || p.onClose()} />
    </div>
  );
}

/** What came of others' reports. */
function Standing({ copy: { state, why, note, marks } }: { copy: SharedRoute }) {
  const reason = why && REASONS[why].toLowerCase();
  const said =
    state === 'hidden'
      ? `Hidden for now, reported as: ${reason}. We will look at it.`
      : state === 'down'
        ? `Taken down: ${reason}.${note ? ` “${note}”` : ''}`
        : marks && `Reported as ${marks.join(' and ')}. Change the description to answer.`;
  return said ? (
    <p className="share-error" role="status">
      {said}
    </p>
  ) : null;
}

function Words({ route, copy, onPreview, onClose, tag }: Props & { tag: string }) {
  const [name, setName] = useState(copy?.name ?? route.name);
  const [activity, setActivity] = useState<Activity | ''>(copy?.activity ?? route.meta?.activities[0] ?? '');
  const [months, setMonths] = useState(copy?.months ?? route.meta?.months ?? []);
  const [description, setDescription] = useState((copy ? copy.description : route.description) ?? '');
  const [cut, setCut] = useState(!!route.imported || route.points.length > RECORDED);
  const [cuts] = useState(() => [randomCut(), randomCut()] as const);
  const [mine, setMine] = useState(false);
  const { busy, error, run } = useTask();

  const line = useMemo(() => {
    const points = cut ? cutEnds(route.points, ...cuts) : route.points;
    return points && simplify(points, 1, SHARE_LIMITS.points);
  }, [route.points, cut, cuts]);
  const shown = copy ? copy.points : line;
  useEffect(() => onPreview(shown), [shown, onPreview]);
  useEffect(() => () => onPreview(undefined), [onPreview]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activity) return;
    const words = { name, activity, months, description };
    const done = await run(async () => {
      if (copy) await editShared(copy.id, words);
      else if (line) await shareRoute({ ...words, origin: route.id, points: line });
    });
    if (done) onClose();
  };
  return (
    <form className="share-form" onSubmit={submit}>
      {copy && <Standing copy={copy} />}
      <label>
        Name
        <input required maxLength={SHARE_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Activity
        <select
          required
          value={activity}
          onChange={(e) => setActivity(isActivity(e.target.value) ? e.target.value : '')}
        >
          <option value="">Pick one</option>
          {Object.entries(ACTIVITY_SYMBOLS).map(([id, a]) => (
            <option key={id} value={id}>
              {id === 'other' ? 'Other' : a.name}
            </option>
          ))}
        </select>
      </label>
      <div className="share-months">
        <b>Good months</b>
        <MonthBar label="Good months" value={months} onChange={setMonths} />
      </div>
      <label>
        Description
        <textarea
          rows={4}
          maxLength={SHARE_LIMITS.description}
          placeholder="Where it starts, what to look out for, when it is good"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      {!copy && (
        <>
          <label className="share-tick">
            <input type="checkbox" checked={cut} onChange={(e) => setCut(e.target.checked)} />
            Cut the ends, to hide where you live
          </label>
          {!line && <p className="share-error">Too short to cut the ends.</p>}
          <div className="share-tick">
            <input id="share-mine" type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />
            <span>
              <label htmlFor="share-mine">My own route, free to use</label> ({SHARE_LICENCE},{' '}
              <a href={`${SOURCE_URL}/blob/main/SHARING.md`} target="_blank" rel="noopener noreferrer">
                rules
              </a>
              )
            </span>
          </div>
        </>
      )}
      <ClosedAreas line={shown} months={months} activity={activity || undefined} />
      {error && (
        <p className="share-error" role="alert">
          {error}
        </p>
      )}
      <div className="share-act">
        <button className="btn" disabled={busy || !name.trim() || !activity || (!copy && (!mine || !line))}>
          {copy ? 'Save' : `Share as @${tag}`}
        </button>
        {copy && (
          <Chip disabled={busy} onClick={async () => (await run(() => takeBack(copy.id))) && onClose()}>
            Stop sharing
          </Chip>
        )}
        <Chip onClick={onClose}>Cancel</Chip>
      </div>
    </form>
  );
}
