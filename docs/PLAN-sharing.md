# Plan: sharing routes

Status: draft, 2026-12-25, changed the same day after the maintainer's answers. **All five steps are built** ("What step 1
settled", and 2 to 5), turned off unless `SHARING=on`. Not deployed anywhere, and tried only on one computer.
**To change before launch** (the maintainer, 2026-12-28): every shared route is reviewed before others see it (`docs/PLAN-review.md`). What is said
below of routes that show at once is how it is built now.

Share a route of your own, for anyone to find on the map, open and give a heart. The hearts your routes get add up, and
bring badges. The aim: **make it worth sharing good routes.** It builds on accounts (`docs/PLAN-accounts.md`), with their
tag and avatar, and on ready-made routes (`docs/PLAN-routes.md`).

## How it works for the user

### Sharing

**Only signed-in users can share.** Signing in is the only check in the app itself; the review, where a copy has one, is apart (see the top). "Share" is on the card of a route you made. Without
a tag, picking one is the first step. Then one short form:

- **Name, activity, months, description.** The description's placeholder asks for what helps others: "Where it starts, what to look
  out for, when it is good". Your own words, never translated.
- **The ends of the line,** on the map, with "Cut the ends" on for an imported track, as recordings often start at home. It takes a
  few hundred metres, never the same length, or the cut would point to the house.
- **One tick:** "My own route, free to use (CC BY 4.0)", with a link to the rules in the repo.

The shared copy has the line only, no times, and not the ends that were cut. (With sync on, your private route keeps its whole line in
your account, as today.) A route that came from somebody else (`from` is set) can't be shared: it is
already there, under its own terms. A GPX file can't tell us where it is from, so there the word of the person must do.

The shared route is **a copy**. Your own stays private and can change without touching it. You can edit the words of the shared one, or
take it back. Its line can't be changed: the hearts were given to that line. Share a new one instead.

### Finding

- Shared routes are one more source of ready-made routes, "Shared by users", drawn and opened like the others. It can be
  turned off, and then nothing of all this shows: no tags, no totals, no badges.
- The card says who shared it (avatar, tag, badge), when, and the hearts it has.
- **Tap the tag** for everything that person shares, with their hearts and badges.
- Where many routes meet, those with the most hearts are drawn first.
- Saving one gives you a copy of your own, with the credit, as with any ready-made route.

### Hearts and badges

Given by the maintainer: **the hearts do the job.** No points and no second currency.

- **Your total is the hearts on all your shared routes.** It shows by your tag, and under Settings → Account with the hearts of
  each route. It is counted, not stored.
- **Your own hearts don't count**, and one person counts once per route, as today.
- **A number of hearts brings a badge.** The highest one shows beside the tag; the list and what is next are on your own page:

  | Hearts | Badge         |
  | ------ | ------------- |
  | 1      | First tracks  |
  | 10     | Pathfinder    |
  | 50     | Trailblazer   |
  | 200    | Mountain goat |
  | 1000   | Golden eagle  |

  The numbers are guesses, to be set again when we see how many hearts people give. They and the names are one list in core.

**Making it about good routes, not many or famous ones.** A total alone favours whoever shares most, or first on the best-known
peak. Two badges for something else:

- **New ground:** the first shared route in a part of the map that had none, once five people have given it a heart. This rewards
  filling the empty parts of the map.
- **All year round:** routes with ten hearts in both winter and summer.

**The app tells you when it matters,** quietly: "Your routes got 3 hearts since last time" under Settings → Account, and once when you
earn a badge. No push messages, no mail.

**What we leave out on purpose:** lists of who has the most, badges for steepness, difficulty or danger, badges for sharing often, and
streaks.

### Popular is not safe

Many hearts can make a route look safe, and in avalanche terrain that is dangerous.

- The heart's tooltip says that it means people like the route, not that it is safe. Nothing more on the card.
- With avalanche insight on, the forecast along the route shows as for any other, and steep slopes come from the
  terrain, never from what the author wrote.
- The author can't state a danger or a safety grade. A grade of difficulty is part of the description, in their words.
- Badges never sit on the map, only by the tag.

## Reporting and looking after it

This is the first content in Whitelark that strangers write and everyone sees. The maintainer can't look at every route, so it
must mostly run by itself.

**"Report"** is on every shared route and on every person's page. Pick a reason, and add a line if you like:

| Reason                 | What it does                                                            |
| ---------------------- | ----------------------------------------------------------------------- |
| Unsafe                 | From three people: "Reported as unsafe" on the card. The author sees it |
| Wrong or out of date   | The same, with "Reported as wrong"                                      |
| Closed or private land | From three people: hidden                                               |
| Not theirs to share    | From three people: hidden                                               |
| Offensive or spam      | From three people: hidden                                               |
| Something else         | Only goes to the list                                                   |

