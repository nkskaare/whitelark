// The last log lines, kept on this device (docs/PLAN-logging.md): in memory, and written to storage soon after, so
// they are still there after a reload or a crash. They never leave the device unless someone copies them. Pure, so it
// is tested without a browser (test/log.test.ts).
import type { Line } from '@whitelark/log';

/** A line, and how often the same one came within a short while. */
export type KeptLine = Line & { times?: number };

export const MAX_LINES = 300;
const MAX_AGE_MS = 7 * 86400e3,
  /** Characters in storage: a browser gives a site about five million, and routes and views need theirs. */
  MAX_SIZE = 300_000,
  /** A line repeats one of this many last ones: counted there, not added. */
  LOOK_BACK = 10;

const KEY = 'whitelark.log.lines';
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** The same fault. Its place in a batch, as in "Promise.all (index 28)", makes no difference. */
const same = (a: KeptLine, b: Line) => {
  const { time: _a, times: _n, ...x } = a,
    { time: _b, ...y } = b,
    text = (l: object) => JSON.stringify(l).replace(/\(index \d+\)/g, '');
  return text(x) === text(y);
};

export class Kept {
  private kept: KeptLine[];

  constructor(
    private store: Store,
    private now = Date.now,
  ) {
    this.kept = this.read();
  }

  private read(): KeptLine[] {
    try {
      const v = JSON.parse(this.store.getItem(KEY) ?? '[]');
      return Array.isArray(v) ? v.filter((l) => l && l.time > this.now() - MAX_AGE_MS) : [];
    } catch {
      return [];
    }
  }

  add(line: Line) {
    const again = this.kept.slice(-LOOK_BACK).findIndex((l) => same(l, line));
    if (again >= 0) {
      // To the end, with the newest time.
      const [l] = this.kept.splice(Math.max(0, this.kept.length - LOOK_BACK) + again, 1);
      this.kept.push({ ...l, time: line.time, times: (l.times ?? 1) + 1 });
    } else this.kept.push(line);
    if (this.kept.length > MAX_LINES) this.kept.splice(0, this.kept.length - MAX_LINES);
  }

  /** Oldest first. */
  lines(): readonly KeptLine[] {
    return this.kept;
  }

  save() {
    let text = JSON.stringify(this.kept);
    while (text.length > MAX_SIZE && this.kept.length > 1) {
      this.kept.splice(0, Math.ceil(this.kept.length / 4));
      text = JSON.stringify(this.kept);
    }
    try {
      this.store.setItem(KEY, text);
    } catch {
      /* full or private: kept in memory only */
    }
  }

  clear() {
    this.kept = [];
    try {
      this.store.removeItem(KEY);
    } catch {
      /* as above */
    }
  }
}

type Err = { type?: string; message?: string; stack?: string; code?: unknown; status?: unknown; cause?: Err };
const errText = (e: Err, indent = '  '): string =>
  [
    `${indent}${[e.type, e.message].filter(Boolean).join(': ')}${e.code === undefined ? '' : ` (${e.code})`}${e.status === undefined ? '' : ` [${e.status}]`}`,
    ...(e.stack ? e.stack.split('\n').map((l) => `${indent}  ${l}`) : []),
    ...(e.cause ? [`${indent}because of:`, errText(e.cause, `${indent}  `)] : []),
  ].join('\n');

/** Lines as text to read: time (UTC), level, message, fields, and the error under it. */
export const linesText = (lines: readonly KeptLine[]) =>
  lines
    .map(({ time, level, message, times, err, service: _s, version, ...fields }) => {
      const more = Object.entries(fields).map(([k, v]) => `${k}=${v}`);
      const head = `${new Date(time).toISOString().slice(0, 19).replace('T', ' ')} ${level.toUpperCase()} ${message}`;
      return [
        [head, ...more, ...(version ? [`(${version})`] : []), ...(times ? [`(${times} times)`] : [])].join('  '),
        ...(err ? [errText(err as Err)] : []),
      ].join('\n');
    })
    .join('\n');

/** The browser and system, short: "Safari 18, iOS". Enough to find a fault in one browser, and shared by many. */
export function browserName(agent: string): string {
  const find = (names: [RegExp, string][]) => {
    for (const [r, name] of names) {
      const m = r.exec(agent);
      if (m) return m[1] ? `${name} ${m[1]}` : name;
    }
    return undefined;
  };
  const browser = find([
    [/(?:Edg|EdgA|EdgiOS)\/(\d+)/, 'Edge'],
    [/(?:OPR|OPT)\/(\d+)/, 'Opera'],
    [/SamsungBrowser\/(\d+)/, 'Samsung Internet'],
    [/(?:Firefox|FxiOS)\/(\d+)/, 'Firefox'],
    [/(?:Chrome|CriOS)\/(\d+)/, 'Chrome'],
    [/Version\/(\d+)[\d.]*.* Safari\//, 'Safari'],
    [/AppleWebKit\/(\d+)/, 'WebKit'],
  ]);
  const system = find([
    [/(?:iPhone|iPad|iPod)/, 'iOS'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Mac OS X/, 'macOS'],
    [/CrOS/, 'ChromeOS'],
    [/Linux/, 'Linux'],
  ]);
  return `${browser ?? 'another browser'}, ${system ?? 'another system'}`;
}
