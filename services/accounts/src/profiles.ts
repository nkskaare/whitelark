// Tags and avatars, in the accounts' database (docs/PLAN-accounts.md, "A tag and an avatar"). Kept apart from the synced
// items because a tag is one person's only: the server decides, not the device.
import { isAvatar, type Avatar, type DrawnAvatar, type Profile, type ProfileChange } from '@whitelark/core/src/profile';

export interface ProfileStore {
  of(user: string): Promise<Profile>;
  /** Changes what `change` names, all or nothing; 'taken' when someone else has the tag, 'needed' when shared routes are credited to it. */
  change(user: string, change: ProfileChange): Promise<Profile | 'taken' | 'needed'>;
}

export type AvatarRow = { symbol: string | null; colour: string | null; picture: string | null };
type Row = AvatarRow & { tag: string | null; state: 'hidden' | 'removed' | null };

export function avatarOf(row: AvatarRow | null): { avatar?: Avatar } {
  const avatar = row?.picture ? { picture: row.picture } : { symbol: row?.symbol, colour: row?.colour };
  return isAvatar(avatar) ? { avatar } : {};
}

export const d1Profiles = (db: D1Database): ProfileStore => {
  const of = async (user: string): Promise<Profile> => {
    const row = await db
      .prepare('SELECT tag, symbol, colour, picture, state FROM profiles WHERE "user" = ?1')
      .bind(user)
      .first<Row>();
    return { ...(row?.tag && { tag: row.tag }), ...avatarOf(row), ...(row?.state && { refused: row.state }) };
  };
  return {
    of,
    async change(user, { tag, avatar }) {
      if (tag === null && (await db.prepare('SELECT 1 FROM shared WHERE "user" = ?1').bind(user).first()))
        return 'needed';
      const writes: D1PreparedStatement[] = [];
      if (tag !== undefined)
        // A new one after a moderator took the last away: shown again. While hidden, a moderator looks first.
        writes.push(
          db
            .prepare(
              `UPDATE profiles SET tag = ?2, state = CASE WHEN state = 'removed' AND ?2 IS NOT NULL THEN NULL ELSE state END
               WHERE "user" = ?1`,
            )
            .bind(user, tag),
        );
      if (avatar !== undefined) {
        const { symbol, colour, picture }: Partial<DrawnAvatar & { picture: string }> = avatar ?? {};
        writes.push(
          db
            .prepare('UPDATE profiles SET symbol = ?2, colour = ?3, picture = ?4 WHERE "user" = ?1')
            .bind(user, symbol ?? null, colour ?? null, picture ?? null),
        );
      }
      if (writes.length)
        try {
          // A batch is one transaction, and the table lets a tag be there once: two asking at the same time can't both get it.
          await db.batch([db.prepare('INSERT OR IGNORE INTO profiles ("user") VALUES (?1)').bind(user), ...writes]);
        } catch (e) {
          const other =
            tag && (await db.prepare('SELECT 1 FROM profiles WHERE tag = ?1 AND "user" <> ?2').bind(tag, user).first());
          if (other) return 'taken';
          throw e;
        }
      return of(user);
    },
  };
};
