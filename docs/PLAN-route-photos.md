# Plan: descriptions and photos on routes

Status: confirmed by the maintainer 2026-12-27. **Steps 2 and 3 are built:** descriptions, and photos on your own routes, kept on the
device. **Step 4, sync, is built and off:** the app asks once whether the server keeps photos, and does nothing when it doesn't.
It stays off in the cloud until scanning is in place, which is a program of its own ("Scanning and moderation"). Step 1, trying real phones, is still to do.

Say more about a route than its line can: a proper description, and photos that show where along the way they were taken. For your own
routes first, then for shared ones (`docs/PLAN-sharing.md`, which left photos out).

## What there is before this

- **A description** exists only on the shared copy (2000 characters, `SHARE_LIMITS`), written in the share form. Your own route has none to
  edit, though its type has room (`Route.meta.description`), and it would sync as it is.
- **A photo viewer** (`ui/PhotoViewer.tsx`), used for observations: swipe, arrow keys, captions and credit. It can be reused.
- **Avatars** are redrawn on the device and cleaned again on the server (`account/picture.ts`, `services/accounts/src/picture.ts`). Photos
  can go the same way, larger.
- **No room for photos in sync:** an account holds 5 MB in all, as text in the database (`SYNC_LIMITS`). Photos need a store of their own.

## How it works for the user

### Description

- "About this route" on the card of your own route, with a pencil: up to 5000 characters, plain text with line breaks. It is a field of its own (`Route.description`), apart from what a source says of a ready-made route. The placeholder asks for what
  helps: "Where to park, the way up, the way down, what to look out for".
- Sharing starts from that text, instead of an empty field. You can still change it for the shared copy alone.
- It goes into the GPX file, and is read from one.

### Photos

- **Add photos** on the route card: several at once, each with an optional caption (200 characters).
- **Each finds its place by itself** when the photo knows where it was taken. The app puts it at the nearest point of the line.
- **Without a place, you put it there:** it waits as "Not placed", and you tap the line, on the map or on the profile. A photo that is placed
  can be moved the same way. It may also stay without a place.
- **On the map,** the open route has a small camera mark for each. With the direction the camera pointed, where the photo has it, the mark
  shows that too. Marks that would overlap become one with a number.
- **On the profile,** a tick at the same distance. Touching either shows the photo.
- **On the card,** a row of small pictures in the order of the route. A tap opens the viewer, which says how far along and how high:
  "4.2 km · 1640 m". Stepping through the photos moves the mark on the map, so the route can be walked in pictures.
- Only for the open route. The map with many routes has no photos on it.

### Rules for placing

- **Within 100 m of the line:** at its nearest point.
- **Farther away** (a summit seen from the side, a detour): at its own spot on the map, without a tick on the profile.
- **More than 2 km away:** likely another trip. Not placed, and the app says so.
- **The way up and down the same track:** the line passes the place twice. The photo takes the pass that fits between its neighbours by the time
  taken, else the first. The time is used for this on the device only.

## Do photos bring their place?

Looked up 2026-12-27, not tried on phones. **Step 1 is to try it**, as the feature leans on it:

| From                               | Place kept?                                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------ |
| A computer                         | Expected: the browser hands over the file as it is                                                     |
| iPhone, from the library           | Yes since iOS 17, by Apple's WebKit people, if "Location" is on under "Options" in the picker          |
| iPhone, taken from within the page | No, in reports from 2023                                                                               |
| Android, in the browser            | Reported removed by the system's photo picker. A way to allow it was reported to be on its way in 2026 |

