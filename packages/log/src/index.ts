// The log's interface, shared by the app, the Worker and the services (docs/PLAN-logging.md). pino writes the lines;
// only browser.ts and node.ts know it. Every line goes through clean.ts first, so nothing about a person gets in.
import { clean, cleanText, type Extra, type Fields } from './clean';

export { cleanText, type Extra, type Fields } from './clean';

export const LEVELS = ['debug', 'info', 'warn', 'error', 'silent'] as const;
/** error: broken, somebody should look. warn: went wrong, carried on. info: worth knowing later. debug: developing. */
export type Level = (typeof LEVELS)[number];

type Write = (message: string, fields?: Fields) => void;
export interface Logger {
  debug: Write;
  info: Write;
  warn: Write;
  /** The message is a fixed sentence, so that equal errors group; what varies goes in the fields (`err`: the error). */
  error: Write;
  /** The same log with these fields on every line. */
  child(fields: Fields): Logger;
  /** Shared by a log and all its children: setting it on one sets it on all. */
  level: Level;
}

export type Options = {
  service: 'app' | 'accounts' | 'edge' | 'conditions' | 'ingest' | 'wind';
  version?: string;
  level?: Level;
  /** Fields only this program may write (clean.ts, EXTRA). */
  allow?: Extra[];
};

/** A line as it is written. */
export type Line = { time: number; level: Level; service: string; message: string } & Record<string, unknown>;

/** A level by name (an environment variable, a setting), or the fallback when it isn't one. */
export const levelOf = (text: string | null | undefined, fallback: Level): Level =>
  LEVELS.includes(text as Level) ? (text as Level) : fallback;

/** What we use of pino, the same in both its builds. */
export type Pino = { level: string } & Record<Exclude<Level, 'silent'>, (fields: object, message: string) => void>;

/** Our interface over a pino. A log line never throws: it is often written where something has already failed. */
export function overPino(pino: Pino, { allow = [] }: Options, bound: Fields = {}): Logger {
  const at =
    (level: Exclude<Level, 'silent'>): Write =>
    (message, fields) => {
      try {
        pino[level](clean({ ...bound, ...fields }, allow), cleanText(message));
      } catch {
        /* nowhere to say so */
      }
    };
  return {
    debug: at('debug'),
    info: at('info'),
    warn: at('warn'),
    error: at('error'),
    child: (fields) => overPino(pino, { allow } as Options, { ...bound, ...fields }),
    get level() {
      return pino.level as Level;
    },
    set level(l) {
      pino.level = l;
    },
  };
}
