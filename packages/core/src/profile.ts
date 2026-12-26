// What an account may show others (docs/PLAN-accounts.md, "A tag and an avatar"): a tag, and an avatar: a symbol on a
// colour, or a picture. Both are optional, and neither says anything about the e-mail address. Used by the app and the accounts Worker.

import { wordsProblem } from './report';

/** What a person can pick as their symbol. The app draws them (apps/app/src/account/Avatar.tsx). */
export const AVATAR_SYMBOLS = [
  'mountain',
  'ski',
  'snowboard',
  'kayak',
  'paraglider',
  'bike',
  'backpack',
  'tent',
  'campfire',
  'compass',
  'snowflake',
  'spruce',
  'feather',
  'deer',
  'paw',
  'fish',
] as const;
export const AVATAR_COLOURS = ['red', 'orange', 'brown', 'green', 'teal', 'blue', 'purple', 'grey'] as const;

export type DrawnAvatar = { symbol: (typeof AVATAR_SYMBOLS)[number]; colour: (typeof AVATAR_COLOURS)[number] };
/** `picture`: a small JPEG as a data URL. */
export type Avatar = DrawnAvatar | { picture: string };

/** The most pixels across and down, and the most characters of the data URL (about 45 KB). The app makes it square. */
export const PICTURE = { side: 256, length: 60_000 } as const;
export const PICTURE_START = 'data:image/jpeg;base64,';
/** `refused`: others don't see them: hidden by reports until a moderator has looked, or taken away by one. */
export type Profile = { tag?: string; avatar?: Avatar; refused?: 'hidden' | 'removed' };
/** What to change; null takes it away, and what isn't named stays. */
export type ProfileChange = { tag?: string | null; avatar?: Avatar | null };

export const TAG_LENGTH = { min: 3, max: 20 } as const;

/** What was typed as a tag is kept: small letters, without the @ it is shown with. */
export const readTag = (typed: string) => typed.trim().replace(/^@/, '').toLowerCase();

/** Names that would pass for us, or for someone in charge: also with numbers or _ around them. */
const BLOCKED = [
  'admin',
  'administrator',
  'anonymous',
  'contact',
  'help',
  'info',
  'mod',
  'moderator',
  'official',
  'operator',
  'owner',
  'root',
  'security',
  'staff',
  'support',
  'system',
  'team',
  'user',
];

export type TagProblem = 'short' | 'long' | 'letters' | 'blocked';

/** Why this can't be a tag; undefined when it can. Whether it is free, only the server knows. */
export function tagProblem(tag: string): TagProblem | undefined {
  if (!/^[a-z0-9_]*$/.test(tag) || /^[^a-z]/.test(tag)) return 'letters';
  if (tag.length < TAG_LENGTH.min) return 'short';
  if (tag.length > TAG_LENGTH.max) return 'long';
  const bare = tag.replace(/[0-9_]/g, '');
  if (bare.includes('whitelark') || BLOCKED.includes(bare) || wordsProblem(tag)) return 'blocked';
}

const FIRST = 'quiet swift early snowy windy sunny misty mossy rocky frosty steady happy'.split(' ');
const SECOND = 'fox hare lynx otter raven eagle grouse marten summit ridge valley glacier'.split(' ');

/** A tag of random words, never made from the address. */
export function suggestTag(random: () => number = Math.random): string {
  const one = (list: string[]) => list[Math.floor(random() * list.length)]!;
  return `${one(FIRST)}_${one(SECOND)}_${10 + Math.floor(random() * 90)}`;
}

export function isAvatar(v: unknown): v is Avatar {
  if (typeof v !== 'object' || v === null) return false;
  if ('picture' in v)
    return (
      typeof v.picture === 'string' &&
      v.picture.length <= PICTURE.length &&
      v.picture.startsWith(PICTURE_START) &&
      /^[A-Za-z0-9+/]+=*$/.test(v.picture.slice(PICTURE_START.length))
    );
  const a = v as DrawnAvatar;
  return AVATAR_SYMBOLS.includes(a.symbol) && AVATAR_COLOURS.includes(a.colour);
}

/** A change as it came over the network, with nothing else along; 'tag' when only the tag can't be, undefined when it isn't one. */
export function readProfileChange(v: unknown): ProfileChange | 'tag' | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return;
  const { tag, avatar } = v as Record<string, unknown>,
    change: ProfileChange = {};
  if (avatar !== undefined) {
    if (avatar !== null && !isAvatar(avatar)) return;
    change.avatar =
      avatar && ('picture' in avatar ? { picture: avatar.picture } : { symbol: avatar.symbol, colour: avatar.colour });
  }
  if (tag !== undefined) {
    if (tag !== null && typeof tag !== 'string') return;
    if (tag !== null && tagProblem(tag)) return 'tag';
    change.tag = tag;
  }
  return change;
}
