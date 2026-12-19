// What changed, newest first, for the settings' release notes: one file per release in ../release-notes/, read at
// build time (the format: releaseNotesFormat.ts). Notes for the next release are in ../release-notes/next/ until
// `pnpm release` joins them. The newest id is remembered as seen (whitelark.notes.seen): until then the settings
// button carries a dot.
import { compareIds, parseRelease, type Release } from './releaseNotesFormat';

export type { Release } from './releaseNotesFormat';

const files = import.meta.glob<string>('../release-notes/*.md', { query: '?raw', import: 'default', eager: true });

export const RELEASES: Release[] = Object.entries(files)
  .map(([path, text]) => parseRelease(path.replace(/^.*\/|\.md$/g, ''), text))
  .sort((a, b) => compareIds(b.id, a.id));

const SEEN = 'whitelark.notes.seen';
export const hasUnseenNotes = () => localStorage.getItem(SEEN) !== RELEASES[0].id;
export const markNotesSeen = () => localStorage.setItem(SEEN, RELEASES[0].id);

/** The version in use: the newest release, and the commit it was built from (vite.config.ts; empty without git). */
export const VERSION = RELEASES[0].id;
export const COMMIT = __COMMIT__;
/** Where the code is. Anyone hosting a changed copy must offer its own code (AGPL): VITE_SOURCE_URL points there. */
export const SOURCE_URL: string = import.meta.env.VITE_SOURCE_URL || 'https://github.com/nkskaare/whitelark';

declare const __COMMIT__: string;
