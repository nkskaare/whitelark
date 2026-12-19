// `pnpm release [id]`: makes the next release from the notes in release-notes/next/. On an up-to-date main with no
// changes, it takes the next id (or the one given) and today's date, asks for a title, joins the notes into
// release-notes/<id>.md, deletes them, commits, tags v<id>, and pushes main and the tag together. The tag starts
// .github/workflows/release.yml. Deploying is a step of its own.
import { execFileSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { compareIds, formatRelease, ID, joinFragments, nextId, releaseBody } from '../src/releaseNotesFormat';
import { NEXT_DIR, NOTES_DIR, readFragments, readReleases } from './notes';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'main') fail('Release from main: switch to it first.');
if (git('status', '--porcelain')) fail('There are changes in the checkout: commit or put them aside first.');
git('fetch', '--quiet', '--tags', 'origin', 'main');
if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main'))
  fail('main is not the same as origin/main: pull (or push) first.');

const fragments = readFragments();
if (!fragments.length) fail(`Nothing to release: no notes in ${NEXT_DIR}.`);

const newest = readReleases()[0].id;
const id = process.argv[2] ?? nextId(newest);
if (!ID.test(id)) fail(`A release id is two numbers, like 0.65: ${id}`);
if (compareIds(id, newest) <= 0) fail(`${id} is not after the newest release, ${newest}.`);
if (existsSync(`${NOTES_DIR}${id}.md`) || git('tag', '--list', `v${id}`)) fail(`v${id} exists already.`);

// Oldest note first: by the commit that added it.
const added = (file: string) =>
  Number(git('log', '--diff-filter=A', '--format=%ct', '-1', '--', `${NEXT_DIR}${file}`)) || 0;
fragments.sort((a, b) => added(a.file) - added(b.file) || a.file.localeCompare(b.file));

const now = new Date();
const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const preview = joinFragments(
  fragments.map((f) => f.fragment),
  id,
  date,
  '',
);
console.log(`Release ${id}, ${date}, from ${fragments.length} note(s):\n\n${releaseBody(preview)}`);

const rl = createInterface({ input: process.stdin, output: process.stdout });
const title = (await rl.question('Title (a few words, for users): ')).trim();
rl.close();
if (!title) fail('No title: nothing done.');

const r = joinFragments(
  fragments.map((f) => f.fragment),
  id,
  date,
  title,
);
writeFileSync(`${NOTES_DIR}${id}.md`, formatRelease(r));
for (const f of fragments) rmSync(NEXT_DIR + f.file);
git('add', '--all', '--', NOTES_DIR);
git('commit', '--quiet', '-m', `Release ${id}: ${title}`);
git('tag', '-a', `v${id}`, '-m', `Whitelark ${id}: ${title}`);
execFileSync('git', ['push', '--atomic', 'origin', 'main', `v${id}`], { stdio: 'inherit' });
console.log(`\nv${id} pushed. The release workflow builds the image and the GitHub release; deploy when it is done.`);
