# Contributing to Whitelark

Thank you for helping. Whitelark is one map app for many outdoor sports, built on free and open data
([README, "Why Whitelark"](README.md#why-whitelark)). New sports, new countries and new data sources are especially
welcome.

## Before you start

- **Small fixes:** open a pull request directly.
- **Bigger changes** (a new feature, layer, country or data source): open an issue first, so we can agree on the shape
  before you spend time on it. For a data source, use the "New data source or country" template.
- **Security problems:** don't open an issue; see [SECURITY.md](SECURITY.md).

## Set up and run

You need Node (the version in `.node-version`) and pnpm (the version in `package.json`, `packageManager`; `corepack
enable` sets it up).

```bash
pnpm install
pnpm ingest      # fetch live data for the local area (about 40 s); the app shows little without it
pnpm dev         # the app on http://localhost:5199
```

The conditions stack (weather tiles for whole countries) runs in Docker: see [infra/README.md](infra/README.md).

## Before you open a pull request

```bash
pnpm format:check
pnpm typecheck
pnpm test
pnpm --filter @whitelark/app build
```

CI runs the same on every pull request, and it must pass before a merge.

- **Formatting:** [Biome](https://biomejs.dev) formats TS, JSON, CSS, Markdown and YAML (`biome.json`).
  `pnpm install` sets up git hooks that format the files you commit; `pnpm format` formats everything (and the Python
  in `pipeline/packs` with ruff, if you have uv). For `git blame` without the big reformat:
  `git config blame.ignoreRevsFile .git-blame-ignore-revs` (GitHub does this by itself).
- **Commit messages and pull request titles** follow [Conventional Commits](https://www.conventionalcommits.org):
  `type(scope): what changed`, for example `feat(app): wind arrows in 3D` or `fix(adapters): Regobs depths in cm`.
  The hooks check your commit messages, and CI checks the pull request's title, which becomes the commit on `main`.
  To skip the hooks once: `git commit --no-verify`.

- **UI changes:** try them in a browser, on a phone-sized window too (720 px and narrower), and add a screenshot to the
  pull request.
- **Decoding upstream data:** add a test with a saved real response in `packages/adapters/test/fixtures/`, with
  personal names removed. Also run your decoder over a batch of real records and read the output; unit tests alone
  miss most problems.
- **Docs:** update the README next to the code you changed (for the app, `apps/app/README.md`), and for anything a user would notice, add a
  note for the next release: a file of your own in `apps/app/release-notes/next/` (see its README). The id and
  title come when the maintainer releases.

## How the code is laid out

[AGENTS.md](AGENTS.md) has the rules in full (it is written for coding agents, but it is the best guide for people
too), and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains why. In short:

- `packages/core` holds the domain types and pure logic: no DOM, no fetch, no upstream field names.
- `packages/adapters` has one file per upstream API, in a folder per country. Only adapters know upstream formats.
- `apps/app` is the UI. All MapLibre code is in `src/map/`, and storage is in `src/data/`.
- Follow the UI principles in AGENTS.md: readable outdoors, absolute colour scales, symbols always explained, and the
  middle of the map kept free. Use the shared buttons in `ui/Button.tsx` and one CSS file per component.
- Write in the UI and docs the way the rest does: plain, short sentences, no jargon without an explanation.

## Adding a data source or country

See [Adding a data source](packages/adapters/README.md#adding-a-data-source). A new source must:

- have a licence that allows our use, and its credit shown in the app (Settings → Data sources);
- if it needs a key, be fetched by our servers only, never by the app, with the key kept out of git;
- be fetched politely: cached, within the provider's limits, with a User-Agent naming Whitelark (whitelark.app).

Observers' free text is never translated. Only fixed keywords may be mapped.

## Licence of contributions

Whitelark is under the [GNU Affero General Public License 3.0](LICENSE). By opening a pull request, you agree that your
contribution is published under the same licence. Only add code and dependencies whose licence is compatible with
AGPL-3.0 (MIT, BSD, ISC, Apache 2.0, MPL, LGPL and GPL-3.0 are fine).

AI-assisted contributions are welcome (much of Whitelark was written with Claude). You are responsible for what you
submit: read it, run it, and test it.

## Be kind

Be patient and respectful in issues and reviews. Everyone here is giving their own time.
