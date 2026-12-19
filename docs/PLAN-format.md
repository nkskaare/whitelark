# Plan: code formatting

From the user (2026-12-19): format the code, ideally as a pre-commit hook. Today the repo has no formatter, no linter
and no git hooks, and CI checks only types, tests and the app build. The code is formatted by hand: long lines (about
120 characters) and dense one-liners.

## What exists (measured 2026-12-19)

- 225 TS/TSX/JS files (about 24,600 lines), 41 CSS files, 44 JSON files, 2 Python files in `pipeline/packs`.
- Two spaces, never tabs. Single quotes (about 5,300 lines with `'`, 770 with `"`, most of those in JSX attributes and
  strings that hold a `'`). Semicolons. Arrow functions always with parentheses (`(x) =>`, never `x =>`).
- Line lengths: half under 43, 95 % under 123, 99 % under 159. 1,438 lines over 120, 572 over 140.
- Trailing commas before a closing bracket on its own line: 150 with, 121 without. No rule today.
- One generated file, `packages/core/src/outlines.ts` (country outlines, one 108,000-character line), and the saved real
  responses in `packages/adapters/test/fixtures/` are data, not code.
- Python: double quotes, lines up to 141.

## What a formatter does to this code

A trial with Biome 2.6 (line width 120, single quotes, semicolons, trailing commas `all`) over a copy of the repo:
339 files change, **+17,835 / −4,778 lines**. TS/TSX/CSS grow from about 38,800 to about 51,800 lines.

Almost all of that is one thing: **a formatter puts each statement of a block on its own line**, and each declaration
of a CSS rule. `return () => { off(); clearTimeout(timer); };` becomes four lines;
`.footer-time { min-width: 0; align-self: start; }` becomes four. Long lines over 120 are wrapped as well.
Neither Biome nor Prettier can keep one-line blocks. dprint (also tried, with `preferSingleLine`) gives the same
size of change (+16,000 / −4,900). The line width barely matters: 100 gives +21,700, 140 gives +15,300.

So the dense style goes either way; the choice is whether that is worth one formatter and a hook. Per kind of file
(Biome, 120): TS +7,741 / −2,181, TSX +5,909 / −1,525, CSS +3,650 / −773, JSON +39 / −7. Python (`ruff format`,
line length 120): +79 / −31.

## Decisions (confirmed 2026-12-19)

1. **Biome** (MIT / Apache-2.0, one binary, no plugins) formats TS, TSX, JS, JSON, CSS, and (added by the user)
   Markdown and YAML. Settings: two spaces, line width **120**, single quotes (double in JSX attributes), semicolons,
   arrow parentheses always, trailing commas **`all`** (the most common now, and smaller diffs later). Formatting
   only: Biome's linter and import sorting off; a short list of lint rules may come later, as its own step.
2. **Left out:** `packages/core/src/outlines.ts` (generated), `packages/adapters/test/fixtures/` (saved responses),
   `apps/app/ios` and other native or built folders, `pnpm-lock.yaml`, and `apps/app/release-notes/`: Biome 2.6 reads
   a file's front matter as Markdown and flattens its YAML (`infra:` loses its keys), which breaks `release.ts`.
   `biome.json` lists the kinds of file it formats rather than the ones it leaves out.
3. **CSS formatted too**, so one rule covers every file; the one-line rules become one declaration per line.
   (The alternative, leaving CSS out with its one-line rules, was turned down.)
4. **Python:** `ruff format` (MIT) with line length 120, run through uv (`uvx ruff`), config in
   `pipeline/packs/pyproject.toml`. Not in the hook or CI (they would need uv); `pnpm format` runs it when uv is there.
5. **Pre-commit hook with lefthook** (MIT), installed by `pnpm install` (a `prepare` script). It runs Biome on the
   staged files only and adds the fixed files back. Skip it once with `git commit --no-verify`.
6. **CI:** a `pnpm format:check` step in `.github/workflows/ci.yml` (Biome only), so a contributor without the hook is
   caught. Root scripts `pnpm format` (write) and `pnpm format:check`.
7. **One reformat commit** for the whole repo, its hash in `.git-blame-ignore-revs` (GitHub reads it; locally
   `git config blame.ignoreRevsFile .git-blame-ignore-revs`). The repo merges by squash only, so the hash is known
   only once the PR is on `main`: the file comes in a small follow-up that names the squashed commit. Timing: after
   PR #14 (`claude/app-query`, TanStack Query, 67 files), which would have conflicted on nearly every file; it merged
   the same day. Dependabot's PRs touch only `package.json`, the lockfile and workflows, so they are fine.
8. **AGENTS.md:** a line in "Commands" (`pnpm format`) and one in "Working agreements" (the hook, the CI check, the
   blame file). `CONTRIBUTING.md` the same in its own words.

9. **commitlint** (MIT, added on the user's wish the same day): commit messages and PR titles follow Conventional
   Commits, as the PR titles since #4 already do. `@commitlint/config-conventional`, with subjects free to start with
   a name (`subject-case` off), lines up to 120, and `pnpm release`'s `Release <id>: …` let through. A commit-msg hook
   (lefthook) checks each commit; `.github/workflows/pr-title.yml` checks the PR title (squash merges put it on
   `main`), rerun when the title is edited. Dependabot's titles become `chore(deps): bump …`.

## Steps

1. Add Biome, lefthook, the config, the scripts and the CI step (no reformat yet).
2. Reformat the repo in one commit.
3. Check: `pnpm typecheck`, `pnpm test`, the app build; a test commit shows the hook formatting a staged file.
4. PR against `main` with CI green, label `no-release-note`; squash-merged.
5. Follow-up: `.git-blame-ignore-revs` with the squashed commit's hash.

## Status

- 2026-12-19: plan written; decisions confirmed as proposed (CSS included, reformat after #14). Then the user added
  Markdown and YAML.
- 2026-12-19: Biome 2.6.11 and lefthook 2.3.3 (exact versions, so everyone formats alike), `biome.json`,
  `lefthook.yml`, `pnpm format` / `format:check`, the CI step, AGENTS.md and CONTRIBUTING.md. Then the reformat
  commit. `.git-blame-ignore-revs` waits for the merge.
- 2026-12-20: commitlint 21.3.0, the commit-msg hook, the PR title workflow, Dependabot's prefix. The last ten
  commits on `main` pass.

Notes:

- The reformat: 276 files, +17,791 / −4,836 lines (Markdown: tables padded, a blank line before lists, `*x*` as
  `_x_`, the code blocks in it formatted as code; YAML: long flow lists one item per line, double quotes).
- Biome left one doc comment in `core/src/snowpack.ts` (before the first `|` of a union) in a different place on each
  run; it now sits after the `|`, where it stays put.
- Git worktrees share one hooks folder. In a checkout without `lefthook.yml` (a branch from before this), the hook
  finds no config and does nothing.
- Python is not in the hook or CI: `pnpm format` runs `uvx ruff@0.17.8 format pipeline/packs` when uv is installed.
