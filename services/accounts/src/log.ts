// The accounts Worker's log (packages/log): one line per answer that failed, as an object, whose fields Cloudflare indexes.
// Never who asked, an address or what was sent; packages/log keeps those out too.
import type { Context } from 'hono';
import { matchedRoutes } from 'hono/route';
import { levelOf } from '@whitelark/log';
import { browserLogger, toConsole } from '@whitelark/log/browser';

export const log = browserLogger({ service: 'accounts' }, toConsole);

/** The level from the Worker's settings (`LOG_LEVEL`), which it has only with a request. */
export const setLevel = (text?: string) => void (log.level = levelOf(text, 'info'));

/** The route's pattern, not the address: that may hold somebody's id. `*` only where nothing else matched. */
export const endpointOf = (c: Context) => {
  const paths = matchedRoutes(c).map((r) => r.path);
  return (paths.filter((p) => !p.endsWith('*')).at(-1) ?? paths.at(-1) ?? '').replace(
    /(:\w+)\{(?:[^{}]|\{[^{}]*\})*\}/g,
    '$1',
  );
};