- **Three different accounts** are needed for any effect, and an account counts once per route. Reports without an account are taken too, but
  only go to the list, or anyone could hide what they like.
- **Unsafe and wrong mark a route, they don't hide it:** a warning helps more than a gap on the map, and people disagree about both.
  The mark goes when the author has changed the description, and comes back with three new reports.
- **An author whose routes are hidden three times** can't share more until the maintainer has looked.
- **Text with web addresses** is refused when sharing. Ten new routes a day per account.
- **Hide this person:** you no longer see what they share. Kept with your settings.
- **The list** of what is hidden or reported is in the app for the accounts named in `MODERATORS`: show again, take down with a reason, or
  stop a person from sharing. A mail, once a day at most, when something new is on it. Hidden routes stay hidden until
  someone looks, so nothing gets worse by waiting.
- **The author is told why** a route was hidden or taken down, in the app.

What others ask of us (looked up 2026-12-25, to be read in full before launch):

- **Apple** (guideline 1.2) wants a filter before things are posted, a way to report with a timely answer, a way to block
  people, and likely a published contact. Without a person looking first, there is only the check for web addresses and the limits: Apple may
  ask for more. Reviewers have asked for an answer within 24 hours, according to posts in Apple's forum.
- **The EU's Digital Services Act** spares small operators most of the rules for platforms, but not, as we read it, a way to report
  and a reason when something is taken down. It had not been taken into Norwegian law in what we found, but a law is on its way,
  and users in the EU count from the start.
- Someone who knows the law should read the rules, the privacy note and the licence before launch.

**Closed areas:** wildlife zones, seasonal bans. The rules ask people to keep out of them, and it is a reason to report. When
sharing, the route is checked against official maps, country by country, where a live open source exists: Norway and Switzerland
so far ("What step 5 settled").

## How it is built

- **A shared route is a `LibraryRoute`** with source `user`, as the types already allow. Its id is `user:<random>`, so hearts
  work as they are, and `credit.author` is the tag.
- **In the accounts' database,** behind a port: only the accounts Worker reaches it. A table `shared` (id, account, words, line,
  state, times), one with the map squares each route touches, and one for reports. The line has at most 2000 points.
- **Read at the same addresses as the others:** `/api/routes/user/11/<x>/<y>` and `/api/routes/user/route/<id>`. The main Worker asks
  the accounts Worker through an adapter for the same port as the other sources (`services/edge/src/sharedRoutes.ts`), without the cookie. At most 20 routes of each activity a square, those with the most hearts first.
- **Cached for five minutes,** not a day: what is taken down must be gone soon. The app asks for shared routes only online, with
  the source on, and never in pack mode.
- **An author has a public id of their own,** random and kept in `profiles`. The account's id never leaves the server, and the tag can
  change without losing the credit.
- **Writing** is under `/api/account/shared`, guarded like sync: ten new routes a day per account, 200 in all.
- **Totals and badges** are counted in the database when asked for, and cached with the answer. If counting gets slow, a number is kept
  per route.
- **Self-hosting:** each stack has its own shared routes. Off unless `SHARING=on`, as whoever turns it on must look after it.
- **For everyone who shares:** shared routes go into "Download my data". `PRIVACY.md` says what is public. The rules are a note in the
  repo too (`SHARING.md`): your own routes, no closed areas, no private homes, be decent. The app only links to them.

### What step 1 settled

- **Code:** rules and cutting in `packages/core/src/sharedRoute.ts`, `services/accounts/src/shared.ts`, and in the app `route/shared.ts` and
  `route/ShareForm.tsx`.
- **The ends are cut by distance as the crow flies,** 250 to 500 m, not along the line: a track that winds about near home is cut until it
  is really away. The map shows what is left while the form is open.
- **Recorded or drawn:** an imported route is now marked as such. Older ones are taken for recordings when they have more than 40
  points.
- **One shared copy per route.** The server keeps which of your routes it came from, and tells only you.
- **The tag can't be removed** while routes are shared, as it is their credit. It can be changed.

### What step 2 settled

- **Code:** reasons in `packages/core/src/report.ts`, `services/accounts/src/reports.ts`, and in the app `route/ReportForm.tsx`,
  `route/hiddenPeople.ts` and `account/Reported.tsx`.
- **Three people must give the same reason.** Someone who reports a route again replaces their last report.
- **After "It is fine" or "Show it again",** those who reported the route don't count for it any more, or the same three could hide it
  for ever. What they send still reaches the list.
