# @whitelark/accounts

The accounts Worker: signing in with an e-mail address and a code, sync, hearts, tags and export
(`docs/PLAN-accounts.md` has the why and what is built). It is the only part that reaches the accounts' database, the sign-in
secret and the mail. The main Worker (`services/edge`) holds none of them: it passes `/api/account/*` on, so the app has one
address and one cookie. This Worker has no public address.

- `src/worker.ts`: the endpoints that are open, who may ask, and the limits on asking.
- `src/auth.ts`: Better Auth, set up to keep as little as it can.
- `src/items.ts`: sync: takes a device's changes in and answers what others changed (`POST /api/account/sync`). What goes over
  the network, and how much one account can hold, is in `packages/core/src/sync.ts`, shared with the app.
- `src/profiles.ts`: the tag and avatar someone has picked (`POST /api/account/profile`). What can be a tag is in
  `packages/core/src/profile.ts`, shared with the app.
- `src/shared.ts`: routes people share (`POST /api/account/shared/<list|add|edit|remove>`, `docs/PLAN-sharing.md`). Off unless `SHARING=on`.
- `src/everyone.ts`: what anyone may read of them (`GET /api/routes/user/…`): the routes in a map square, one whole route, and one person's.
  It never knows who asks, as the main Worker passes these on without the cookie, and it must never answer an account's id or address.
- `src/standing.ts`: the hearts on all of a person's shared routes, and the badges they bring. Counted when asked for, not stored.
- `src/reports.ts`: reports on shared routes and on people (`POST /api/account/report`, open to anyone) and the moderators' list
  (`POST /api/account/moderate`). `MODERATORS`: the e-mail addresses of the accounts that may use it, comma-separated; they get a
  mail once a day at most.
- `src/photos.ts`: photos on people's own routes (`POST /api/account/photos/<list|add|change|remove|picture>`, "Photos" below). Off unless
  `PHOTOS=on`. `src/upload.ts` reads a new one.
- `src/scan.ts`: the way in for the scanner (`/api/account/scan/…`, "The scanner" below).
- `src/picture.ts`: checks an uploaded picture, and takes out all but the picture itself.
- `src/limits.ts`: how often something may be asked, counted under a keyed hash.
- `src/log.ts`: a line for each answer that failed (`packages/log`), without who asked or an address.
- `src/mail.ts`: sending the code, behind a port: `cloudflare` (Cloudflare Email Service) or `log`, which prints it.
- `src/items.ts` also counts the hearts on a ready-made route (`GET /api/account/hearts?route=<id>`): open to anyone, only the
  number. A heart is an item like the others, one per account and route. And it makes the file for "Download my data"
  (`POST /api/account/export`, `AccountExport` in core). Something new kept about a user goes in there too, in what
  deleting an account removes, and in `PRIVACY.md`.
- `test/sync.test.ts` and `test/photoSync.test.ts` run the app's own sync code on several devices against this Worker.
- `migrations/`: the database's tables (Cloudflare D1; a SQLite file in `.wrangler/state` locally).

Settings: `ACCOUNTS_SECRET` (long and random), `ACCOUNTS_MAIL` (`log`, or `cloudflare` with `ACCOUNTS_MAIL_FROM`, the
address the codes come from) and `ACCOUNTS_ORIGINS` (the addresses the app is
served from, comma-separated; `capacitor://localhost` is the iOS app). Without the database, the secret and the mail every
answer is a 404: there are no accounts.

## In Docker Compose

A service of its own, `accounts`, off unless you ask for it. Put in `infra/.env`:

```
ACCOUNTS_SECRET=<openssl rand -hex 32>
ACCOUNTS_MAIL=log
ACCOUNTS_ORIGINS=http://localhost:5199,capacitor://localhost
```

```bash
docker compose -f infra/docker-compose.yml --profile accounts up -d --build
```

The `worker` reaches it over the stack's own network (`ACCOUNTS_ORIGIN`); it has no port to the outside. The database is in
the volume `accounts`, its tables made when the service starts. The codes are in
`docker compose -f infra/docker-compose.yml logs accounts`. A changed secret signs everyone out.

To let people share routes, add this too. Read `SHARING.md` and `PRIVACY.md` first: you answer for what they share.

```
SHARING=on
MODERATORS=<e-mail addresses of the accounts that look after it, comma-separated>
```

For photos on routes: "Photos" below.

Without Docker: `pnpm --filter @whitelark/accounts migrate:local` once, then the `worker-accounts` entry in
`.claude/launch.json` (port 8798) runs both Workers with the service binding, as Cloudflare does. `app-accounts` is the app
against it.

## On Cloudflare

**Not tried for real yet:** the whole has only run locally, and no mail has been sent. `deploy.sh` refuses `log`, which would
print everyone's codes. Accounts need a domain of your own (`WHITELARK_DOMAIN`). Once:

1. The database, in the EU. This can only be chosen now, not changed later:
   `pnpm --filter @whitelark/accounts exec wrangler d1 create whitelark-accounts --jurisdiction eu`. Don't let it write to
   `wrangler.jsonc`; put the id it prints in `infra/.env`, with the mail and who answers for this copy:

   ```
   ACCOUNTS_DB_ID=<id>
   ACCOUNTS_MAIL=cloudflare
   ACCOUNTS_MAIL_FROM=<an address on your domain>
   OPERATOR=<your name or organisation, and an address to write to>
   ```

   `OPERATOR` is shown in the app, under Settings → Account, next to a link to `PRIVACY.md`. Read that note before you
   deploy: it says what this Worker keeps, and it must be true for your copy.
2. The secret, long and random (`openssl rand -hex 32`):
   `pnpm --filter @whitelark/accounts exec wrangler secret put ACCOUNTS_SECRET`.
3. Your domain set up for sending in Cloudflare Email Service (its docs), for the address above.

Sharing routes is a choice of its own: `SHARING=on` and `MODERATORS` in `infra/.env`, as above. The deploy stops if `MODERATORS` is missing.

Then `pnpm deploy:web` as before: with `ACCOUNTS_DB_ID` set it updates the tables, deploys this Worker, and then the main
one bound to it. Without it, only the main Worker is deployed, without accounts.

## Photos

Built, but off: **turn it on with a scanner, or say that you do without** ("Without review" below) (`docs/PLAN-route-photos.md`, "Scanning and moderation"). There is no scanner yet, only a plan (`docs/PLAN-review.md`). The app asks
once whether photos are kept here, and syncs them if so. With neither a scanner's key of at least 32 characters nor `REVIEW=off`, every answer is a 404, whatever `PHOTOS` says.

What is known of a photo is in the database. Its two pictures are in a bucket that only this Worker reaches (`PHOTOS_BUCKET`), under a random name
that doesn't say whose they are. It is a bucket of Cloudflare's kind (R2), bound to the Worker, so there are no keys to it. Locally Wrangler keeps it in
`.wrangler/state`, next to the database, and not in the stack's `storage`, which anyone who reaches it can read.

A deleted photo's pictures go too, also when its route or account is deleted: the database puts them on a list by itself (`photos_gone`), and the list is
cleared right after, and daily for what failed. `PHOTOS=off`, for a copy that had photos, closes everything but that clearing.

- **In Docker Compose:** `PHOTOS=on` in `infra/.env`, and `PHOTOS_SCANNER_KEY` (`openssl rand -hex 32`) or `REVIEW=off`.
- **On Cloudflare:** the bucket, in the EU, which can't be changed later:
  `pnpm --filter @whitelark/accounts exec wrangler r2 bucket create whitelark-photos --jurisdiction eu`. The key as a secret:
  `pnpm --filter @whitelark/accounts exec wrangler secret put PHOTOS_SCANNER_KEY`. Then `PHOTOS=on` in `infra/.env`. The deploy stops if either is
  missing.

### Without review

`REVIEW=off` in `infra/.env`, for Docker Compose and Cloudflare alike. Then no scanner and no key are needed, and nothing waits. It fits a copy for yourself or people you know: **nobody
looks at what they send, and you answer for it.**

It must be said in words. With `REVIEW` not set and no scanner, photos stay off, so a forgotten key never means unchecked photos. The database still notes that the photos haven't been
looked at: take the line away again, with a scanner in place, and all of them wait for it.

### The scanner

A program apart from this one looks at each photo. It asks; this Worker never calls it. Every request has `Authorization: Bearer <PHOTOS_SCANNER_KEY>`.

| Request                                      | Answer                                                                                                           |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `GET /api/account/scan/waiting?after=<key>`  | `{ "photos": [{ "key", "hash" }] }`: up to 100 that wait, by key. Ask again after the last one until it is empty |
| `GET /api/account/scan/picture/<key>/<size>` | The JPEG, `large` or `small`, while it waits. **Look at both:** they can be different pictures                   |
| `POST /api/account/scan/verdict`             | Takes `{ "key", "hash", "verdict": "clear" or "refused" }`. 409: no such photo, or it no longer waits            |

- `hash` is the SHA-256 of the large picture's bytes followed by the small one's: the verdict is for those.
- Unsure, or something failed: say nothing, and the photo waits.
- `clear` only works on one that waits. `refused` also works later, on one that was clear, and can't be taken back.
- It is never told whose a photo is, where it was taken or its caption.
- A waiting photo can be seen by its owner alone; a refused one by nobody. Its pictures stay in the bucket until the owner deletes it.
