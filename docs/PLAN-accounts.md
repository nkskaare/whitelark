# Plan: accounts and device sync

Status: step 1, the trial, is done (2026-12-23, "What the trial showed"); step 2, the store on the device
(`apps/app/src/store/`), is written, tested and checked in the browser (2026-12-24: data saved by the released app, two tabs, a reload). Step 3, accounts, is written, tested and checked in the browser
and in the iOS simulator (2026-12-24, "What step 3 settled"). Step 4, sync, is written, tested and checked with two browsers and the iOS simulator
(2026-12-24, "What step 4 settled"). Step 5, hearts, is written, tested and checked in two browsers (2026-12-24, "What step 5
settled"). Step 6, export and docs, is done (2026-12-24, "What step 6 settled"): the file is checked in the
browser and the iOS simulator. All steps are written. Real mail and Cloudflare itself are not tried yet. Accounts moved to a Worker of their own (2026-12-24, decision 17),
and the trial passes there too, in Docker Compose.
All decisions are confirmed by the maintainer (2026-12-23).

Sign in with an e-mail address and a code sent to it, and your routes, views, hearts and settings follow you between phone and
web. Everything still works without signing in. Sharing routes with others and Strava come later; both are sketched at
the end so this plan doesn't get in their way.

## What there is today

- **Routes** (`apps/app/src/route/store.ts`, `whitelark.routes`) and **saved views** (`apps/app/src/views.ts`,
  `whitelark.views`) are lists in `localStorage`, each written whole. Items have an `id`, but no time of last change, and
  a deleted one leaves no trace.
- **No hearts** (before step 5). A ready-made route has a steady id (`<source>:<id there>`), so a heart can be just that id.
- **Settings** are in several places in `localStorage`: `prefs.ts`, `scales.ts`, `rail.ts`, the theme and others in
  `App.tsx`.
- **The Worker only reads:** GET and HEAD, CORS open to all, no database.

## What we store, and what a breach would show

The rule (decision 3): **store so little that a breach does little harm.**

| Stored                                         | Why                               |
| ---------------------------------------------- | --------------------------------- |
| E-mail address                                 | To send the code; it is the login |
| Routes, saved views, hearts, settings          | What sync is for                  |
| Sessions (as few fields as the library allows) | To stay signed in                 |
| A tag and an avatar, if picked                 | To credit shared routes, later    |
| Codes, hashed, for a few minutes               | To sign in                        |

**Kept only for a short time:** who asked for a code, to limit how often (decision 16).

**Not stored:** real names, the picture an avatar was made from, passwords, searches, the last map position, packs, or
anything from the usage counts (`docs/PLAN-usage.md`).

This is still personal data under GDPR: an e-mail address is, and a route or a view tied to one can show where someone
lives or plans to be. So we say "we store your e-mail and what you save", never "no personal data", and the maintainer
answers for it. It needs, before launch: a privacy text, export and deletion in the app, the database kept in the EU
(D1's `eu` jurisdiction, which can **only be chosen when the database is made**), and Cloudflare's data processing terms
read.

## Signing in: Better Auth, in a Worker of its own

| Option                                              | For                                                                                | Against                                                                     |
| --------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **[Better Auth](https://better-auth.com)** (chosen) | MIT; a library in a Worker of ours, data in our database; e-mail codes as a plugin | We keep it up to date, and answer for it                                    |
| Clerk                                               | Least work; 50 000 returning users free                                            | Closed; addresses at a third party; every self-hoster needs a Clerk account |
| Our own                                             | No dependency                                                                      | Sign-in is easy to get subtly wrong                                         |

Checked 2026-12-23 in version 1.7.31: MIT, has a D1 dialect in its own database adapter, and its telemetry is off by
default. Tried the same day: "What the trial showed".

**Two Workers** (decision 17). `services/accounts` has signing in, sync and hearts, and is the only one that reaches the
database, the sign-in secret and the mail. The main Worker (`services/edge`) passes `/api/account/*` on to it through a
service binding on Cloudflare, and over HTTP in Docker Compose, where each is a service of its own; so the app keeps one address and one cookie. Sync sits with signing in, so checking who asks
never leaves that Worker.

- **Codes:** six digits, valid five minutes, three tries. The library stores them as plain text by default, and
  its `storeOTP: 'hashed'` is a plain hash that is undone by trying all million codes: we give it a keyed hash.
- **Sending limits,** per address and per sender, so nobody can use us to flood an inbox or use up the quota. The answer
  is the same whether or not the address has an account.
- **IP addresses:** the library's limiter keeps them readable, in its own table and in the sessions, or doesn't count at
  all. So its limiter is off and ours counts (`services/accounts/src/limits.ts`), per sender and per e-mail address,
  under a keyed hash of each (decision 16). Tried, works.
- **On the web** the session is an `HttpOnly` cookie. **In the iOS app** the page isn't on our domain, so it uses the
  library's bearer token, kept in the Keychain. The account endpoints get CORS rules of their own (our addresses only);
  the open data stays open.
- **Account answers are never cached:** outside the Worker's cache, with `no-store`.

### What the trial showed

2026-12-23, version 1.7.31, in Wrangler and in Docker Compose, with made-up addresses (`services/accounts`). Run again
2026-12-24 with the two Workers as two services in Docker Compose: the same results.

**Worked:** a code from the log; a session on the web with the cookie, through the app's dev server; a session with the
bearer token, sent as the iOS app would (not in the app itself); signing out refused from another site; deleting the
account with its sessions; a session that outlives a new container. Wrong and reused codes are refused, and so is
the right code after three wrong tries. Ten sign-ins at once with one code gave one session, although D1 has no
transactions.

**Fought back,** each settled in the trial's code:

- **Bearer tokens:** by default the token as it stands in the database is enough to be let in, so a leaked database would
  open every account. `requireSignature: true` closes it.
- **The token on the web:** the bearer plugin also sends it in a header that the page's scripts can read. Only the app gets it.
- **Names and pictures** sent along at sign-in are stored: blanked before writing.
- **Many endpoints we don't use** (passwords, changing the profile): only the five we need are open.
- **Limits** per e-mail address don't exist in the library: ours do both (decision 16).

**To know:**

- The accounts Worker is 235 KB zipped (minified); the main one stays at 196 KB. Start-up and CPU time on Cloudflare are not
  measured.
- The limits trust `CF-Connecting-IP`. Cloudflare sets it; on a stack without Cloudflare in front, a caller can make it
  up, and only the limit per e-mail address holds.
- Deleting an account needs a sign-in from the last day; otherwise the app must ask for a new code first.
- `services/accounts/wrangler.jsonc` has no real database id, so that a deploy can't make one by itself, outside the EU. The
  main Worker's binding is in a config of its own (`services/edge/wrangler.accounts.jsonc`), because it can't be deployed
  while the accounts Worker isn't there. `pnpm deploy:web` deploys both when `ACCOUNTS_DB_ID` is set
  (`services/accounts/deploy.sh`); tried only as a dry run.

### What step 3 settled

- **A mail that can't be sent:** the library answers "sent" anyway. We notice it and say so.
- **Codes never used** stayed in the database with the address, as the library only clears those asked for again. Each new
  request now clears what is past its time, sessions too.
- **The database knows the web address** the app is served from through `ACCOUNTS_ORIGINS` (the first), so the cookie is
  `Secure` also when the main Worker asks over HTTP.
- **In the iOS app** the token is in the Keychain, on that device only, through `@capgo/capacitor-secure-storage` (MPL-2.0),
  behind `TokenStore`.
- **The server is asked who is signed in only while Settings is open,** and never in pack mode. The app hides Account where
  there are no accounts.
- **Signing out leaves everything on the device.** The choice to remove it comes with sync (step 4): until then the device
  has the only copy.
- **The privacy text** (`PRIVACY.md`, linked from Settings → Account; moved out of the app 2026-12-25 to keep it clean) is a draft in
  plain words, not checked by a lawyer. The app names who answers for the copy (`OPERATOR`); a deploy with accounts stops without it.

### What step 4 settled

- **One request does both:** `POST /api/account/sync` sends the changes and gets what others changed after the last `rev` seen.
  The format and the limits are in `packages/core/src/sync.ts`.
- **"The latest change" is by when it was made,** not by which device syncs first. The device's clock says when; a time in
  the future counts as now.
- **An edit wins over a deletion,** whichever comes first: a route that comes back is better than work that is gone.
- **An answer that gets lost makes no copy:** an item remembers which session wrote it last, so a device's own earlier
  change isn't taken for somebody else's.
- **Whose items these are** is in each request. When another account is signed in, the server writes nothing and the device
  starts over: its items join that account, its deletions don't. The same account again goes on where it was.
- **Room:** 600 000 characters an item, 2000 items and 5 million characters an account, about what a browser lets the app
  keep. What isn't kept is named under Settings → Account.
- **Who may ask:** the session says whose items, never the request. 1200 requests an hour per account.
- **The IP address** is needed only where codes are sent and tried, so only those paths keep it in Cloudflare's log
  (`services/edge/README.md`); syncing doesn't.
- **The cookie** goes to `/api/account` only, so searches and map requests don't carry who is signed in.
- **An older app** leaves settings it doesn't know on the server, and keeps colour scales and fields from a newer one.
- **The switch for usage metrics** joins the synced settings when that work is merged.

### What step 5 settled

- **A heart is an item** of kind `heart`, with the route's id as its own. The table's key gives one row per account and
  route, so nobody counts twice, whatever a caller sends.
- **It holds what the list needs:** the name, activity, credit and a place on the route. The line itself is asked for when
  the route is opened, so opening one needs the network.
- **Giving or taking back, the last one done holds.** Unlike a route, where an edit wins over a deletion.
- **`GET /api/account/hearts?route=<id>`** answers the total to anyone. The app asks without the cookie, only when a
  ready-made route's card is open, and never offline or in pack mode. There is no limit per sender on it.
- **Hearts belong to the account, not the device:** signing out takes them off the device, and they don't go over to
  another account that signs in there.
- **A saved copy** of a ready-made route shows the same heart.

### What step 6 settled

- **The server makes the file,** not the app, so that it holds what the server really has: the address, when the account was
  made, each sign-in with its times, every item with when it was changed, and what is left of deleted ones (kind, id and
  time). JSON, `AccountExport` in core. What waits on the device is sent first.
- **Not in it:** what lives for minutes or an hour (codes, the counts for limits) and Cloudflare's log. The privacy text names them.
- **`POST /api/account/export`,** guarded as sync is, 20 an hour per account.
- **With an offline pack open** nothing is asked, checked in the browser with a real pack: a change waits, and is sent once the
  online map is back.
- **In the iOS app** a download link does nothing, so there the share sheet opens, with "Save to Files".

### A tag and an avatar

Agreed and built 2026-12-24, ahead of sharing: `packages/core/src/profile.ts`, `services/accounts/src/profiles.ts`,
`apps/app/src/account/ProfileSettings.tsx`. They are to credit a shared route without showing the e-mail address. Until routes can
be shared, only the person sees their own.

- **Both are optional.** Syncing and hearts work without them; the app is to ask for a tag the first time someone shares a
  route.
- **A tag is unique, and can be changed** (`@fjellrev`): 3 to 20 small letters a to z, numbers and `_`. No other letters, as some
  look the same and could pass for someone else's. A shared route is to point to the account, not to the tag's text, so the
  credit follows a change. A tag let go is free for others at once.
- **Never made from the e-mail address.** A suggested tag is random words.
- **Some names are blocked** (`admin`, `whitelark`). Reporting a tag comes with sharing.
- **The avatar is a symbol and a colour** the person picks from sixteen and eight, drawn by the app, **or a
  picture they upload** (asked for by the maintainer 2026-12-24). No
  ptarmigan: our icon set has none.
- **A picture is made ready on the device** (`apps/app/src/account/picture.ts`): the middle of it, 256 by 256 pixels, drawn anew as
  a JPEG. So the original never leaves the device, and neither does where it was taken. The server checks again
  (`services/accounts/src/picture.ts`): one small JPEG, with everything but the picture itself taken out.
- **Pictures are in the same table,** as text, 45 KB at most: no second store to protect, and a deleted account takes its
  picture along.
- **Before anyone else can see pictures,** sharing needs a way to report and take down one, and someone who does it.
- **A table of their own,** not a synced item: a tag is one person's only, so the server decides, and changing one needs the
  network. `POST /api/account/profile` changes what it is sent and answers both; 120 an hour per account.
- **In "Download my data"** and in `PRIVACY.md`, and deleted with the account.
- **To settle in the sharing plan:** what a shared route shows once its author has deleted their account.

### Sending the mail

A port, `MailSender`, with two implementations to start:

- **Cloudflare Email Service**, for the hosted app: 3000 mails a month included in Workers Paid, then $0.35 per 1000.
  Sending is still in beta (checked 2026-12-23).
- **The Worker's log**, for development and a stack for one person: the code is printed instead of sent. Must be chosen
  on purpose, never what happens when mail is missing.

## Storage

D1 when hosted. Locally the same D1 runs as SQLite in Wrangler's runtime, in Docker Compose, with a volume of its own.
Behind a port (`AccountStore`), so Postgres can come later. D1 on Workers Paid can be put back to any minute of the
last 30 days; so a deleted account is really gone from the history only after 30 days, and the privacy text must say so.

Better Auth has its own tables. Ours is one:

`items (user, kind, id, rev, deleted, at, session, size, body)`, where `kind` is `route`, `view`, `heart` or `setting`, `body` is JSON checked
in core (`isSyncBody`) when written, and `rev` is a number that goes up by one with each change to that user's items. Limits
on the size of an item and on items per user, so that it can't be used as free storage.

## Sync

- **The device is always first.** Reading and writing go to the device as now, behind a small store interface in place
  of the two files' direct `localStorage` calls; sync runs beside it. Signed out, or in pack mode, nothing is sent.
- **Changes wait in a queue** on the device and go up when online. The app then asks for everything after the last `rev`
  it has seen.
- **Deleting leaves a marker** (the id and `deleted`, the body emptied), so an old phone can't bring a route back.
- **Changed in two places:** each change says which `rev` it started from. If the server has a newer one, a view or a
  setting takes the latest change; a route **keeps both**, the second named "… (copy)". Losing an hour of planning is worse than a
  duplicate.
- **Signing in the first time** joins the device's items with the account's, by id. Nothing on the device is thrown away.
- **Unknown fields are kept,** so an older app doesn't strip what a newer one saved. `complete()` fills in missing ones,
  as today.
- **Synced:** routes, saved views, hearts and settings.
- **Settings, one item each,** so changing the colours on the phone and the rail on the computer don't undo each other.
  Synced: theme, colour scales, the pinned layer buttons, place search on or off, the switch for usage counts
  (`docs/PLAN-usage.md`).
- **Kept per device:** what depends on its screen or power (sun shadows, map detail, whether the panel is folded, the
  footer), the disclaimer, packs, recent searches and the map's position.
- **First sign-in on a second device:** the account's settings win over that device's.

## In the app

- **Settings → Account:** address, code, done. Signed in: the address, when it last synced, "Sign out", "Download my
  data" and "Delete account". No prompt to sign in anywhere else, except when tapping a
  heart.
- **Sign out** asks whether to keep the routes and views on this device (default: keep).
- **Delete account** removes the address, the items and the sessions at once, and leaves the device's copies. Apple
  requires deletion inside the app where accounts can be made (guideline 5.1.1).
- **A heart** on a ready-made route's card, and "Hearted" in the routes panel. **Needs an account:** one heart per account
  and route, checked by the server. Signed out, tapping it offers to sign in. Hearts already given show offline, and a
  change made offline goes up later, as other changes do.
- **The number of hearts** is shown beside it: only the total, never who.
- **Hidden when the server has no accounts,** as the wind model is.

## Decisions

Confirmed by the maintainer 2026-12-23:

1. **The app stays free and whole without signing in.** An account is for keeping and syncing.
2. **An e-mail address and a one-time code.** No passwords, no social sign-in to begin with.
3. **Nothing critical is stored:** a breach should do little harm. This settles what we store.
4. **Device sync first;** it shapes the account. Sharing comes after.
5. **Strava later.**
6. **Better Auth**, not Clerk or our own.
7. **A heart belongs to an account,** so that bots can't fill a route with hearts.
8. **Settings are synced too.**

Confirmed after the trial, the same day:

9. **Which settings stay on the device:** those that depend on its screen or power (see "Sync").
10. **D1, in the EU,** behind a port.
11. **Cloudflare Email Service** for the codes, although it is in beta.
12. **A route changed in two places becomes two routes;** a view or a setting takes the latest change.
13. **Accounts are off by default** in a self-hosted stack.
14. **The e-mail address is stored readable.** Storing only a keyed hash of it would show less in a breach, but we
    couldn't tell people about one, and it works against the library.
15. **Strava is connected to an account, not a way to sign in** (below).
16. **IP addresses may be used for security, for a limited time** (the same day, later): a balance between privacy, use and
    safety, not a ban. In Cloudflare's request log only the sign-in requests
    (`/api/account/email-otp/` and `/api/account/sign-in/`) show it, for 7 days; syncing and the rest of `/api/account/` don't. In our own
    database it is a keyed hash, counted for an hour.

Confirmed 2026-12-24:

17. **Accounts are a Worker of their own,** with sync and hearts, and the only one connected to the database: separate concerns
    stay separate, and the main Worker stays small.
18. **The full Better Auth stays.** Its slim version with a Drizzle adapter would save about 30 KB zipped and minified, for one more
    dependency. We don't write sign-in code of our own.

## Steps

Each can be shipped on its own.

1. **Try it** (done)**:** Better Auth on D1 in our Worker, locally and in Docker Compose: a code from the log, a session on the web
   and in the iOS app. Settle the IP question. Stop here and look again if it fights us.
2. **The store interface,** on the device only: one way to read and write routes, views and settings, with a queue and
   deletion markers. Nothing changes for users.
3. **Accounts:** sign in and out, delete, the mail, limits, the privacy text. Tests: wrong, old and reused codes; too many tries; one user can't
   reach another's items.
4. **Sync:** the endpoints and the client. Tests: two devices offline at once, delete against edit, first sign-in with
   items on both sides, an old app version.
5. **Hearts:** the heart, the list, and the total per route. Tests: the same account twice counts once; taking it back;
   deleting an account takes its hearts away.
6. **Export,** docs (`services/accounts/README.md`, `services/edge/README.md`, `infra/README.md`, `apps/app/README.md`), release note.

An account makes spam harder, not impossible: a bot can own many addresses. The limits on codes per sender are the main
brake; Cloudflare's Turnstile (a check for bots) can be added to the sign-in if it is needed.

Creating the live database, setting up the mail domain and deploying are the maintainer's to do or approve.

## Later: sharing routes

Upload a GPX track, share it, and others can heart it. `docs/PLAN-routes.md` ("Later: routes shared by users") lists what
it needs: a licence chosen at upload, reporting and taking down, closed areas, and trimming the ends of tracks that start
at someone's home. It needs its own plan. What this plan leaves ready:

- A shared route gets **a new id and its own table.** Sharing makes a public copy; it doesn't open up the private one.
- It can be hearted like the ready-made ones.
- An author needs **a public name they choose**, never the e-mail address.

## Later: Strava

For bringing your own activities and routes in. **Connected to an account you already have, not a way to sign in.**
Checked 2026-12-23:

- **Ten people.** A new Strava app can connect one person, then ten after an upgrade in Strava's settings. More needs
  Strava's review, which it may refuse. People past the limit couldn't sign in at all. As a connection, only
  the import is missing.
- **It can be taken away.** Strava can change or stop access at any time, and doesn't allow apps that compete with it; its
  terms would decide whether people reach their own routes.
- **No e-mail address** among the fields its API documents for an athlete. We couldn't join it to an account made by
  e-mail, or help someone who lost their Strava account.
- **More, not less, personal data:** the profile has name, city, sex and picture.
- **Apple:** an app that signs people in with a social service must offer an equal, more private one too (guideline 4.8).
  The e-mail code may count, but we'd have to argue it.
- **Self-hosting:** each stack would need its own Strava app, and its owner a paid Strava subscription.

It could be added as a second way in later, for accounts already connected, if Strava approves us for more people.

Also to settle in its own plan: Strava's data may be kept **seven days** at most and shown only to the person it belongs
to. So whether an imported route may be saved, synced or shared at all has to be read closely first. A GPX file the user
downloads and imports themselves goes around the API, and works today.