- **Hidden three times** counts routes hidden or taken down, also when the author has removed them since. A moderator's "Show it again"
  takes one off, "Let them share again" all of them. It stops new routes; those already shared stay.
- **No filter for bad words** (the maintainer, 2026-12-27). Lists and packages were tried: they miss disguises, and refuse ordinary
  words of other languages ("con", "bitte", "slutt") and names of places (Helvete, Regina). Reports and moderators take care of those.
  **Obsolete since 2026-12-28:** it was about the app itself, as things were then. Words are now looked at by the review, a service apart (`docs/PLAN-review.md`).
  Web and e-mail addresses are still refused in a route's text, against adverts.
- **The daily mail** goes out when someone reports, or opens the app signed in, not at a fixed time. It says only how many.
- **Not signed in:** ten reports a day per sender, and 20 kept per route.

### What step 3 settled

- **Code:** what everyone may read in `services/accounts/src/everyone.ts`; in the app `map/libraryRoutes.ts`, `route/PersonCard.tsx` and
  `route/RouteCredits.tsx`.
- **"Shared by users" is on** wherever ready-made routes are on and the server has sharing. One switch turns it off. All
  activities show, also those no other source has (paddling, climbing).
- **Only the most popular show** (the maintainer, 2026-12-27), also so that people heart a route that is there rather than share it
  once more: of each activity in each square, the 6 with the most hearts below zoom 12, 12 below zoom 13, and 20 from there. The rest are
  found on their authors' pages only. Each activity is ranked by itself: turning one on never hides another.
- **The same routes at every zoom.** The squares are the same size however close the map is, so zooming in only adds routes. One
  through several squares counts with its best place in those loaded (`map/routeRank.ts`), whichever came first.
- **The more hearts, the stronger the line:** wider and less pale, up to 50 hearts. It goes by the number of hearts, not by the routes
  around it, so that a route looks the same everywhere.
- **Tried with 3,000 made-up routes and 20,000 hearts** in one place, on one computer. A square that 1,989 routes touch took 0.06 s to
  answer, 0.01 s from the cache, and is 37 KB.
- **Five minutes at most:** a route that is hidden, taken down or taken back can still be on others' maps that long. Opening it asks the
  server, so it may say "This route is no longer shared" before it is off the map.
- **A route touches at most 300 squares.** Longer lines can't be shared.
- **Hearts on your own route aren't counted,** and its card has no heart to give.
- **Reporting a person** is about their tag and picture, so there are two reasons: offensive or spam, and something else. Three people
  hide the tag and the picture, not the routes. A moderator shows them again or takes them away; then the person must pick a new tag.
- **Hiding a person** takes their routes off your map at once.
- **Signed out,** "Share" shows where the server has sharing, and opens signing in.
- **`SHARING=on` can't be deployed without `MODERATORS`.**

### What step 4 settled

- **Code:** the badges and their rules in `packages/core/src/badges.ts`, the counting in `services/accounts/src/standing.ts`, and in the app
  `route/Badges.tsx`, `route/standing.ts` and `account/OwnHearts.tsx`.
- **Where they show:** the badge beside the tag on a route's card, the total and the badge on the person's page, and under Settings → Account. Your own
  page has the whole list, with what each takes and how far the next one is. Not on the map or in the list of routes under a tap.
- **Two numbers:** the total has every heart but your own. The badges count at most three from each person, so "38 of 50" can be less than the
  total; the "i" by the list says why.
- **New ground:** no older shared route that others can see goes through any of the map squares (about 9 km wide in Norway) this one
  touches. Brushing an empty square with a long route isn't enough. Ready-made routes from other sources don't count as being there first.
- **All year round** takes two routes, so that one marked for every month doesn't do. The months are the author's, or those usual for
  the activity; a climb without months counts for neither.
- **News:** a dot on the settings button when there is a new badge, which then opens Settings → Account. There it says which, and how many hearts
  since last time. What you have been told is a synced setting (`heartsSeen`), so you are told on one device only. A badge that is lost and
  comes back is no news.
- **Counted for one person at a time,** never for a map square. A person with 50 routes and some 350 hearts, among 3,000 routes: about
  0.1 s the first time, then from the cache for five minutes. Your own numbers are always fresh.

### What step 5 settled

- **It warns, and never stops anyone.** No source has every ban, and most areas have ways that are open. The share form names the
  areas, says when they are closed, and links to the official page. The rule is behind the "i", in the source's own words.
- **What counts:** at least 30 m inside the area, more than 40 m from a way drawn as open, in a month the route is good. A route with
  no months, or an area without dates ("En cas de neige"), counts. A rule for snow sports only is left out for other activities.
