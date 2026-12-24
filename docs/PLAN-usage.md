# Plan: usage counts

Status: written 2026-12-23. Step 1 is written, not deployed: the rule and the check on the live site are left.
Decisions 1–6 and 9 are the maintainer's (2026-12-23); 7, 8, 10 and 11 are proposals to confirm.

Know what people use and what they don't, to improve the app, without knowing who they are. On for everyone to begin
with, signed in or not, and never linked to an account (`docs/PLAN-accounts.md`); it can be turned off. The Worker counts
the requests it already answers; the only new thing the app sends is "don't count me".

## What there is today

- **No counting.** The Worker (`services/edge`) answers the app's whole `/api` and keeps nothing itself.
- **Cloudflare's request logs are on.** `observability` is enabled in `services/edge/wrangler.jsonc`, so each request is
  logged for at most 7 days, with its full address and headers. The addresses hold the text typed in the search
  (`/api/search/<region>/<text>`) and a box around a tapped point or a route (`/api/conditions/cells?bbox=…`, rounded to
  about 100 m). The headers can hold the sender's IP address, so the two together can say who looked where.
  `docs/PLAN-search.md`, decision 11, accepted the search text, and decision 6 below keeps that.
- **Our own error lines** (`console.error` in `worker.ts`) hold the request's path, so a failed search logs its text.

## What we want to know, and what can tell

| Question                             | Counted from                                                                      | Good to know                                                                                             |
| ------------------------------------ | --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Is the app used more or less?        | `/api/conditions/manifest.json`                                                   | An open app asks again every 5 minutes, so this is **time in use**, not visits or people                 |
| Which weather models and groups?     | `/tiles/:model/:run/:group/…`, `/tile/:model/:group/…`                            | One look at the map is many tiles, and kept tiles aren't asked for again: compare models with each other |
| Which daily products?                | `/daily/:product/…`                                                               | As above                                                                                                 |
| Is the point card used?              | `/cells`                                                                          | A tap or an open route; never the box itself                                                             |
| Are stations used?                   | `/stations/:id` as "a station", never which                                       | A station's id is a place                                                                                |
| Which of our maps?                   | `/api/tilesets/:name`, `/api/relay/:name`                                         | Maps fetched straight from a provider (most of them) never reach us                                      |
| Is search used, where, does it work? | `/api/search/:region`: country, result (found, nothing, failed)                   | Never the text                                                                                           |
| Which route sources?                 | `/api/routes/:source`: the source, and whether it was a square or one whole route | Never the square or the route                                                                            |
| What breaks?                         | The status of every answer, by endpoint                                           |                                                                                                          |

**What this can't tell:** how many people there are, whether they come back, use offline or from a pack, and anything that
makes no request to us: which views people make, which buttons they press. That needs counting in the app (Later).

## How

- **One place:** a middleware in `worker.ts`, outside the cache's, so answers from Cloudflare's cache are counted too.
  Each endpoint names what may be counted. The default is nothing, so a new endpoint can't leak its address.
