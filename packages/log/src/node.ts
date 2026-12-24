// The log for the Node services: pino's own build, one JSON line per event on stdout (Docker), or readable and in
// colour in a terminal (pino-pretty).
import pino from 'pino';
import pretty from 'pino-pretty';
import { levelOf, overPino, type Logger, type Options, type Pino } from './index';

/** What pino writes its lines to: stdout, or the tests' own. */
type Out = { write(line: string): void };

const stdout = (): Out =>
  process.stdout.isTTY
    ? pretty({ sync: true, messageKey: 'message', translateTime: 'SYS:HH:MM:ss', ignore: 'service,version' })
    : pino.destination({ sync: true }); // sync: the last line before a crash gets out

/** A service's log. `LOG_LEVEL` sets the level (default info). */
export function nodeLogger(options: Options, out: Out = stdout()): Logger {
  const { service, version, level = levelOf(process.env.LOG_LEVEL, 'info') } = options;
  return overPino(
    pino(
      {
        level,
        messageKey: 'message',
        base: version ? { service, version } : { service },
        // Already reduced (clean.ts): pino's own would flatten its type and cause.
        serializers: { err: (e) => e },
        formatters: { level: (level) => ({ level }) },
      },
      out,
    ) as Pino,
    options,
  );
}

/** An error nobody caught: a line, then the process ends with an error, as it would have without this. */
export function logUncaught(log: Logger) {
  process.on('uncaughtException', (err) => {
    log.error('uncaught error, stopping', { err });
    process.exit(1);
  });
}