- **Norway:** Miljødirektoratet's "Restriksjonsområder - Naturvern", NLOD 2.0: 651 areas in nature reserves and other protected
  areas, all with dates. Mostly bird reserves by the coast and at wetlands. Paths that are open are only in the text, so a route on a
  marked path may be warned about.
- **Switzerland:** the environment office's and the cantons' wildlife zones (1146) and federal game reserves (43), from geo.admin.ch,
  free with the source named. Some zones ask people to keep out, others tell them to; the warning says which. The open ways are drawn.
- **Tried on real routes, 2026-12-26:** of 763 official Swiss ski routes in seven areas, 38 get a warning (5 %). Without the open
  ways it would be 140.
- **Not covered:** bans a municipality makes (avalanche, wild reindeer, camping), private land, other countries, and Swiss zones a canton has
  not reported. Routes already shared are not checked again when an area changes. Someone opening a shared route sees no warning.
- **Code:** `packages/core/src/closed.ts` (what counts), `norway/restrictions.ts` and `switzerland/wildlife.ts` in the adapters,
  `services/edge/src/closed.ts` (`/api/closed/<source>/11/<x>/<y>`, kept a day), and in the app `data/closed.ts` and
  `route/ClosedAreas.tsx`. Another country is one more adapter. The app asks for the map squares the route goes through, never sending
  the line.

## When something goes away

- **You take a route back:** gone from the map within minutes. Copies others have saved stay theirs, as the licence can't be
  called back; the rules say so.
- **You delete your account:** your shared routes go with it, as the app promises that everything is gone.
- **A hearted route that is gone** stays in the list as "no longer shared" until the heart is taken back.
- **Badges follow the count:** a route taken down takes its hearts along.

### One model for official and shared routes

The maintainer, 2026-12-28: they are the same thing, so they are handled the same.

- **One type, one port, one way through the app.** `LibraryRoute` and `RouteSource` in core; an adapter per provider, and one for our own
  database. The same addresses, loading, ranking, drawing and lists.
- **Official is a mark** that follows from where a route is from (`isOfficial` in `routeLibrary.ts`, the only place that checks). It shows as a
  check mark in lists, and as a word on the card.
- **An official route weighs as much as a shared one with 50 hearts** (`routeWeight`): the same line on the map, always shown, and it takes no
  place from the shared ones. One without a name stays thinner.
- **What still differs, on purpose:** shared routes are kept five minutes, not a day (`routesKeptS`), as they may be taken down; they can be reported, and
  their author has a page. "Shared by users" still turns them off (the maintainer: keep it).

## Decisions

Given by the maintainer 2026-12-25:

1. **Hearts are the only measure.** They add up per person and bring badges; the app never says "kudos". The aim is to reward sharing
   good routes.
2. **Signing in is enough to share,** and only signed-in users can. Nobody approves routes first.
3. **Any shared route can be reported,** with a reason (unsafe, wrong and so on).
4. **The app stays clean:** no text about what we share and store. That is in the repo.

Proposed, and not objected to:

5. **What a report does:** the table above. Three people are needed; unsafe and wrong mark a route, the others hide it.
6. **One licence, CC BY 4.0,** with the tag as credit.
7. **Shared routes go when the account is deleted.**
8. **The badges:** the names and numbers above, and the two that aren't about the total.
9. **At most three hearts from the same person count towards badges,** so that two friends can't lift each other. The total shows them
   all.
10. **No list of who has the most.**
11. **Off by default** in a self-hosted stack.

## Steps

Each can be shipped on its own, but nobody else sees a shared route before step 3: reporting has to be there first.

1. **Share and take back:** the table, the endpoints, the sharing step with the cut ends, "my shared routes". Only you see them. Tests:
   signed out can't share; another account can't change them; the cut ends are never in the shared copy, nor in any answer to others.
2. **Reporting:** the reasons and what they do, hiding a person, the list for `MODERATORS`, the rules, the daily mail. Tests:
   who may do what; three accounts mark or hide, one account three times doesn't, and neither do reports without an account.
3. **On the map for everyone:** the source, the card with the author, a person's page. Checked with a few thousand made-up routes in
   one place, for speed and for what a crowded map looks like.
4. **Totals and badges,** with the message when one is earned.
5. **Closed areas:** try the official sources in Norway and Switzerland, then a check when sharing.

Before step 3 is live: the rules and `PRIVACY.md` have been checked, and the app's page in the App
Store says that it has content from users.

## Not in this plan

Photos of routes (a plan of their own: `docs/PLAN-route-photos.md`), comments, following people, trip reports, and one shared library for all self-hosted stacks. Strava's data
can't be shared (`docs/PLAN-accounts.md`, "Later: Strava").
