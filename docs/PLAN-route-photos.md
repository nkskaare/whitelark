# Plan: descriptions and photos on routes

Status: draft, 2026-12-27. Nothing is built. The decisions below wait for the maintainer.

Say more about a route than its line can: a proper description, and photos that show where along the way they were taken. For your own
routes first, then for shared ones (`docs/PLAN-sharing.md`, which left photos out).

## What there is today

- **A description** exists only on the shared copy (2000 characters, `SHARE_LIMITS`), written in the share form. Your own route has none to
  edit, though its type has room (`Route.meta.description`), and it would sync as it is.
- **A photo viewer** (`ui/PhotoViewer.tsx`), used for observations: swipe, arrow keys, captions and credit. It can be reused.
- **Avatars** are redrawn on the device and cleaned again on the server (`account/picture.ts`, `services/accounts/src/picture.ts`). Photos
  can go the same way, larger.
- **No room for photos in sync:** an account holds 5 MB in all, as text in the database (`SYNC_LIMITS`). Photos need a store of their own.

## How it works for the user

### Description

- "About this route" on the card of your own route, with a pencil: up to 5000 characters, plain text with line breaks. The placeholder asks for what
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

  ```ts
  type RoutePhoto = {
    id: string;
    caption?: string;
    /** Where it was taken, or was put. */
    at?: LatLon;
    /** Metres along the line; absent when it is off the line. */
    d?: number;
    /** Where the camera pointed, degrees from north. */
    heading?: number;
    width: number;
    height: number;
  };
  ```

  When the line changes, `d` is worked out again from `at`. Reversing the route turns the order round.

- **Reading the photo:** a small EXIF reader of our own (place, direction, time, turn), or `exifr` (MIT). Decided in step 1, by what real photos need.
- **Two sizes,** made on the device: 1600 px on the long side (about 400 KB) and 320 px (about 25 KB). JPEG, as the server's check knows it.
- **On the device:** the pictures in the browser's file store (OPFS, as map packs), the list in the route itself, so that it syncs. Works offline.
- **On the server:** a bucket of its own, `whitelark-photos`, that only the accounts Worker reaches. Never the public one with weather and maps. In the
  EU, as the database. Locally the SeaweedFS we have. Off unless the bucket is set, so a self-hosted stack chooses.
- **Shared photos** are copies under a random name, read through the Worker at `/api/routes/user/photo/<id>/<size>` and kept five minutes, so
  that one taken down is gone soon.
- **Deleting:** the database can't delete from a bucket along with a row. What is to go is put on a list in the same statement, and cleared from the
  bucket right after, and again daily if that failed. Deleting an account clears its photos the same way.
- **"Download my data"** gets the pictures too, so it becomes a zip file.

### Limits and cost

- 20 photos a route, 200 MB an account (about 450 photos).
- 1000 people with 100 photos each are about 42 GB. At R2's price as we know it ($0.015 per GB a month, first 10 GB free; check before building)
  that is about half a dollar a month. Looking after them costs more than keeping them.

## Reporting

Photos from strangers are the biggest step up in what a moderator must handle.

- **The reports on a route** cover its photos. A new one, "A photo", names which, and three people hide that photo, not the route.
- **Moderators** see the photos in their list, and can take down one.
- **Illegal pictures:** before shared photos go live, look at scanning tools (Cloudflare offers one for known pictures of child abuse) and at what
  the law asks of us. This belongs with the legal check that `docs/PLAN-sharing.md` already asks for.
- **A switch of its own,** `SHARING_PHOTOS=on`, apart from `SHARING=on`.

## Decisions

Proposed, to be confirmed:

1. **Own routes first, shared photos after,** so that everything but strangers' pictures can be used early.
2. **Your own photos sync** between devices when signed in (step 4). The alternative: they stay on the device that has them, which is less to
   build and keep, but they are lost with the phone.
3. **Shared photos show their exact spot,** but for the cut ends. That is the point of the feature.
4. **The same licence as the route,** CC BY 4.0, with the tag as credit.
5. **One free text,** not fixed fields such as "Parking" and "Dangers": fields differ by sport, and empty ones look unfinished.
6. **The limits:** 5000 characters, 20 photos a route, 200 MB an account.
7. **No videos,** and no photos on other people's routes.

## Steps

Each can ship alone.

1. **Try real photos:** from an iPhone and an Android phone, in the browser and the iPhone app. Fill in the table above.
2. **Description** on your own routes, taken along when sharing, in and out of GPX. Doesn't wait for step 1.
3. **Photos on your own routes, on the device:** adding, placing, moving, the marks on map and profile, the row and the viewer.
4. **Sync of photos:** the bucket, the limits, deleting, the export.
5. **Shared photos:** picking, the cut ends, the reports and the moderators' list, the rules and the privacy note. Not live before the
   legal check.

## Not in this plan

Notes at points along the route (parking, a crossing), trip reports, comments, pictures of the same place over the seasons.
