// What may be in a log line (docs/PLAN-logging.md, "What must never be in a line"). Two layers:
// 1. Only the fields listed here get through. Others are left out, their names in `dropped`.
// 2. Free text (messages, stacks, search) loses what looks like a place, a person or a secret. This works by patterns
//    and can miss: keep a person's data out of our own errors' messages.

/** Every field a line may have, and what it holds. Add one only if it can't say who someone is or where they are. */
const FIELDS = {
  /** The error, reduced to its type, message, stack, code, status and cause. */
  err: 'error',
  /** Which piece of the program: "map", "stations". */
  part: 'text',
  /** A route's pattern (`/api/search/:region/:text`), never the address asked for. */
  endpoint: 'text',
  /** An HTTP status. */
  status: 'number',
  /** Time taken. */
  ms: 'number',
  /** How many: of what the message is about. */
  count: 'number',
  bytes: 'number',
  /** What a build of tiles did, and the time of its stages. */
  fetched: 'number',
  fitted: 'number',
  empty: 'number',
  calls: 'number',
  msFetch: 'number',
  msFit: 'number',
  msAloft: 'number',
  msWrite: 'number',
  /** Ids from our own lists. */
  source: 'text',
  region: 'text',
  model: 'text',
  run: 'text',
  product: 'text',
  /** The bucket or folder a service writes to. */
  store: 'text',
  /** Why, in our own words. */
  reason: 'text',
} as const;

/** Allowed for one program only: the Worker's search text, the builder's tiles (no person is behind those). */
const EXTRA = { search: 'text', tile: 'tile' } as const;
export type Extra = keyof typeof EXTRA;

type Value<K> = K extends 'error' ? unknown : K extends 'number' ? number : string;
type Known = typeof FIELDS & typeof EXTRA;
export type Fields = { [K in keyof Known]?: Value<Known[K]> };

const MAX_TEXT = 500,
  MAX_FRAMES = 20,
  MAX_CAUSES = 3;

