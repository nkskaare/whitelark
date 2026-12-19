# Plan: renaming Snowy to Whitelark

The app is becoming a weather and mountain app for the whole year (ski touring, paragliding, hiking), so "Snowy" is
too tied to winter. It is also crowded: an iOS ski app called "Snowy Winter Tracker" exists, and no snowy domain is
free. The new name is **Whitelark**: a made-up mountain bird. Larks live high up (the shore lark is _fjellerke_ in
Norwegian), and white stands for light, sky and high places. Chosen 2026-12-14.

## Checked 2026-12-14

- **Free:** whitelark.app, whitelark.dev, whitelark.co, whitelarkweather.com, getwhitelark.com; the handle
  @whitelarkapp on GitHub, Bluesky and X.
- **Taken:** whitelark.com (parked since 2011); whitelark.io (a payments platform, a different field); @whitelark.
- **No app and no trademark** called Whitelark found (web, App Store, trademark aggregators). Not yet searched in the
  official registers (EUIPO, Patentstyret, USPTO; classes 9 and 42).

## Where the name is today

About 280 mentions in 138 files (main at 7ca134f). Most of them (≈ 120) are the package scope `@snowy/…` in imports. The rest:

| What                        | Where                                                                                                                                                                                                                 | Seen by                         |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| App name and title          | `index.html`, `capacitor.config.ts` (`appName`), `Info.plist` (`CFBundleDisplayName`), `App.tsx` header                                                                                                               | users                           |
| Text in the app             | `Disclaimer.tsx`, `Settings.tsx` (sources), `App.tsx` hints, `core/src/phase.ts` ("an estimate made by Snowy"), `Info.plist` (local network reason)                                                                   | users                           |
| iOS bundle id               | `no.snowy.poc` in `capacitor.config.ts` and `project.pbxproj`                                                                                                                                                         | Apple, test devices             |
| Files the app writes        | GPX `creator="Snowy"` (`core/src/route.ts`), views export `app: 'snowy'`, `snowy-views.json`                                                                                                                          | users, other apps               |
| User agent to upstream APIs | `adapters/src/common/http.ts`, `pipeline/packs/build_pack.py` (`snowy-poc/0.1`)                                                                                                                                       | MET, NVE, Open-Meteo and others |
| Saved on the device         | localStorage `snowy.*` (views, current view, routes, prefs, scales, rail, sections, disclaimer, notes seen, menu, side, footer, parts skip); Cache API `snowy-bundles-v3`, `snowy-conditions-v1`, `snowy-stations-v1` | nobody (internal)               |
| Map protocols               | `snowy-slope://`, `-danger`, `-aspect`, `-field`, `-sun`, `-filter`; CSS class `snowy-ctrl`                                                                                                                           | nobody (internal)               |
| Debug hooks                 | `window.snowyMap`, `__snowyMap`, `snowyTiles`, `snowyWeather`                                                                                                                                                         | developers (AGENTS.md)          |
| Packages                    | root `package.json` (`snowy`), `@snowy/core`, `adapters`, `windmodel`, `ingest`, `wind`, `conditions`, `tiles`, `app`; `pipeline/packs` (`snowy-packs`)                                                               | developers                      |
| Conditions stack            | Compose project `snowy`, images `snowy-conditions` and `snowy-tiles`, bucket and S3 key `snowy`, volume `snowy-open-meteo_data`; the tile cache's user agent                                                          | developers, map servers         |
| Docs                        | README, AGENTS.md, ARCHITECTURE.md, ROADMAP.md, plans                                                                                                                                                                 | developers                      |

The offline packs in OPFS sit in a folder called `packs`, without the name, so they need nothing.

## Decisions (confirmed 2026-12-14)

1. **Everything is renamed:** names people see, the package scope (`@whitelark/…`), map protocols, CSS, debug hooks,
   the conditions stack and all docs, old plans included. The only "snowy" left is the one-time storage migration,
   which has to read the old keys.
2. **Saved data on devices:** on first start, every `snowy.*` key is copied to `whitelark.*` and the old one deleted
   (`main.tsx`, before anything reads storage), so views, routes and settings survive and the disclaimer is not asked
   again. Caches get new names and the old ones are deleted; they refill from the network.
3. **iOS bundle id:** `app.whitelark`. A new bundle id is a new app on the phone: test devices reinstall and lose
   their packs and settings.
4. **Conditions stack:** renamed in full (project, image, bucket, keys, volumes). It starts empty: Open-Meteo syncs
   its models again and the builder fills the bucket.
5. **User agent:** `whitelark/0.1 (+https://whitelark.app)`, the project's domain (bought 2026-12-14) as the contact;
   the tile cache names it too (`CONTACT_URL`).
6. **Icon:** new. A shore lark (fjellerke) in flight, white on black, drawn by hand in Figma (file "Whitelark") (`apps/app/icon.svg`; the logo with the name in `docs/logo/whitelark-logo.svg`). One 1024 px iOS icon, the web favicon and the splash from the same drawing.
7. **Repository folder:** local only, renamed by hand (`~/Documents/Projects/snowy` → `whitelark`) after this
   lands, outside a Claude session (the session and its worktree live inside it; Claude's memory for the project
   is keyed by the path and moves with it).
8. **Domain:** whitelark.app (bought 2026-12-14). **Not here:** the other domains, handles, the App Store name and the trademark search.

## Steps

1. **Names people see:** title, `appName`, `CFBundleDisplayName`, header, disclaimer, settings, hints, `phase.ts`
   notes, local network text, GPX creator, views export (`app: 'whitelark'`, `whitelark-views.json`; import keeps
   reading old files, it does not check the name).
2. **Storage:** `whitelark.*` keys and the migration from `snowy.*`; new cache names, old caches deleted.
3. **Code names:** map protocols, `whitelark-ctrl`, `window.whitelarkMap`; user agent in adapters and pack builder.
4. **Packages:** `@snowy/*` → `@whitelark/*` in every `package.json` and import, root name, `whitelark-packs`;
   `pnpm install` to rewrite the lockfile; `pnpm typecheck` and `pnpm test`.
5. **iOS:** bundle id in `capacitor.config.ts` and `project.pbxproj`; `npx cap sync ios`; build and run on the
   simulator.
6. **Conditions stack:** Compose, S3 config, `config.ts` default bucket, volume names. Starts empty (decision 4).
7. **Icon:** `apps/app/icon.svg` as the source and the favicon; the iOS icon and splash made from it; `docs/logo/whitelark-logo.svg` for the logo with the name.
8. **Docs:** README, AGENTS.md (name, debug hook), ARCHITECTURE.md, ROADMAP.md, current plan text; release note
   (new id) saying the app is now Whitelark and nothing saved is lost.
9. **Check:** `git grep -i snowy` shows only the storage migration; in the browser, an old profile with
   saved views and routes opens with them all, the disclaimer not asked again; packs still load offline.

## Status

- 2026-12-14: name chosen; plan written; decisions confirmed. Built on main at 7ca134f: the mechanical part is a
  script (every tracked text file: `no.snowy.poc` → `app.whitelark`, `Snowy` → `Whitelark`, `snowy` → `whitelark`,
  except "a snowy summit", the lockfiles, this plan and `nameMigration.ts`), so it can run again over work that
  lands later. Then the storage migration, the icon, the release note (0.52). Checked: typecheck, tests (94 pass), the browser (old `snowy.*` data moves over, views kept, disclaimer not asked again, the map draws through the renamed protocols) and the iOS simulator (name and icon on the home screen). Committed on the branch; the tile-cache HTTPS work still uncommitted on main needs the same rename when it lands. Repository folder still to rename.
