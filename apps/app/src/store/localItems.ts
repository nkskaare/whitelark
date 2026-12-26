// The items in localStorage, under the keys they always had: `whitelark.routes`, `whitelark.views` and
// `whitelark.hearts` are lists, written whole; each setting has a key of its own (`whitelark.rail`). What sync must remember about them (the
// server's version, edits not sent, deletions) is beside them in `whitelark.items`, so that an app without sync reads
// the same data.
import type { SyncAnswer, SyncItem, SyncRefusal } from '@whitelark/core';
import type { Change, Item, Kind, ListKind, Server, SyncedItems } from './items';

type KeyValue = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
/** `rev`: the server's version we have. `edits`: how many of ours it hasn't got, `at`: when the last was made. */
type Mark = { rev: number; edits: number; at?: number; deleted?: true };
type Marks = Record<string, Mark>;
type Row = { id: string };

const LISTS = { route: 'whitelark.routes', view: 'whitelark.views', heart: 'whitelark.hearts' } as const;
const LIST_KINDS = Object.keys(LISTS) as ListKind[];
const MARKS = 'whitelark.items';
const SERVER = 'whitelark.sync';
/** The settings that are synced, one item each: what depends on the device's screen or power stays out. */
export const SETTINGS = ['theme', 'scales', 'rail', 'search', 'hiddenPeople', 'heartsSeen'] as const;
export type SettingId = (typeof SETTINGS)[number];
const settingKey = (id: string) => `whitelark.${id}`;
const isSetting = (id: string): id is SettingId => (SETTINGS as readonly string[]).includes(id);

const markKey = (kind: Kind, id: string) => `${kind}/${id}`;
const split = (key: string) => {
  const slash = key.indexOf('/');
  return [key.slice(0, slash) as Kind, key.slice(slash + 1)] as const;
};

export class LocalItems implements SyncedItems {
  private listeners = new Map<Kind, Set<() => void>>();
  private editListeners = new Set<() => void>();
  constructor(private kv: KeyValue) {}

  list(kind: Kind): Item[] {
    if (kind === 'setting')
      return SETTINGS.flatMap((id) => {
        const body = this.read<unknown>(settingKey(id));
        return body === undefined ? [] : [{ id, body }];
      });
    return this.rows(kind).map((body) => ({ id: body.id, body }));
  }

  get(kind: Kind, id: string) {
    if (kind === 'setting') return isSetting(id) ? this.read<unknown>(settingKey(id)) : undefined;
    return this.rows(kind).find((r) => r.id === id);
  }

  put(kind: Kind, id: string, body: unknown) {
    this.write(kind, id, body);
    this.markEdited(kind, id);
  }

  remove(kind: Kind, id: string) {
    this.erase(kind, id);
    this.markEdited(kind, id, true);
  }

  arrange(kind: Kind, ids: string[]) {
    if (kind === 'setting') return;
    const rows = this.rows(kind),
      place = new Map(ids.map((id, i) => [id, i])),
      at = (r: { id: string }) => place.get(r.id) ?? ids.length;
    const sorted = [...rows].sort((a, b) => at(a) - at(b));
    if (sorted.some((r, i) => r !== rows[i])) this.kv.setItem(LISTS[kind], JSON.stringify(sorted));
  }

  onElsewhere(kind: Kind, f: () => void) {
    const set = this.listeners.get(kind) ?? new Set();
    this.listeners.set(kind, set.add(f));
    return () => void set.delete(f);
  }

  /** Another tab wrote this key (the browser's `storage` event). A tab keeps its own settings, as it always did. */
  writtenElsewhere(key: string | null) {
    for (const kind of LIST_KINDS) if (key === LISTS[kind]) this.tell(kind);
  }

  changes(): Change[] {
    const marks = this.marks();
    const kept = ([...LIST_KINDS, 'setting'] as const).flatMap((kind) =>
      this.list(kind).flatMap(({ id, body }): Change[] => {
        const m = marks[markKey(kind, id)] ?? { rev: 0, edits: 0 };
        return m.rev && !m.edits ? [] : [{ kind, id, body, deleted: false, rev: m.rev, at: m.at ?? 0, edit: m.edits }];
      }),
    );
    const gone = Object.entries(marks).flatMap(([key, m]): Change[] => {
      if (!m.deleted) return [];
      const [kind, id] = split(key);
      return [{ kind, id, deleted: true, rev: m.rev, at: m.at ?? 0, edit: m.edits }];
    });
    return [...gone, ...kept]; // deletions first: they make room in the account
  }

  onEdited(f: () => void) {
    this.editListeners.add(f);
    return () => void this.editListeners.delete(f);
  }

