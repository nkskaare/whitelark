// The stations' day files: a day only partly there is fetched whole, once; a failing network doesn't hold up the rest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Station, StationHours, StationSource } from '@whitelark/core';
import { StationStore, fillOneDay } from '../src/products/stations';
import { FsStore, getJsonObject, putJsonObject } from '../src/shared/store';

const HOUR = 3600e3;
const now = Date.parse('2026-12-17T12:00:00Z');
const station = (id: string) => ({ id }) as Station;
const hoursOf = (ids: string[], from: Date, to: Date): StationHours => {
  const out: StationHours = {};
  for (const id of ids)
    for (let t = from.getTime(); t <= to.getTime(); t += HOUR)
      (out[id] ??= []).push({ time: new Date(t).toISOString(), values: { temperature: 1 } });
  return out;
};
async function withStore(run: (dir: string, store: FsStore) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), 'stations-'));
  try {
    await run(dir, new FsStore(dir));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('a partly filled day is fetched whole, then left alone; a failing network waits', () =>
  withStore(async (_dir, store) => {
    const st = new StationStore(store);
    // Yesterday from 11:00 only, as after a start at 11:00 today.
    await st.saveDay({
      day: '2026-12-16',
      updatedAt: '',
      hours: hoursOf(['SN1'], new Date('2026-12-16T11:00:00Z'), new Date('2026-12-16T23:00:00Z')),
    });
    const asked: string[] = [];
    const frost: StationSource = {
      id: 'frost',
      stations: async () => [],
      hours: async (ids, from, to) => {
        asked.push(`frost ${from.toISOString().slice(0, 10)}`);
        return hoursOf(ids, from, to);
      },
    };
    const nve: StationSource = {
      id: 'nve',
      stations: async () => [],
      hours: async (_ids, from) => {
        asked.push(`nve ${from.toISOString().slice(0, 10)}`);
        throw new Error('down');
      },
    };
    const round = (t = now) => fillOneDay(st, [frost, nve], [station('SN1'), station('NVE:1')], 3, t);
    assert.equal(await round(), 24);
    const f = await st.day('2026-12-16');
    assert.equal(f!.hours.SN1.length, 24);
    assert.deepEqual(f!.whole, ['frost']);
    await round(); // the day before, not yesterday again
    await round(); // nothing left to ask for now
    assert.deepEqual(asked, ['frost 2026-12-16', 'nve 2026-12-16', 'frost 2026-12-15', 'nve 2026-12-15']);
    await round(now + 7 * HOUR); // the failed network again, alone
    assert.deepEqual(asked.slice(4), ['nve 2026-12-16']);
  }));

test('JSON in the store reads back packed or plain', () =>
  withStore(async (dir, store) => {
    await putJsonObject(store, 'a.json', { x: 'å' }, 'no-cache', true);
    await putJsonObject(store, 'b.json', { x: 'å' });
    assert.equal((await readFile(join(dir, 'a.json')))[0], 0x1f);
    assert.deepEqual(await getJsonObject(store, 'a.json'), { x: 'å' });
    assert.deepEqual(await getJsonObject(store, 'b.json'), { x: 'å' });
  }));
