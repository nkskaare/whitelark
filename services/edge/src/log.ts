// The Worker's log (packages/log): one line per answer that failed on our side, as an object, whose fields Cloudflare
// indexes. Not one per request: Cloudflare's own request log has those. The search text may be in a line
// (docs/PLAN-usage.md, decision 6); a place, a route and who asked may not, and packages/log keeps them out.
import type { Context } from 'hono';
import { routePath } from 'hono/route';
import { onNotice } from '@whitelark/adapters';
import { levelOf, type Fields, type Level } from '@whitelark/log';
import { browserLogger, toConsole } from '@whitelark/log/browser';
import { error, type App } from './http';

export const log = browserLogger({ service: 'edge', allow: ['search'] }, toConsole);
onNotice((message, about) => log.warn(message, about));

/** The level from the Worker's settings (`LOG_LEVEL`), which it has only with a request. */
export const setLevel = (text?: string) => void (log.level = levelOf(text, 'info'));

/** The error answer, and its line: `error` for what somebody should look at, `warn` for a source that is slow or busy. */
export function fail(
  c: Context<App>,
  level: Exclude<Level, 'silent'>,
  status: number,
  message: string,
  fields: Fields = {},
): Response {
  // The route's pattern, not the address: that holds the square, the route or the station asked for. Without what each
  // part must look like (`:z{\d{1,2}}`): `/api/tilesets/:name/:z/:x/:y`.
  const endpoint = routePath(c, -1).replace(/(:\w+)\{(?:[^{}]|\{[^{}]*\})*\}/g, '$1');
  log[level](message, { endpoint, status, ...fields });
  return error(status, message);
}
