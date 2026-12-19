// The release notes' file format (apps/app/release-notes/), read by the app at build time and by the release scripts
// (apps/app/scripts/). Pure: no DOM, no file system.
//
// A release, `release-notes/<id>.md`:
//
//   ---
//   title: Austria, first: the weather
//   date: 2026-12-18
//   infra:
//     refetch: [meteoswiss_icon_ch1, meteoswiss_icon_ch2]
//     note: The Alps sync now covers Austria.
//   ---
//   - One line for users per item.
//   - A long item may wrap: a line that doesn't start with "- " carries on the item above.
//
// A note for the next release, `release-notes/next/<change>.md`: the same, with no title or date, and the front matter
// only when there are infra marks. Front matter is a small part of YAML: `key: value`, one level of nesting by two
// spaces, `[a, b]` lists, true/false, and "quoted" strings (JSON) where a plain one won't do.

/** What a release asks of a self-hosted stack beyond new images; the app ignores it, the box acts on it. */
export type Infra = {
  /** Open-Meteo data sets to delete and fetch again (their sync's box changed). */
  refetch?: string[];
  /** For self-hosters: what changed, in plain words. */
  note?: string;
  /** Something a script can't do: the box holds on the older version until done by hand. */
  manual?: boolean;
};
export type Release = { id: string; date: string; title: string; items: string[]; infra?: Infra };
export type Fragment = { items: string[]; infra?: Infra };

/** A release id: two numbers (0.64), compared as numbers. */
export const ID = /^[0-9]+\.[0-9]+$/;
export const compareIds = (a: string, b: string) => {
  const [a1, a2] = a.split('.').map(Number),
    [b1, b2] = b.split('.').map(Number);
  return a1 - b1 || a2 - b2;
};
export const nextId = (id: string) => {
  const [major, minor] = id.split('.');
  return `${major}.${Number(minor) + 1}`;
};

type Value = string | boolean | string[] | { [key: string]: Value };

const scalar = (raw: string): string | boolean | string[] => {
  const v = raw.trim();
  if (v === 'true' || v === 'false') return v === 'true';
  if (v.startsWith('"')) return JSON.parse(v) as string;
  if (v.startsWith('[')) {
    if (!v.endsWith(']')) throw new Error(`a list must end with "]": ${v}`);
    const inner = v.slice(1, -1).trim();
    return inner ? inner.split(',').map((s) => String(scalar(s))) : [];
  }
  return v;
};

/** Splits a file into its front matter (parsed) and its body. */
export function splitFrontMatter(text: string): { meta: Record<string, Value>; body: string } {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[0] !== '---') return { meta: {}, body: text };
  const end = lines.indexOf('---', 1);
  if (end < 0) throw new Error('front matter has no closing "---"');
  const meta: Record<string, Value> = {};
  let nested: Record<string, Value> | undefined;
  for (const line of lines.slice(1, end)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = /^( *)([A-Za-z_][\w-]*):(?: (.*))?$/.exec(line);
    if (!m) throw new Error(`can't read front matter line: ${line}`);
    const [, indent, key, value = ''] = m;
    if (indent.length === 0) {
      if (value.trim()) {
        meta[key] = scalar(value);
        nested = undefined;
      } else meta[key] = nested = {};
    } else if (indent.length === 2 && nested) nested[key] = scalar(value);
    else throw new Error(`front matter nests by two spaces, one level: ${line}`);
  }
  return { meta, body: lines.slice(end + 1).join('\n') };
}

/** The items of a body: "- " starts one, other non-empty lines carry it on. */
export function parseItems(body: string): string[] {
  const items: string[] = [];
  for (const line of body.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('- ')) items.push(t.slice(2).trim());
    else if (items.length) items[items.length - 1] += ` ${t}`;
    else throw new Error(`text before the first "- " item: ${t}`);
  }
  return items;
}

