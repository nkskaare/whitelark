// Where in our code an error in the built app happened: `pnpm --filter @whitelark/app where '<stack>'`, with one line
// of a stack or a whole one (also from stdin). The built app's stacks name its joined files (index-BUePHtaZ.js:1:234567);
// this builds the same version again with source maps, in a temporary folder, and prints the file and line.
// First check out the commit the diagnostics name: another commit gives other files.
// `--native`: the iOS app's build.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { build } from 'vite';

const args = process.argv.slice(2),
  native = args.includes('--native');
const stack = args.filter((a) => a !== '--native' && a !== '--').join('\n') || readFileSync(0, 'utf8');
const root = resolve(import.meta.dirname, '..');
const out = mkdtempSync(join(tmpdir(), 'whitelark-where-'));
try {
  await build({
    root,
    mode: native ? 'native' : 'production',
    logLevel: 'error',
    build: { outDir: out, emptyOutDir: true, sourcemap: 'hidden', copyPublicDir: false, reportCompressedSize: false },
  });
  const built = readdirSync(join(out, 'assets')),
    maps = new Map<string, SourceMap>();
  for (const line of stack.split('\n').filter((l) => l.trim())) {
    const m = /([\w-]+\.js):(\d+):(\d+)/.exec(line);
    if (!m) {
      console.log(line);
      continue;
    }
    const [, file, l, c] = m;
    if (!built.includes(`${file}.map`)) {
      console.log(`${line.trim()}\n    not in this build: check out the commit the diagnostics name`);
      continue;
    }
    let map = maps.get(file);
    if (!map)
      maps.set(file, (map = new SourceMap(JSON.parse(readFileSync(join(out, 'assets', `${file}.map`), 'utf8')))));
    const at = map.findEntry(Number(l) - 1, Number(c) - 1);
    const source = 'originalSource' in at && relative(root, resolve(out, 'assets', at.originalSource));
    console.log(source ? `${source}:${at.originalLine + 1}:${at.originalColumn + 1}` : `${line.trim()}  (not known)`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
