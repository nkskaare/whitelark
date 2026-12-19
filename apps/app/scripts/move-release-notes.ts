// One-off (2026-12-19): moves the RELEASES array out of src/releaseNotes.ts into one file per release in
// release-notes/. Kept in git history only.
import { readFileSync, writeFileSync } from 'node:fs';
import { formatRelease, parseRelease, type Release } from '../src/releaseNotesFormat';

const src = readFileSync(new URL('../src/releaseNotes.ts', import.meta.url), 'utf8');
const start = src.indexOf('export const RELEASES: Release[] = ');
const end = src.indexOf('\n];', start);
const releases = new Function(`return ${src.slice(src.indexOf('[', start), end + 3)}`)() as Release[];
for (const r of releases) {
  const text = formatRelease(r);
  const back = parseRelease(r.id, text);
  if (JSON.stringify(back) !== JSON.stringify(r)) throw new Error(`${r.id} doesn't read back the same`);
  writeFileSync(new URL(`../release-notes/${r.id}.md`, import.meta.url), text);
}
console.log(`${releases.length} releases moved`);
