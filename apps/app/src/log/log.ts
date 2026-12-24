// The app's log (packages/log, docs/PLAN-logging.md). Its lines are kept on this device (kept.ts) and shown in the
// browser's console; nothing is sent anywhere. Someone who wants to tell us copies them (diagnostics.ts).
import { levelOf, type Fields, type Level } from '@whitelark/log';
import { browserLogger, toConsole } from '@whitelark/log/browser';
import { COMMIT, VERSION } from '../releaseNotes';
import { Kept } from './kept';

const storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = (() => {
  try {
    return localStorage;
  } catch {
    return { getItem: () => null, setItem: () => {}, removeItem: () => {} }; // blocked: this session only
  }
})();

export const kept = new Kept(storage);

const DEV = import.meta.env.DEV;
let saving: ReturnType<typeof setTimeout> | undefined;
/** Write the kept lines to storage now: an error may be the last thing that happens. */
export function saveLog() {
  clearTimeout(saving);
  saving = undefined;
  kept.save();
}

/** `localStorage['whitelark.log'] = 'debug'` and a reload shows and keeps everything (the dev server does). */
const level = levelOf(storage.getItem('whitelark.log'), DEV ? 'debug' : 'info');

export const log = browserLogger(
  { service: 'app', version: COMMIT ? `${VERSION} ${COMMIT}` : VERSION, level },
  (line) => {
    kept.add(line);
    if (line.level === 'error') saveLog();
    else saving ??= setTimeout(saveLog, 1000);
    if (DEV || line.level === 'error' || line.level === 'warn') toConsole(line);
  },
);

/** Given up on because nobody wants the answer any more: no failure. */
const isAbort = (e: unknown) =>
  typeof e === 'object' && e !== null && ['AbortError', 'CancelledError'].includes((e as Error).name);

/** The page is going (a reload, another address): the browser cuts its requests off, which is no failure. */
let leaving = false;

/** A request that failed, where the app carries on without. Offline that is as it should be: `debug`. */
export function requestFailed(message: string, fields: Fields, signal?: AbortSignal) {
  if (leaving || signal?.aborted || isAbort(fields.err)) return;
  const at: Exclude<Level, 'silent'> = navigator.onLine ? 'warn' : 'debug';
  log[at](message, fields);
}

/** What an error event says, as an error: a worker's has no error object, and one that didn't load says nothing. */
export const eventError = (e: Event): unknown => {
  const { error, message, filename, lineno, colno } = e as Partial<ErrorEvent>;
  if (error) return error;
  return {
    name: 'Error',
    message: message || 'it did not load',
    stack: filename ? `at ${filename}:${lineno}:${colno}` : undefined,
  };
};

/** The errors nobody caught. Called once, before anything is drawn. */
export function catchUncaught() {
  addEventListener('error', (e) => {
    // The browser's own notice that it put off a layout step: harmless, and it can come many times a second.
    if (e.message?.startsWith('ResizeObserver loop')) return;
    log.error('uncaught error', { err: eventError(e) });
  });
  addEventListener('unhandledrejection', (e) => {
    if (!isAbort(e.reason)) log.error('unhandled rejection', { err: e.reason });
  });
  // The phone may end the app any time it is hidden.
  addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && saveLog());
  addEventListener('pagehide', () => {
    leaving = true;
    saveLog();
  });
  // Chrome cuts the requests off before `pagehide`. The page may stay after all (a download): then on as before.
  addEventListener('beforeunload', () => {
    leaving = true;
    setTimeout(() => (leaving = false), 5000);
  });
  addEventListener('pageshow', () => (leaving = false)); // back again, from the browser's memory
}
