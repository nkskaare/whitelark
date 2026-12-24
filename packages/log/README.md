# The log (`packages/log`)

One small logger for the app, the Worker and the services, with [pino](https://github.com/pinojs/pino) behind it. Why, and
what may be in a line: `docs/PLAN-logging.md`.

```ts
import { log } from './log'; // each program makes its own, once

log.error('run stopped, tried again next time', { model, run, err });
```

- **The message is a fixed sentence**; what varies goes in the fields. Equal errors then look equal.
- **The error goes in `err`**, whole: its type, message, stack, code, status and cause are taken from it, nothing else.
- **`error`**: broken, somebody should look. **`warn`**: it went wrong and the program carried on. **`info`**: worth knowing
  afterwards. **`debug`**: only while developing.
- `log.child({ part: 'map' })` puts the same fields on every line.

| File         | What                                                                                                      |
| ------------ | --------------------------------------------------------------------------------------------------------- |
| `index.ts`   | The interface (`Logger`), and the step between it and pino                                                |
| `clean.ts`   | Which fields may be in a line, and what is cut out of its text                                            |
| `browser.ts` | The app and the Worker: pino's browser build, each line an object                                         |
| `node.ts`    | The services: one JSON line per event, or readable in a terminal (pino-pretty); `LOG_LEVEL` for the level |

## What never gets in

IP addresses, User-Agent, e-mail addresses, codes, tokens and cookies, coordinates and boxes, and what is in a route or a
view. Only the fields listed in `clean.ts` are written; the names of others end up in `dropped`. Text is cleaned by patterns as
well, but they can miss, so:

- **Never put a person's data in a message or in an error of ours.**
- **A new field** goes in `FIELDS` in `clean.ts`, and only if it can't say who someone is or where they are. One that a single
  program may use goes in `EXTRA` (the Worker's `search`, the builder's `tile`).
- `test/clean.test.ts` tries each forbidden thing in fields, messages, stacks and causes, in both builds. Add yours there.

`packages/core`, `adapters` and `windmodel` don't log. An adapter that has something to say uses `notice`
(`packages/adapters/src/common/notice.ts`), which each service connects to its log.
