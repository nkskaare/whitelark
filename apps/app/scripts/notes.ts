// Reads the release notes from disk, for the release scripts and the release workflow. Run from anywhere:
//
//   tsx scripts/notes.ts newest            the newest release's id (0.64)
//   tsx scripts/notes.ts check-tag v0.64   fails unless the tag is v<newest id>
//   tsx scripts/notes.ts json 0.64         that release as JSON, infra marks included (the GitHub release's release.json)
//   tsx scripts/notes.ts body 0.64         its text for the GitHub release
//   tsx scripts/notes.ts title 0.64        its title
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  compareIds,
  ID,
  parseFragment,
  parseRelease,
  releaseBody,
  type Fragment,
  type Release,
} from '../src/releaseNotesFormat';

export const NOTES_DIR = fileURLToPath(new URL('../release-notes/', import.meta.url));
export const NEXT_DIR = `${NOTES_DIR}next/`;

export function readReleases(): Release[] {
  return readdirSync(NOTES_DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => parseRelease(f.slice(0, -3), readFileSync(NOTES_DIR + f, 'utf8')))
    .sort((a, b) => compareIds(b.id, a.id));
}

/** The notes waiting in next/ (README.md is the folder's explanation, not a note). */
export function readFragments(): { file: string; fragment: Fragment }[] {
  return readdirSync(NEXT_DIR)
    .filter((f) => f.endsWith('.md') && f !== 'README.md')
    .map((file) => ({ file, fragment: parseFragment(readFileSync(NEXT_DIR + file, 'utf8')) }));
}

function release(id: string | undefined): Release {
  if (!id || !ID.test(id)) throw new Error(`a release id, like 0.64: ${id}`);
  const r = readReleases().find((x) => x.id === id);
  if (!r) throw new Error(`no release ${id} in ${NOTES_DIR}`);
  return r;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [cmd, arg] = process.argv.slice(2);
  try {
    if (cmd === 'newest') console.log(readReleases()[0].id);
    else if (cmd === 'check-tag') {
      const newest = readReleases()[0].id;
      if (arg !== `v${newest}`)
        throw new Error(`the tag ${arg} is not v${newest}, the newest release in release-notes/`);
      console.log(`${arg} is the newest release`);
    } else if (cmd === 'json') console.log(JSON.stringify(release(arg), null, 2));
    else if (cmd === 'body') process.stdout.write(releaseBody(release(arg)));
    else if (cmd === 'title') console.log(release(arg).title);
    else throw new Error('usage: notes.ts newest | check-tag <tag> | json <id> | body <id> | title <id>');
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
