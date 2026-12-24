# Plan: logging

Status: written 2026-12-23, all decisions confirmed the same day. Steps 1 to 4 are built, and
the app was checked in the browser on 2026-12-24 with errors thrown on purpose. Step 5 is left for after a deploy.

When something breaks, know what and why: in the app on someone's phone, in the Worker, and in the services that build
the data. One structured line per error, with [pino](https://github.com/pinojs/pino), and nothing in it about who the
person is, where they are or what they plan.

## What there is today

- **The app** writes no log, and has no React error boundary: an error while drawing any part removes everything, map
  included, and leaves a blank page. `index.html` does catch uncaught errors and rejections, but only by showing a red box
  with the raw text and stack over the map, made for development. Nothing is kept.
- **Many failures leave no trace.** Tiles, core files, stations and search turn a failed request into "nothing here"
  (`.catch(() => undefined)`), which is right for the person and useless for finding the cause. The two workers have no
  `onerror`: if one can't start, what waits for it waits for ever.
- **The Worker** has four `console.error` calls. Several of its error answers write nothing: a source that is too slow
  (504) or busy (503), a map provider or the wind service that doesn't answer (502).
- **The services** print sentences for a person to read (`✓ met-nordic …`, `✗ …`): 27 calls in the builder, 7 in
  `ingest`, 1 in `wind`. Most keep the error's message and drop its stack, and often its cause. `wind` answers with the
  error and writes nothing.
- **Addresses end up in messages.** `HttpError` puts 120 letters of the address and 200 of the answer in its message, and
  the whole answer in `body`. An address can hold a coordinate.

## Tried: pino 10.4.0

MIT, as are its dependencies. Tried 2026-12-23 in Wrangler's local runtime, in Node and in a browser bundle:

| Where        | What we get                                                                                                                                                    |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Worker**   | Wrangler picks pino's **browser build**, which runs as it is, without Node compatibility. It calls `console.error`, `.warn` or `.log` with an object, by level |
| **App**      | The same build: 14.6 KB, **5.4 KB gzipped**, on top of 884 KB (0.6 %). With our own code, once built: 10.6 KB (1.2 %)                                          |
| **Services** | pino's normal build, one JSON line per event on stdout                                                                                                         |

**Cloudflare:** its documentation says logged objects have their fields extracted and indexed, and that lines at error
level are errors. So we give the console an object, not text. Whether a field can be searched for can only be seen on
the live site; that check is left for after a deploy.

**Three things to work around,** all in one place (`packages/log`):

- The browser build loses the error in `log.error(err, 'text')`: the line comes out with the text only.
- Both builds copy every field of an error, so `HttpError`'s `body` goes along. The Node build also flattens a cleaned error a second
  time, and its cause is lost.
- pino's `redact` hides fields by name. It can't find a coordinate inside a message.

## How

### One small interface

A new package, `packages/log`:

```ts
interface Logger {
  debug / info / warn / error(message: string, fields?: Fields): void;
  child(fields: Fields): Logger;
  level: Level; // 'debug' | 'info' | 'warn' | 'error' | 'silent'
}
```

- pino sits behind it, in two files: `browser.ts` (the app and the Worker) and `node.ts` (the services). Nothing else
  imports pino.
- The message is a fixed sentence ("search source failed"); what varies goes in fields, so equal errors group together.
- `packages/core`, `adapters` and `windmodel` never log. The two `console.warn` calls in `adapters` become an optional
  callback that the caller connects to its log.

### Levels

| Level   | For                                          | Example                             |
| ------- | -------------------------------------------- | ----------------------------------- |
| `error` | Something is broken and somebody should look | An exception; a build that failed   |
| `warn`  | It went wrong, and the program carried on    | One source of several failed; a 504 |
| `info`  | Worth knowing afterwards                     | A run was built; the app started    |
| `debug` | Only while developing                        | A failed request while offline      |

Default `info`. Set it with `LOG_LEVEL` in the services and the Worker, and in the app with
`localStorage['whitelark.log'] = 'debug'` (the dev server starts at `debug`).

### Fields

`time`, `level`, `service` (`app`, `edge`, `conditions`, `ingest`, `wind`), `version`, `message`, `err` (`type`,
`message`, `stack`, `code`, `status`, `cause`), and where they apply: `part` (which piece of the program), `endpoint`
(the route's pattern, `/api/search/:region/:text`, never the address), `status`, `ms`, `source`, `region`, `model`,
`run`, `product`, `count`. The Worker also has `search`; the builder has `tile`.

### What must never be in a line

IP addresses, User-Agent, e-mail addresses, codes, tokens and cookies, coordinates and boxes, and what is in a route or a
view. Two layers, both tested:

1. **Only fields on the list get through.** TypeScript refuses others, and at run time they are left out, with their names in
   `dropped` so that the developer sees it. A new field has to be added on purpose. No request, response or header object
   is ever logged.
2. **Free text is cleaned** (an error's message and stack, `search`): the query is cut off addresses and the
   numbers in their path hidden (tile numbers are a place), and e-mail addresses, IP addresses, decimal numbers that look
   like coordinates, six-digit codes and long tokens become `[…]`. From an error only the fields above are taken, so `body` is out. A JSON
   error quotes the text it failed on, which could be a route: the quote goes.

Layer 2 works by patterns and can miss. Layer 1 is what we lean on; for the same reason our own errors shouldn't
have a person's data in their message. **Search text** is allowed in the Worker's log only (`docs/PLAN-usage.md`, decision 6).
**Tile numbers** are allowed in the builder only: it works through whole countries, and no person is behind them.

### The app

- **A page in place of the blank one:** an error boundary round the whole app. It says that Whitelark stopped and that saved
  routes, views and maps are still on the device, with "Reload", "Reload with the standard view" (if what was last on the map is what
  breaks it) and "Copy diagnostics".
- **A smaller one** round the cards, the side panel and the settings: that part says it failed, with "Try again", and the map
  stays.
- **What is caught:** drawing errors, uncaught errors and rejections, failed queries (one place: TanStack Query's
  cache), failed requests where they are swallowed today, MapLibre's `error` event, the two workers, and an app that can't start (an old browser, a
  file that didn't load): the script in `index.html` stays for that, but with plain words in place of the
  stack.
- **Being offline is not an error:** failed requests without a connection are `debug`. The same line again and again becomes one with a
  count, so that a dead service doesn't push out the rest.
- **Kept on the device:** the last 300 lines, at most 7 days, in `localStorage`, so they survive a reload and a crash.
- **Settings → Advanced → Diagnostics:** "Copy diagnostics", "Show" (the exact text) and "Clear". Above the lines it says:
  version and commit, web or iOS, browser and system in short form ("Safari 18, iOS"), screen size, graphics card support, storage used,
  online or not, and whether a pack is open (not which).
- **The browser's console** gets the same lines; in the built app only `warn` and up.
- **Minified stacks:** the built app's stacks say `index-BUePHtaZ.js:1:234567`. A script, `pnpm --filter @whitelark/app where <stack line>`,
  rebuilds with source maps and prints the file and line. No maps are deployed.

### Does anything leave the device?

| Option                                     | For                                  | Against                                                                                    |
| ------------------------------------------ | ------------------------------------ | ------------------------------------------------------------------------------------------ |
| **A. Never; people copy it** (recommended) | Nothing to promise, guard or pay for | We hear only from those who bother to write                                                |
| B. A "Send report" button, shown the text  | One tap; every sending is a choice   | An open endpoint anyone can post to: limits on size and rate, and a line in the disclaimer |
| C. Automatic, after switching it on        | Finds errors nobody writes about     | As B, and few will switch it on; free text sent without anyone having read it              |

A first, because the Worker's log already shows us every failure on our side, and because the cleaning above should prove
itself on real errors before anything is sent by it. The lines are the same in all three, so B is a small step later: one
more place for a line to go. In B and C nothing is sent in pack mode.

### The Worker

- A line for every 5xx answer, with endpoint, status and `err`, and `warn` for a slow, busy or silent source.
- Not one line per request: Cloudflare's own request log has those.
- **[Workers Issues](https://developers.cloudflare.com/workers/observability/issues/)** groups equal errors in Cloudflare's dashboard and can notify
  (`observability.issues.enabled` in `wrangler.jsonc`). Free while in beta, details kept 7 days. It starts with the next deploy.

### The services

- JSON lines when run in Docker. In a terminal the same lines readable and in colour, with
  [pino-pretty](https://github.com/pinojs/pino-pretty) (MIT). To read a container's:
  `docker compose logs --no-log-prefix conditions | pnpm exec pino-pretty`.
- Every caught error keeps its stack and cause. An uncaught one writes an `error` line before the process ends.
- `wind` writes what it now only answers.
- **Left on `console`:** scripts that talk to whoever runs them (`upload-tileset`, `release`, `notes`, `outlines`).

## Decisions

Confirmed by the maintainer 2026-12-23:

1. **Nothing leaves the device by itself** (option A). "Send report" can come later as a decision of its own.
2. **pino everywhere, behind our own interface** in `packages/log`; the browser build in the Worker and the app.
3. **An allow-list of fields, and cleaned text,** as above. Tile numbers only in the builder.
4. **300 lines and 7 days on the device,** shown and copied from Settings → Advanced.
5. **The diagnostics text names the browser and system in short form.** Never in a log line, only in the text the person
   copies.
6. **JSON lines from the services in Docker,** readable in a terminal. Anyone who reads the builder's log today sees a new format.
7. **Workers Issues on** in `wrangler.jsonc`, from the maintainer's next deploy.

## Steps

1. **`packages/log`:** the interface, the two pino files, the list and the cleaning. Tests with each forbidden thing, in fields,
   messages, stacks and causes.
2. **The Worker and the services** on it. Tests: a failure in each endpoint gives one line, without the address.
3. **The app:** the log on the device, what is caught, the error pages, Diagnostics in Settings, `where`. Checked in the browser with
   errors thrown on purpose.
4. **Docs:** the READMEs, `AGENTS.md` (use the log, not `console`), a release note.
5. **On the live site, after a deploy** (the maintainer): that the fields can be searched in Cloudflare's log.

## Later

- **"Send report"** (option B).
- **A log for the iOS app's own native part:** crashes outside the web page are in Xcode and App Store Connect only.
