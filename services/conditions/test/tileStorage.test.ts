// The tile storage interface, the same checks for both kinds: PMTiles archives and one file per tile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tilesFor, type TileId } from '@whitelark/core';
import { FsStore } from '../src/shared/store';
import { createTileStorage, type TileSet } from '../src/shared/tileStorage';

const run = '2026-12-14T06:00:00.000Z';
const set: TileSet = { kind: 'tiles', model: 'met-nordic', run, group: 'wind' };
const bytes = (id: TileId) => Buffer.from(JSON.stringify(id));
const JOTUNHEIMEN = { south: 61.2, west: 7.8, north: 61.8, east: 9.0 };

for (const kind of ['pmtiles', 'files'] as const) {
  test(`${kind}: a built set reads back; tiles made on request too; old runs pruned`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'tiles-'));
    try {
      const storage = createTileStorage(kind, new FsStore(join(dir, 'store')), join(dir, 'cache'));
      const ids = [0, 1, 2].flatMap((level) => tilesFor(JOTUNHEIMEN, level));
      const w = storage.begin(set);
      for (const id of ids) await w.put(id, bytes(id));
      // The builder reads its own tiles back while it fits the coarser levels.
      assert.deepEqual(await w.get(ids[3]), bytes(ids[3]));
      // Others see an archive only once it's whole; single files show at once.
      if (kind === 'pmtiles') assert.equal(await storage.get(set, ids[3]), undefined);
      const r = await w.commit();
      assert.equal(r.tiles, ids.length);
      for (const id of ids) assert.deepEqual(await storage.get(set, id), bytes(id), JSON.stringify(id));

      // A tile the builder didn't make, made on request: found next to the set.
      const extra = { level: 0, x: ids[0].x + 40, y: ids[0].y };
      assert.equal(await storage.get(set, extra), undefined);
      await storage.put(set, extra, bytes(extra));
      assert.deepEqual(await storage.get(set, extra), bytes(extra));

      // A failed build: no archive (single files stay, and a new try of the same run uses them).
      const other: TileSet = { ...set, run: '2026-12-14T07:00:00.000Z' };
      const failed = storage.begin(other);
      await failed.put(ids[0], bytes(ids[0]));
      await failed.abort();
      assert.deepEqual(await storage.get(other, ids[0]), kind === 'pmtiles' ? undefined : bytes(ids[0]));

      // Pruning keeps the runs named, every format of the others goes.
      const newer: TileSet = { ...set, run: '2026-12-14T09:00:00.000Z' };
      await storage.put(newer, ids[0], bytes(ids[0]));
      await storage.prune('tiles', 'met-nordic', [newer.kind === 'tiles' ? newer.run : '']);
      assert.deepEqual(await readdir(join(dir, 'store/tiles/met-nordic')), ['20261214T09Z']);
      assert.equal(await storage.get(set, ids[0]), undefined);
      // Daily sets the same way.
      const day: TileSet = { kind: 'daily', product: 'senorge', day: '2026-12-14' };
      const d = storage.begin(day);
      await d.put(ids[0], bytes(ids[0]));
      await d.commit();
      assert.deepEqual(await storage.get(day, ids[0]), bytes(ids[0]));
      // No scratch files left behind.
      if (kind === 'pmtiles') assert.deepEqual(await readdir(join(dir, 'cache/pmtiles')), []);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
}