- **A port:** `UsageCounter` with `count(event)`. One implementation writes to Cloudflare's
  [Analytics Engine](https://developers.cloudflare.com/analytics/analytics-engine/); without its binding nothing is
  counted. A self-hoster can add another.
- **An event is a fixed list of fields:** endpoint, name (a model, product, map, source or region from our own lists;
  anything else becomes `other`), result (`ok`, `empty`, `missing`, `failed`). Analytics Engine adds the time.
- **Never in an event:** IP address, User-Agent, account, session, coordinates, tile numbers, search text, station or
  route ids, or the full address.
- **Turned off:** the app adds a header, `X-Whitelark-Count: off`, to its requests to our `/api` (map tiles too), and the
  middleware skips them. The Worker learns nothing about who asks, or whether they are signed in. The header must be
  allowed in the Worker's CORS rules, and it makes the iOS app ask permission before requests (a preflight), so let that
  answer be kept for a day.
- **A failed count never fails or slows a request.**

### The request log

We keep Cloudflare's own request logs, search text included: what is searched for is useful to know, and harmless when
nothing says who searched. So the one thing to do is to keep the sender out of them. Cloudflare has no setting for that in
the logs themselves; it is done before the request reaches the Worker.

- **The IP address:** a Request Header Transform Rule on our domain removes `cf-connecting-ip`, `x-forwarded-for` and
  `true-client-ip` for `/api/*`. Cloudflare lets us remove these, and its
  documentation says `x-forwarded-for` is then absent in a Worker.
- **Not for the sign-in addresses** (`docs/PLAN-accounts.md`): the limits on sending codes need the IP address. Those
  requests then show it in the log, next to no search or place.
- **The box around a tapped point:** `"redact_query_string": true` under `observability` takes it out. It is accurate to
  about 100 m, so it can point at one cabin, and we have no use for it.
- **What stays:** the browser's name and version (User-Agent) and some of what Cloudflare knows about
  the connection (`request.cf`), which can include a rough place such as the city. Not a name or an address, but not
  nothing: many searches in the same minute from one city and browser are probably one person. Anonymous enough for a start (the maintainer,
  2026-12-23). The same kind of rule could probably remove the User-Agent too; it helps when a fault is in one browser.
- **Only on our own domain:** the rule doesn't reach the `workers.dev` address, so turn that off (`workers_dev`) once the
  app is on its domain.
- **Check it on the live site:** after the rule is on, make one search and look at every field of its log entry for the IP
  address, also in `x-real-ip`, which such a rule may not change. Cloudflare's documentation doesn't say outright that the logs show the headers as they are after the rule.
- **If the address is still there:** turn off Cloudflare's request logs and write one line per request ourselves, with
  the endpoint, search text, status and time taken.

### Cost

Analytics Engine includes 10 million written points a month on Workers Paid, then $0.25 per million. Cloudflare isn't
charging for it yet (checked 2026-12-23) but says it will. Tiles make up most requests, so **tiles are sampled**: one in ten is written, with its weight, and
the queries multiply it back up. Everything else is written every time.

### Reading it

- `pnpm usage`: a script that asks Analytics Engine's SQL API and prints the last 30 days per question above. It reads
  a token from `infra/.env`, like the upload scripts. No dashboard to host.
- Analytics Engine keeps three months. To compare seasons, `pnpm usage --save` writes a month's totals to a file outside the repo.

## Telling people

- **In the disclaimer** everyone sees before the app (`ui/Disclaimer.tsx`), as a point of its own, in the same change that
  starts the counting (not before: it wouldn't be true). For example: "**We look at what is used, not who
  uses it.** To improve the app we count things like which weather models and maps are asked for, and keep a log of requests
  and searches for 7 days, without your IP address. You can turn the counting off in Settings."
- `DISCLAIMER_VERSION` goes up, so everyone is asked again and knows.
- **It tells; it doesn't ask for consent.** The checkbox stays about responsibility in the mountains. If the rules turn
  out to need a yes, the counting needs a choice of its own, off until chosen.
- **In Settings,** the switch, with what is counted behind the "i".
- **Only where counting is on:** the server says so, and a self-hosted copy that doesn't count shows neither.

That no consent is needed is our reading of the Norwegian rules, **not checked with anyone who knows them**; check before
launch.

## Decisions

Confirmed by the maintainer 2026-12-23:

1. **Anonymous totals are enough.** No count of people or of returning users.
2. **On for everyone to begin with,** signed in or not.
3. **Cloudflare first, little or nothing in the app.** Counting in the app may come later.
4. **The disclaimer says so.**
5. **Signed-in users can turn it off.**
6. **Cloudflare's own request logs are kept,** search text included, as long as they don't store who sent the request.

To confirm:

7. **Everyone can turn it off, not only signed-in users.** The switch is a setting on the device, so it needs no account.
   Otherwise someone would have to give us their e-mail address to stop being counted. Signed in, it follows the account
   like other settings.
8. **Off unless configured:** a self-hosted stack counts nothing by default.
9. **The settings for the request logs** (confirmed 2026-12-23)**:** the rule that removes IP addresses, `redact_query_string` on, and `workers.dev`
   off ("The request log" above).
10. **Tiles are sampled one in ten.**
11. **A script, not a dashboard.**

## Steps

1. **The request log:** the setting in `wrangler.jsonc`, the rule in Cloudflare's dashboard (the maintainer's to add, on
   whitelark.app), and the check on the live site. Write the rule down in `services/edge/README.md` for self-hosters.
2. **Count:** the port, the Analytics Engine implementation, the middleware. Tests: each endpoint gives the event we
   expect; a search text, a `bbox` and a station id never appear in one; without the binding, or
   with the header, nothing happens.
3. **Read:** `pnpm usage`, compared with a known number of requests.
4. **Tell, together with step 2:** the disclaimer and its version, the switch in Settings, `services/edge/README.md`, `infra/README.md`, a release note.

## Later

- **Counting in the app:** which layers, activities and options views are made with. It means the app sends something
  only for our sake, so it needs its own decision on consent. Totals only, never a view's name or camera, and nothing
  sent in pack mode.