function parseInfra(v: Value | undefined): Infra | undefined {
  if (v == null) return undefined;
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('infra must hold refetch, note or manual');
  const infra: Infra = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'refetch' && Array.isArray(x)) infra.refetch = x;
    else if (k === 'note' && typeof x === 'string') infra.note = x;
    else if (k === 'manual' && typeof x === 'boolean') infra.manual = x;
    else throw new Error(`infra: unknown or wrong field ${k}`);
  }
  return infra;
}

export function parseRelease(id: string, text: string): Release {
  const { meta, body } = splitFrontMatter(text);
  const { title, date } = meta;
  if (!ID.test(id)) throw new Error(`release id ${id}: two numbers, like 0.64`);
  if (typeof title !== 'string' || !title) throw new Error(`release ${id}: no title`);
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new Error(`release ${id}: date must be YYYY-MM-DD`);
  const items = parseItems(body);
  if (!items.length) throw new Error(`release ${id}: no items`);
  const infra = parseInfra(meta.infra);
  return infra ? { id, date, title, items, infra } : { id, date, title, items };
}

export function parseFragment(text: string): Fragment {
  const { meta, body } = splitFrontMatter(text);
  for (const k of Object.keys(meta))
    if (k !== 'infra') throw new Error(`a note for the next release has only infra in front matter, not ${k}`);
  const infra = parseInfra(meta.infra);
  return infra ? { items: parseItems(body), infra } : { items: parseItems(body) };
}

/** A plain string when YAML would read it back unchanged (so GitHub shows the front matter too), else quoted. */
const plain = (s: string) =>
  /^[^-?:,[\]{}#&*!|>'"%@`\s][^\n]*$/.test(s) &&
  !/\s$/.test(s) &&
  !/: | #|:$/.test(s) &&
  !/^(true|false|null|~|[\d.]+)$/.test(s)
    ? s
    : JSON.stringify(s);

export function formatRelease(r: Release): string {
  const head = ['---', `title: ${plain(r.title)}`, `date: ${r.date}`];
  if (r.infra) {
    head.push('infra:');
    if (r.infra.refetch) head.push(`  refetch: [${r.infra.refetch.join(', ')}]`);
    if (r.infra.note) head.push(`  note: ${plain(r.infra.note)}`);
    if (r.infra.manual != null) head.push(`  manual: ${r.infra.manual}`);
  }
  head.push('---');
  return [...head, ...r.items.map((it) => `- ${it}`), ''].join('\n');
}

/** Joins the notes for the next release into one release. */
export function joinFragments(fragments: Fragment[], id: string, date: string, title: string): Release {
  const items = fragments.flatMap((f) => f.items);
  const refetch = [...new Set(fragments.flatMap((f) => f.infra?.refetch ?? []))];
  const notes = fragments.map((f) => f.infra?.note).filter((n): n is string => !!n);
  const manual = fragments.some((f) => f.infra?.manual);
  const infra: Infra = {};
  if (refetch.length) infra.refetch = refetch;
  if (notes.length) infra.note = notes.join(' ');
  if (manual) infra.manual = true;
  const r: Release = { id, date, title, items };
  return Object.keys(infra).length ? { ...r, infra } : r;
}

/** The GitHub release's text: the items, then what self-hosters must know. */
export function releaseBody(r: Release): string {
  const out = r.items.map((it) => `- ${it}`);
  if (r.infra) {
    out.push('', '### For self-hosters', '');
    if (r.infra.note) out.push(r.infra.note, '');
    if (r.infra.refetch?.length)
      out.push(
        `Fetch these Open-Meteo data sets again (delete their folders, restart the server and the syncs): ${r.infra.refetch.map((d) => `\`${d}\``).join(', ')}.`,
        '',
      );
    if (r.infra.manual)
      out.push('**Needs a step by hand** before the stack moves to this version (see the note above).', '');
  }
  return out.join('\n').trimEnd() + '\n';
}