  apply(sent: Change[], answer: SyncAnswer) {
    const marks = this.marks(),
      refused: { change: Change; why: SyncRefusal }[] = [],
      theirs: SyncItem[] = [],
      copies: Row[] = [];
    sent.forEach((change, i) => {
      const result = answer.results[i],
        key = markKey(change.kind, change.id),
        m = marks[key] ?? { rev: 0, edits: 0 },
        since = m.edits !== change.edit;
      if (!result) return;
      if ('refused' in result) refused.push({ change, why: result.refused });
      else if ('rev' in result) {
        if (since) marks[key] = { ...m, rev: result.rev };
        else if (change.deleted) delete marks[key];
        else marks[key] = { rev: result.rev, edits: 0 };
      } else {
        const ours =
          change.kind === 'route' ? (this.get('route', change.id) as (Row & { name: string }) | undefined) : undefined;
        if (ours) copies.push({ ...ours, id: crypto.randomUUID(), name: `${ours.name} (copy)` } as Row);
        // A view or setting edited again meanwhile: that edit is the newest, and goes up next.
        else if (since) return;
        delete marks[key];
        theirs.push(result.newer);
      }
    });
    // An item with an edit of ours that waits is left: the server answers with its version when that edit is sent.
    for (const item of answer.items) {
      const m = marks[markKey(item.kind, item.id)];
      if (!m || (!m.edits && m.rev < item.rev)) theirs.push(item);
    }

    // One read and one write of each list, however many items.
    const changed = new Set<Kind>();
    for (const kind of LIST_KINDS) {
      const news = theirs.filter((t) => t.kind === kind),
        extra = kind === 'route' ? copies : [];
      if (!news.length && !extra.length) continue;
      const rows = new Map(this.rows(kind).map((r) => [r.id, r]));
      for (const t of news)
        if (t.deleted) rows.delete(t.id);
        else rows.set(t.id, { ...(t.body as object), id: t.id });
      for (const c of extra) rows.set(c.id, c);
      this.kv.setItem(LISTS[kind], JSON.stringify([...rows.values()]));
      changed.add(kind);
    }
    for (const t of theirs) {
      const key = markKey(t.kind, t.id);
      if (t.kind === 'setting') {
        // A setting this version of the app doesn't know: left where it is, on the server.
        if (!isSetting(t.id) || t.deleted) continue;
        this.kv.setItem(settingKey(t.id), JSON.stringify(t.body));
        changed.add('setting');
      }
      if (t.deleted) delete marks[key];
      else marks[key] = { rev: t.rev, edits: 0 };
    }
    this.kv.setItem(MARKS, JSON.stringify(marks));
    this.kv.setItem(SERVER, JSON.stringify({ user: answer.user, seen: answer.seen, at: Date.now() } satisfies Server));
    for (const kind of changed) this.tell(kind);
    return refused;
  }

  onServer(kind: Kind, id: string) {
    return !!this.marks()[markKey(kind, id)]?.rev;
  }

  server() {
    return this.read<Server>(SERVER);
  }

  startOver(user?: string) {
    // Hearts are an account's, not the device's. With no account before, they were given since signing in to this one.
    if (this.server()) this.takeOff(['heart']);
    const kept = Object.entries(this.marks()).flatMap(([key, m]): [string, Mark][] =>
      m.deleted || split(key)[0] === 'setting' ? [] : [[key, { ...m, rev: 0 }]],
    );
    this.kv.setItem(MARKS, JSON.stringify(Object.fromEntries(kept)));
    if (user) this.kv.setItem(SERVER, JSON.stringify({ user, seen: 0 } satisfies Server));
    else this.kv.removeItem(SERVER);
  }

  takeOff(kinds: ListKind[]) {
    const server = this.server();
    for (const kind of kinds) this.kv.removeItem(LISTS[kind]);
    this.changeMarks((marks) => {
      for (const key of Object.keys(marks)) if ((kinds as Kind[]).includes(split(key)[0])) delete marks[key];
    });
    // Signing in again must bring them all back.
    if (server) this.kv.setItem(SERVER, JSON.stringify({ ...server, seen: 0 } satisfies Server));
    for (const kind of kinds) this.tell(kind);
  }

  private tell(kind: Kind) {
    for (const f of this.listeners.get(kind) ?? []) f();
  }

  private write(kind: Kind, id: string, body: unknown) {
    if (kind === 'setting') {
      if (isSetting(id)) this.kv.setItem(settingKey(id), JSON.stringify(body));
      return;
    }
    const rows = this.rows(kind),
      row = { ...(body as object), id },
      i = rows.findIndex((r) => r.id === id);
    if (i < 0) rows.push(row);
    else rows[i] = row;
    this.kv.setItem(LISTS[kind], JSON.stringify(rows));
  }

  private erase(kind: Kind, id: string) {
    if (kind === 'setting') {
      if (isSetting(id)) this.kv.removeItem(settingKey(id));
    } else this.kv.setItem(LISTS[kind], JSON.stringify(this.rows(kind).filter((r) => r.id !== id)));
  }

  private rows(kind: ListKind): Row[] {
    const rows = this.read<unknown>(LISTS[kind]);
    return Array.isArray(rows) ? rows.filter((r) => typeof r?.id === 'string') : [];
  }

  private marks() {
    return this.read<Marks>(MARKS) ?? {};
  }

  private changeMarks(f: (marks: Marks) => void) {
    const marks = this.marks();
    f(marks);
    this.kv.setItem(MARKS, JSON.stringify(marks));
  }

  private markEdited(kind: Kind, id: string, deleted = false) {
    this.changeMarks((marks) => {
      const key = markKey(kind, id),
        { rev, edits } = marks[key] ?? { rev: 0, edits: 0 };
      marks[key] = { rev, edits: edits + 1, at: Date.now(), ...(deleted ? { deleted } : {}) };
    });
    for (const f of this.editListeners) f();
  }

  private read<T>(key: string): T | undefined {
    try {
      const s = this.kv.getItem(key);
      return s === null ? undefined : (JSON.parse(s) as T);
    } catch {
      return undefined; // storage blocked, or not ours
    }
  }
}
