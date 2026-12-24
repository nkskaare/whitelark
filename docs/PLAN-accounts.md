# Plan: accounts and device sync

Status: written 2026-12-23. Nothing built. Decisions 1–8 are the maintainer's (2026-12-23); 9–15 are proposals to
confirm.

Sign in with an e-mail address and a code sent to it, and your routes, views, hearts and settings follow you between phone and
web. Everything still works without signing in. Sharing routes with others and Strava come later; both are sketched at
the end so this plan doesn't get in their way.

## What there is today

- **Routes** (`apps/app/src/route/store.ts`, `whitelark.routes`) and **saved views** (`apps/app/src/views.ts`,
  `whitelark.views`) are lists in `localStorage`, each written whole. Items have an `id`, but no time of last change, and
  a deleted one leaves no trace.
- **No hearts.** A ready-made route has a steady id (`<source>:<id there>`), so a heart can be just that id.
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
| Codes, hashed, for a few minutes               | To sign in                        |

**Not stored:** names, pictures, passwords, IP addresses, searches, the last map position, packs, or
anything from the usage counts (`docs/PLAN-usage.md`).

This is still personal data under GDPR: an e-mail address is, and a route or a view tied to one can show where someone
lives or plans to be. So we say "we store your e-mail and what you save", never "no personal data", and the maintainer
answers for it. It needs, before launch: a privacy text, export and deletion in the app, the database kept in the EU
(D1's `eu` jurisdiction, which can **only be chosen when the database is made**), and Cloudflare's data processing terms
read.

## Signing in: Better Auth, in our Worker

| Option                                              | For                                                                          | Against                                                                     |
| --------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **[Better Auth](https://better-auth.com)** (chosen) | MIT; a library in our Worker, data in our database; e-mail codes as a plugin | We keep it up to date, and answer for it                                    |
| Clerk                                               | Least work; 50 000 returning users free                                      | Closed; addresses at a third party; every self-hoster needs a Clerk account |
| Our own                                             | No dependency                                                                | Sign-in is easy to get subtly wrong                                         |

Checked 2026-12-23 in version 1.7.31: MIT, has a D1 dialect in its own database adapter, and its telemetry is off by
default. **Not tried yet in our Worker;** step 1 does that.

- **Codes:** six digits, valid five minutes, three tries. The library stores them as plain text by default: set
  `storeOTP: 'hashed'`.
- **Sending limits,** per address and per sender, so nobody can use us to flood an inbox or use up the quota. The answer
  is the same whether or not the address has an account.
- **IP addresses:** a session can record one. Find out in step 1 how to leave it out without losing the limits.
- **On the web** the session is an `HttpOnly` cookie. **In the iOS app** the page isn't on our domain, so it uses the
  library's bearer token, kept in the Keychain. The account endpoints get CORS rules of their own (our addresses only);
  the open data stays open.
- **Account answers are never cached:** outside the Worker's cache, with `no-store`.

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

`items (user_id, kind, id, body, rev, deleted)`, where `kind` is `route`, `view`, `heart` or `setting`, `body` is JSON checked
against core's types when written, and `rev` is a number that goes up by one with each change to that user's items. Limits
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
- **The number of hearts** is shown once counting them is built (step 5): only the total, never who.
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

To confirm:

9. **Which settings stay on the device:** those that depend on its screen or power (see "Sync").
10. **D1, in the EU,** behind a port.
11. **Cloudflare Email Service** for the codes, although it is in beta.
12. **A route changed in two places becomes two routes;** a view or a setting takes the latest change.
13. **Accounts are off by default** in a self-hosted stack.
14. **The e-mail address is stored readable.** Storing only a keyed hash of it would show less in a breach, but we
    couldn't tell people about one, and it works against the library.
15. **Strava is connected to an account, not a way to sign in** (below).

## Steps

Each can be shipped on its own.

1. **Try it:** Better Auth on D1 in our Worker, locally and in Docker Compose: a code from the log, a session on the web
   and in the iOS app. Settle the IP question. Stop here and look again if it fights us.
2. **The store interface,** on the device only: one way to read and write routes, views and settings, with a queue and
   deletion markers. Nothing changes for users.
3. **Accounts:** sign in and out, delete, the mail, limits, the privacy text. Tests: wrong, old and reused codes; too many tries; one user can't
   reach another's items.
4. **Sync:** the endpoints and the client. Tests: two devices offline at once, delete against edit, first sign-in with
   items on both sides, an old app version.
5. **Hearts:** the heart, the list, and the total per route. Tests: the same account twice counts once; taking it back;
   deleting an account takes its hearts away.
6. **Export,** docs (`services/edge/README.md`, `infra/README.md`, `apps/app/README.md`), release note.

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
