/// <reference path="./pino-browser.d.ts" />
// The log for the app and the Worker: pino's browser build, named outright, so the tests in Node run the same code.
import pino from 'pino/browser.js';
import { overPino, type Line, type Logger, type Options } from './index';

/** A log that hands each line to `write`, as an object. */
export function browserLogger(options: Options, write: (line: Line) => void): Logger {
  const { service, version, level = 'info' } = options;
  const own = version ? { service, version } : { service };
  return overPino(
    pino({
      level,
      messageKey: 'message',
      browser: { write: (line) => write({ ...own, ...line } as Line), formatters: { level: (level) => ({ level }) } },
    }),
    options,
  );
}

/** To the console by level, as an object: Cloudflare indexes its fields, and a browser's console unfolds it. */
export function toConsole(line: Line) {
  const to = line.level === 'error' || line.level === 'warn' || line.level === 'debug' ? line.level : 'log';
  console[to](line);
}