Sources: [WebKit 257534](https://bugs.webkit.org/show_bug.cgi?id=257534), [WebKit 263192](https://bugs.webkit.org/show_bug.cgi?id=263192),
[Google's issue 243294058](https://issuetracker.google.com/issues/243294058),
[Android Authority](https://www.androidauthority.com/android-photo-picker-location-3683074/).

So **placing by hand must be good, not a way out for a few.** The app says why once, where it helps: "This photo doesn't say where it was
taken. Tap the line to place it." On the iPhone app, a native picker could read the place itself, if the page's own can't.

## Privacy

A photo tells more than a line: where, when, with what, and who is in it.

- **The original never leaves the device.** The app reads place, direction and time, then draws the picture anew, so that nothing else
  follows along. The server checks again, as for avatars.
- **What is kept:** the picture, its caption, its spot and its direction. For others, **no time taken**.
- **The cut ends hold for photos too.** Sharing with "Cut the ends" on leaves out photos taken on or near a part that was cut, also those farther off the
  line but within the cut distance of the old end. The form says how many. Tests: no such photo or spot in any answer to others.
- **You pick which photos to share.** None is ticked from the start.
- **People:** `SHARING.md` gets a rule: no faces of others without their yes, no number plates or homes.
- `PRIVACY.md` and the text the iPhone shows when asking for the camera (now "only … for your avatar") change with it.

## How it is built

- **Core** (`packages/core/src/routePhotos.ts`), pure and tested: the type, the limits, and placing on a line.

  A photo keeps only where it was taken; its place on the line is worked out each time (`photosAlong`), so it follows when the line
  changes. One put on the profile by hand also keeps which pass it was.

- **Reading the photo:** a small EXIF reader of our own (`route/exif.ts`): place, direction and time.
- **Two sizes,** made on the device: 1600 px on the long side (about 400 KB) and 320 px (about 25 KB). JPEG, as the server's check knows it.
- **On the device:** the pictures, and what is known of each, together in IndexedDB (`route/photoStore.ts`), not in the synced route: a server may keep
  routes and not photos. Works offline.
- **Sync** (`apps/app/src/account/photoSync.ts`), after the routes: one list from the server, then one photo at a time. The last change to a caption or
  place counts. A device deletes a photo only when the server says that the user deleted it. One that the server just doesn't have is sent again, so that a
  server that lost its data takes nobody's photos. All photos are fetched to every device, also over a phone's own connection.
- **On the server:** a bucket of its own, `whitelark-photos`, that only the accounts Worker reaches. Never the public one with weather and maps. In the
  EU, as the database. Bound to the Worker (R2), so there are no keys; locally Wrangler keeps it beside the database, as anyone can read our SeaweedFS.
  The endpoints, and how to turn it on: `services/accounts/README.md`, "Photos".
- **Shared photos** are copies under a random name, read through the Worker at `/api/routes/user/photo/<id>/<size>` and kept five minutes, so
  that one taken down is gone soon.
- **When it was taken is never sent.** The app works out the pass from it first, and sends that.
- **Deleting:** the database can't delete from a bucket along with a row. It puts what is to go on a list by itself (triggers), also when the route or the
  account goes, and the list is cleared right after, and daily for what failed. When a deleted route comes back, by an edit on another device,
  that device sends its photos again.
- **"Download my data"** is a zip file when there are photos, with the pictures in it.

### Limits and cost

- 20 photos a route, 200 MB an account (about 450 photos).
- 1000 people with 100 photos each are about 42 GB. At R2's price as we know it ($0.015 per GB a month, first 10 GB free; check before building)
  that is about half a dollar a month. Looking after them costs more than keeping them.

## Scanning and moderation

Photos from strangers are the biggest step up in what must be looked after. The maintainer, 2026-12-27: **scanning and moderation are done apart
from the Worker and the app**, by a program of their own. So the two agree on little, and neither knows how the other works:

- **Every photo sent to a server starts as `waiting`.** Only the scanner makes it `clear` or `refused`. Nothing else can, and there is no
  time after which a waiting one passes: with the scanner down, photos wait. A refused one is for nobody, its owner included.
- **Only `clear` photos are ever answered to anyone but their owner.** The Worker checks this on each read, in one place, with a test
  for each state.
- **The scanner asks, the Worker doesn't call it.** With a key of its own it can list what waits, read a picture and give its verdict, and
  nothing else: not whose it is, nor routes or accounts.
- **A new picture is a new photo:** a verdict is for the bytes it was given for (their hash goes along), so nothing can be swapped after.
- **Moderation the same way:** a report on a photo puts it back to `waiting`. What a moderator uses to look at it is not this app.
- **It can't be turned on without:** `PHOTOS=on` is refused at deploy, as `SHARING=on` is without `MODERATORS`, unless the scanner's
  key is set.

**What there is to build it from,** looked up 2026-12-27, nothing tried:

- **No ready service does it all.** The scanner is a small program of ours that asks others: a Worker that runs every few minutes is enough.
- **Cloudflare's own [CSAM Scanning Tool](https://developers.cloudflare.com/cache/reference/csam-scanning/) doesn't fit.** It looks at pictures as they are served
  through Cloudflare's cache. Ours never are while they wait, and it gives no verdict to act on. Worth turning on besides, once shared photos are cached.
- **Known pictures of child abuse:** [PhotoDNA Cloud Service](https://www.microsoft.com/en-us/photodna) (Microsoft, free once they have approved you) or
  [Image Intercept](https://www.iwf.org.uk/imageintercept) (IWF, for small businesses that qualify). Both must be applied for, which can take time and may be refused.
- **Nudity and violence:** a picture model, run by a service or by ourselves. We found none made for this at Cloudflare, but didn't go through its whole list.
- **What a machine is unsure of** needs a person, and a page for them.

Still to be found out, for the scanner's own plan: which tools (known pictures of child abuse, nudity, violence), what the law asks of us (also whether a
refused picture must be deleted or kept as evidence; now it stays, unseen, until its owner deletes it), and
who looks at what a machine is unsure of. This belongs with the legal check that `docs/PLAN-sharing.md` asks for.

## Decisions

Confirmed by the maintainer 2026-12-27:

1. **Own routes first, shared photos after,** so that everything but strangers' pictures can be used early.
2. **Your own photos sync** between devices when signed in (step 4). Until then they stay on the device that has them.
3. **Shared photos show their exact spot,** but for the cut ends. That is the point of the feature.
4. **The same licence as the route,** CC BY 4.0, with the tag as credit.
5. **One free text,** not fixed fields such as "Parking" and "Dangers": fields differ by sport, and empty ones look unfinished.
6. **The limits:** 5000 characters, 20 photos a route, 200 MB an account.
7. **No videos,** and no photos on other people's routes.
8. **No photos in the cloud before scanning is in place,** and scanning and moderation are apart from the Worker and the app.

## Steps

Each can ship alone.

1. **Try real photos:** from an iPhone and an Android phone, in the browser and the iPhone app. Fill in the table above.
2. ✅ **Description** on your own routes, taken along when sharing, in and out of GPX.
3. ✅ **Photos on your own routes, on the device:** adding, placing, moving, the marks on map and profile, the row and the viewer.
4. **Sync of photos.** Off in the cloud.
   - ✅ The server: the bucket, the states and the scanner's way in, the limits, deleting, what is known of them in the export.
   - ✅ The app: sending and fetching, what it says of a photo that waits or was refused, the pictures in "Download my data", `PRIVACY.md`.
5. **Shared photos:** picking, the cut ends, the reports, the rules and the privacy note. Not live before the scanner and the legal check.

## Not in this plan

Notes at points along the route (parking, a crossing), trip reports, comments, pictures of the same place over the seasons.