/** An address without what says where or who: no query, no login, no numbers in its path (tile numbers are a place). */
function cleanAddress(address: string): string {
  // A stack's address ends in :line:column, also after a dev server's "?t=…".
  const place = /\.\w+(?:\?[^:]*)?(:\d+:\d+)$/.exec(address)?.[1] ?? '';
  return (
    address
      .slice(0, address.length - place.length)
      .replace(/[?#].*$/, '')
      .replace(/^(\w[\w+.-]*:\/\/)[^/@]*@/, '$1')
      // What was searched for, and which route or station was opened.
      .replace(/(\/api\/search\/\w+\/|\/api\/routes\/[\w-]+\/route\/|\/stations\/)(?!:).+$/, '$1[…]')
      .replace(/\/-?\d+(?:[.,]-?\d+)*(?=[/@.]|$)/g, '/#') + place
  );
}

/** Text without places, people and secrets. */
export function cleanText(text: string, max = MAX_TEXT): string {
  return (
    text
      .slice(0, 4 * max)
      .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>()[\]]+/gi, cleanAddress)
      .replace(/(?<![\w/#.:\]])\/api\/[^\s"'`<>()[\]]*/g, cleanAddress)
      // This machine's own folders.
      .replace(/\/(?:Users|home)\/[^/\s]+\//g, '~/')
      .replace(/\bMozilla\/\d.*/g, '[agent]')
      .replace(/\bbearer\s+\S+/gi, '[token]')
      .replace(
        /\b([\w-]*(?:token|cookie|session|authorization|password|secret|api[_-]?key))(["']?\s*[:=]\s*).+/gi,
        '$1$2[token]',
      )
      .replace(/[^\s@<>"'(),;:=/]+(?:@|%40)[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi, '[email]')
      .replace(
        /(?<![\w:])(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){7}|(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?)(?![\w:])/gi,
        '[ip]',
      )
      .replace(/(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?![\w.]*\.\d)/g, '[ip]')
      // Tokens and ids: long, with letters and digits.
      .replace(/[\w-]{20,}/g, (t) => (/\d.*\d/.test(t) && /[a-z]/i.test(t) ? '[token]' : t))
      // Coordinates: a tile's numbers, numbers in a row, a named one, degrees, or a number with three decimals.
      .replace(/(?<![\w/])\d{1,2}\/\d+\/\d+(?![\w/])/g, '[n]')
      .replace(/(?<![\w.])-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?)+(?![\w])/g, '[n]')
      .replace(/\b(lat|lon|lng|latitude|longitude|north|south|east|west)(["']?\s*[:= ]\s*)-?\d+(?:\.\d+)?/gi, '$1$2[n]')
      .replace(/-?\d+(?:\.\d+)?\s*°(?:\s*[\d.]+['′]?(?:\s*[\d.]+["″]?)?)?/g, '[n]')
      .replace(/(?<![\w.@+-])-?\d{1,3}\.\d{3,}(?!\w*\.\d)/g, '[n]')
      // Sign-in codes and grid coordinates, but not a stack's line and column.
      .replace(/(\.\w+:\d+:\d+)|\b\d{3}[ -]?\d{3,}\b/g, (_, place?: string) => place ?? '[n]')
      .slice(0, max)
  );
}

const isFrame = (line: string) => /^\s*at\s/.test(line) || /@.*:\d+:\d+$/.test(line);

/** Only the frames: a stack starts with the message, which may run over several lines. */
const cleanStack = (stack: string) =>
  stack
    .split('\n')
    .filter(isFrame)
    .slice(0, MAX_FRAMES)
    .map((l) => cleanText(l.trim()))
    .join('\n');

type CleanError = {
  type: string;
  message?: string;
  code?: string | number;
  status?: number;
  stack?: string;
  cause?: CleanError;
};

/** An error's known fields. Whatever else it carries (an answer's body, the data at hand) stays out. */
function cleanError(e: unknown, depth = 0): CleanError {
  if (typeof e === 'string') return { type: 'string', message: cleanText(e) };
  if (typeof e !== 'object' || e === null) return { type: String(e === null ? e : typeof e) };
  const { name, message, stack, code, status, cause } = e as Record<string, unknown>;
  const type = typeof name === 'string' && name !== 'Error' ? name : (e.constructor?.name ?? 'object');
  const out: CleanError = { type: cleanText(type, 60) };
  if (typeof message === 'string')
    // A JSON error quotes the text it failed on, which could be a route or a view: the quote goes.
    out.message = cleanText(name === 'SyntaxError' ? message.replace(/["'`][^]*["'`]/, '[…]') : message);
  if (typeof code === 'string') out.code = cleanText(code, 60);
  // Old DOMException codes are small numbers; anything longer could be a sign-in code.
  else if (typeof code === 'number' && Math.abs(code) < 100_000) out.code = code;
  if (typeof status === 'number') out.status = status;
  if (typeof stack === 'string') out.stack = cleanStack(stack);
  if (cause !== undefined && depth < MAX_CAUSES) out.cause = cleanError(cause, depth + 1);
  return out;
}

const kindOf = (key: string, allow: readonly Extra[]) =>
  Object.hasOwn(FIELDS, key)
    ? FIELDS[key as keyof typeof FIELDS]
    : allow.includes(key as Extra)
      ? EXTRA[key as Extra]
      : undefined;

/** The fields that may be written, cleaned. */
export function clean(fields: Fields, allow: readonly Extra[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = {},
    dropped: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    const kind = kindOf(key, allow);
    if (kind === 'error') out[key] = cleanError(value);
    else if (kind === 'number' && typeof value === 'number') out[key] = value;
    else if (kind === 'text' && typeof value === 'string') out[key] = cleanText(value, 200);
    else if (kind === 'tile' && typeof value === 'string' && /^[\w/.-]{1,40}$/.test(value)) out[key] = value;
    else dropped.push(/^[a-z]{1,20}$/i.test(key) ? key : '?');
  }
  if (dropped.length) out.dropped = dropped.slice(0, 10).join(' ');
  return out;
}
