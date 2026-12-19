// Commit messages and pull request titles follow Conventional Commits (https://www.conventionalcommits.org):
// `type(scope): what changed`, e.g. `feat(app): wind arrows in 3D`. Checked by the commit-msg hook (lefthook.yml) and,
// for the title that a squash merge puts on main, by .github/workflows/pr-title.yml. See CONTRIBUTING.md.
export default {
  extends: ['@commitlint/config-conventional'],
  // `pnpm release` commits `Release <id>: <title>` (apps/app/scripts/release.ts).
  ignores: [(message) => /^Release \d+\.\d+: /.test(message)],
  rules: {
    // Subjects may start with a name: `feat: Austria; weather, avalanche forecasts…`.
    'subject-case': [0],
    // The repo's line width, as in biome.json.
    'header-max-length': [2, 'always', 120],
    'body-max-line-length': [2, 'always', 120],
    'footer-max-line-length': [2, 'always', 120],
  },
};
