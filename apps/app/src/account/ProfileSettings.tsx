// Settings → Account: the tag and avatar, shown, and changed on the spot.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AVATAR_COLOURS,
  AVATAR_SYMBOLS,
  readTag,
  suggestTag,
  TAG_LENGTH,
  tagProblem,
  type DrawnAvatar,
  type TagProblem,
} from '@whitelark/core';
import { TbPencil, TbPhoto } from 'react-icons/tb';
import { Button, Chip } from '../ui/Button';
import { Avatar, COLOURS, SYMBOLS } from './Avatar';
import { smallPicture } from './picture';
import { changeProfile, useAccount } from './store';
import { useTask } from './task';
import './ProfileSettings.css';

const WHY: Record<TagProblem, string> = {
  short: `At least ${TAG_LENGTH.min} characters.`,
  long: `At most ${TAG_LENGTH.max} characters.`,
  letters: 'Only the letters a to z, numbers and _, starting with a letter.',
  blocked: 'That tag can’t be used.',
};

const START: DrawnAvatar = { symbol: 'mountain', colour: 'blue' };

export function ProfileEdit({ offline, onDone }: { offline: boolean; onDone: () => void }) {
  const { profile } = useAccount();
  const [typed, setTyped] = useState(profile?.tag ?? '');
  const [avatar, setAvatar] = useState(profile?.avatar);
  const { busy, error, run } = useTask();
  const tag = readTag(typed),
    problem = tag ? tagProblem(tag) : undefined;
  const file = useRef<HTMLInputElement>(null);
  const drawn = avatar && 'symbol' in avatar ? avatar : undefined;
  const pick = (part: Partial<DrawnAvatar>) => setAvatar({ ...(drawn ?? START), ...part });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    // Only what was changed here: another device may have changed the other.
    const change = {
      ...(tag !== (profile?.tag ?? '') ? { tag: tag || null } : {}),
      ...(avatar !== profile?.avatar ? { avatar: avatar ?? null } : {}),
    };
    if (await run(() => changeProfile(change))) onDone();
  };
  return (
    <form className="account-form profile-edit" onSubmit={save}>
      <label>
        Tag
        <input
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          placeholder="fjellrev"
          value={typed}
          aria-describedby={problem && 'tag-help'}
          aria-invalid={!!problem}
          onChange={(e) => setTyped(e.target.value)}
        />
      </label>
      {problem && (
        <p id="tag-help" className="account-error" role="status">
          {WHY[problem]}
        </p>
      )}
      <Chip onClick={() => setTyped(suggestTag())}>Suggest one</Chip>

      <div className="profile-avatar">
        <Avatar avatar={avatar} />
        <b>Avatar</b>
        <Chip disabled={busy} onClick={() => file.current?.click()}>
          <TbPhoto /> Upload a picture
        </Chip>
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void run(async () => setAvatar({ picture: await smallPicture(f) }));
          }}
        />
        {avatar && <Chip onClick={() => setAvatar(undefined)}>None</Chip>}
      </div>
      <div className="profile-picks" role="group" aria-label="Symbol">
        {AVATAR_SYMBOLS.map((s) => (
          <Button key={s} {...SYMBOLS[s]} on={drawn?.symbol === s} onClick={() => pick({ symbol: s })} />
        ))}
      </div>
      <div className="profile-picks" role="group" aria-label="Colour">
        {AVATAR_COLOURS.map((c) => (
          <Button
            key={c}
            className="profile-colour"
            label={COLOURS[c].label}
            on={drawn?.colour === c}
            onClick={() => pick({ colour: c })}
          >
            <span style={{ background: COLOURS[c].css }} />
          </Button>
        ))}
      </div>

      {error && (
        <p className="account-error" role="alert">
          {error}
        </p>
      )}
      <div className="account-act">
        <button className="btn" disabled={busy || offline || !!problem}>
          Save
        </button>
        <Chip onClick={onDone}>Cancel</Chip>
      </div>
    </form>
  );
}

export function ProfileSettings({ offline }: { offline: boolean }) {
  const { profile } = useAccount();
  const [editing, setEditing] = useState(false);
  // Another device may have changed them. When it can't be asked, what we knew stands.
  useEffect(() => {
    if (!offline) void changeProfile().catch(() => {});
  }, [offline]);
  if (editing) return <ProfileEdit offline={offline} onDone={() => setEditing(false)} />;
  return (
    <div className="profile">
      <Avatar avatar={profile?.avatar} />
      <div>
        <b>{profile?.tag ? `@${profile.tag}` : 'No tag yet'}</b>
        {profile?.refused && (
          <p className="account-error" role="status">
            {profile.refused === 'hidden'
              ? 'Reported as offensive: others don’t see your tag and avatar until we have looked.'
              : 'Your tag and avatar were taken away: reported as offensive. Pick others.'}
          </p>
        )}
      </div>
      <Chip disabled={offline} onClick={() => setEditing(true)}>
        <TbPencil /> {profile?.tag || profile?.avatar ? 'Change' : 'Pick a tag and avatar'}
      </Chip>
    </div>
  );
}
