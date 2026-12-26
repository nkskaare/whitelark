// One round of sync (docs/PLAN-accounts.md, "Sync"): sends what waits on the device and gets what others changed, until
// both sides have the same. When it runs is syncing.ts's business.
import {
  isSyncBody,
  itemLimit,
  SYNC_LIMITS,
  type SyncAnswer,
  type SyncRefusal,
  type SyncRequest,
} from '@whitelark/core';
import type { Change, SyncedItems } from '../store/items';

export type Refused = { change: Change; why: SyncRefusal };

export async function syncOnce(
  items: SyncedItems,
  ask: (req: SyncRequest) => Promise<SyncAnswer | { other: string }>,
  /** Whether it may still go on: not signed out or in an offline pack since. */
  may: () => boolean,
): Promise<Refused[]> {
  const refused = new Map<string, Refused>();
  const refuse = (r: Refused) => refused.set(`${r.change.kind}/${r.change.id}/${r.change.edit}`, r);
  // Enough for a full account; an end, in case two sides never agree.
  for (let round = 0; round < 200 && may(); round++) {
    const waiting = items
      .changes()
      .filter((c) => !refused.has(`${c.kind}/${c.id}/${c.edit}`))
      .filter((change) => {
        const why = change.deleted ? undefined : hopeless(change);
        if (why) refuse({ change, why });
        return !why;
      });
    const { user, seen } = items.server() ?? { user: '', seen: 0 };
    // Before the first sync with an account nothing is sent: starting over decides what goes before what.
    const sent = user ? batch(waiting) : [];
    const answer = await ask({ user, since: seen, changes: sent.map(({ edit: _, ...c }) => c) });
    if (!may()) break;
    if ('other' in answer) {
      items.startOver(answer.other);
      continue;
    }
    items.apply(sent, answer).forEach(refuse);
    const left = items.changes().some((c) => !refused.has(`${c.kind}/${c.id}/${c.edit}`));
    if (!answer.more && !left) break;
  }
  return [...refused.values()];
}

/** What the server would refuse for certain: not sent at all. */
function hopeless({ kind, id, body }: Change): SyncRefusal | undefined {
  if (!isSyncBody(kind, id, body)) return 'invalid';
  if (JSON.stringify(body).length > itemLimit(kind)) return 'large';
}

/** As many as fit in one request. */
function batch(changes: Change[]): Change[] {
  let size = 0;
  const end = changes.findIndex((c, i) => {
    size += JSON.stringify(c.body ?? null).length;
    return i >= SYNC_LIMITS.changes || (i > 0 && size > SYNC_LIMITS.request);
  });
  return end < 0 ? changes : changes.slice(0, end);
}
