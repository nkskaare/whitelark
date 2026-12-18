// Weather stations: the builder fetches the latest hourly values from Frost every 20 minutes and keeps them as one
// file per day (all stations, gzipped JSON); the station list once a day. The API serves the list, the latest values,
// all stations at one hour (the map at the slider's time) and one station's series (the station card).
//
//   stations/list.json            { builtAt, stations }
//   stations/day/<YYYY-MM-DD>.json { day, updatedAt, hours: StationHours }   (UTC days)
import { asBuffer, compression } from '../shared/compression';
import {
  STATION_ELEMENTS, latestValues, mergeStations, unpack,
  type BBox, type Station, type StationHours, type StationSeries, type StationSource, type StationValues,
} from '@whitelark/core';
import { config } from '../shared/config';
import { getJsonObject, putJsonObject, type ObjectStore } from '../shared/store';

export const STATION_LIST = 'stations/list.json';
const DAYS = 'stations/day/';
const dayFile = (day: string) => `${DAYS}${day}.json`;
const HOUR = 3600e3, DAY = 24 * HOUR;
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);

export type StationList = { builtAt: string; networks?: string[]; stations: Station[] };
/** `whole`: the networks asked for the whole day after it ended. Without it, a file may hold only some of the hours. */
type DayFile = { day: string; updatedAt: string; hours: StationHours; whole?: string[] };

export class StationStore {
  /** Day files read lately: past days never change, today's is read again after a minute. */
  private days = new Map<string, { at: number; file: DayFile | undefined }>();
  private list?: { at: number; list: StationList | undefined };
  constructor(private store: ObjectStore) {}

  async stations(): Promise<StationList | undefined> {
    if (!this.list || Date.now() - this.list.at > 10 * 60e3) this.list = { at: Date.now(), list: await getJsonObject<StationList>(this.store, STATION_LIST) };
    return this.list.list;
  }

  async day(day: string): Promise<DayFile | undefined> {
    const c = this.days.get(day), today = day >= dayOf(Date.now() - HOUR);
    if (c && (!today || Date.now() - c.at < 60e3)) return c.file;
    const b = await this.store.get(dayFile(day));
    const file = b ? (JSON.parse(new TextDecoder().decode(await unpack(compression, b))) as DayFile) : undefined;
    this.days.set(day, { at: Date.now(), file });
    if (this.days.size > 40) this.days.delete(this.days.keys().next().value!);
    return file;
  }

  async saveDay(f: DayFile) {
    await this.store.put(dayFile(f.day), asBuffer(await compression.compress(new TextEncoder().encode(JSON.stringify(f)))), { contentType: 'application/json', encoding: compression.encoding, cacheControl: 'no-cache' });
    this.days.set(f.day, { at: Date.now(), file: f });
  }

  /** All hours from `from` to `to` (ms), of all stations, from the day files. */
  async hours(from: number, to: number): Promise<StationHours> {
    const out: StationHours = {};
    for (let d = Date.parse(dayOf(from)); d <= to; d += DAY) {
      const f = await this.day(dayOf(d));
      for (const [id, hs] of Object.entries(f?.hours ?? {})) {
        const keep = hs.filter((h) => { const t = Date.parse(h.time); return t >= from && t <= to; });
        if (keep.length) (out[id] ??= []).push(...keep);
      }
    }
    return out;
  }

  /** The latest value per station and element, at most 6 hours old. */
  async latest(now = Date.now()) {
    return latestValues(await this.hours(now - 6 * HOUR, now + HOUR), now);
  }

  /** Every station's values in the hour ending at `t`. */
  async at(t: number): Promise<Record<string, StationValues>> {
    const out: Record<string, StationValues> = {};
    for (const [id, hs] of Object.entries(await this.hours(t, t))) out[id] = hs[0].values;
    return out;
  }

  /** One station, hour by hour, over the `hours` ending at `end`. */
  async series(station: Station, end: number, hours: number): Promise<StationSeries> {
    const from = end - (hours - 1) * HOUR;
    const hs = (await this.hours(from, end))[station.id] ?? [];
    const values: StationSeries['values'] = {};
    for (const el of station.elements) values[el] = new Array(hours).fill(null);
    for (const h of hs) {
      const i = Math.round((Date.parse(h.time) - from) / HOUR);
      for (const el of STATION_ELEMENTS) if (h.values[el] !== undefined && values[el]) values[el]![i] = h.values[el]!;
    }
    return { station, from: new Date(from).toISOString(), hours, values };
  }
}

/** Merge new hours into the day files they belong to. */
async function merge(st: StationStore, hours: StationHours) {
  const byDay = new Map<string, StationHours>();
  for (const [id, hs] of Object.entries(hours)) {
    for (const h of hs) {
      const day = dayOf(Date.parse(h.time));
      if (!byDay.has(day)) byDay.set(day, {});
      (byDay.get(day)![id] ??= []).push(h);
    }
  }
  for (const [day, add] of byDay) {
    const f: DayFile = (await st.day(day)) ?? { day, updatedAt: '', hours: {} };
    const hoursOut: StationHours = { ...f.hours };
    for (const [id, hs] of Object.entries(add)) {
      const m = new Map((hoursOut[id] ?? []).map((h) => [h.time, h]));
      for (const h of hs) m.set(h.time, { time: h.time, values: { ...m.get(h.time)?.values, ...h.values } });
      hoursOut[id] = [...m.values()].sort((a, b) => a.time.localeCompare(b.time));
    }
    await st.saveDay({ ...f, updatedAt: new Date().toISOString(), hours: hoursOut });
  }
}

let busy = false, lastRound = 0;
/** Up to when values were fetched in this process: at start the last 24 hours are fetched, then the last 3 each round. */
let fetchedTo = 0;

/** The network of a station id, by its prefix (Frost's have none). */
// Each network's ids start with its prefix; Frost's (SN…) have none. A new network needs its prefix here, or its
// stations are asked of Frost.
const PREFIX: Record<string, string> = { 'NVE:': 'nve', 'SVV:': 'vegvesen', 'SMHI:': 'smhi', 'MCH:': 'meteoswiss', 'IMIS:': 'imis', 'TAWES:': 'tawes', 'LWDT:': 'lwd-tirol' };
const networkOf = (id: string) => Object.entries(PREFIX).find(([p]) => id.startsWith(p))?.[1] ?? 'frost';

/** Fetch one network's values into the day files: how many station-hours, or undefined when it failed. */
async function fetchNetwork(st: StationStore, s: StationSource, stations: Station[], from: number, to: number): Promise<number | undefined> {
  const mine = stations.filter((x) => networkOf(x.id) === s.id).map((x) => x.id);
  if (!mine.length) return 0;
  try {
    const h = await s.hours(mine, new Date(from), new Date(to));
    await merge(st, h);
    return Object.values(h).reduce((a, x) => a + x.length, 0);
  } catch (e) {
    console.warn(`  ✗ values from ${s.id}: ${(e as Error).message}`);
    return undefined;
  }
}

/** Days a network failed for lately: left alone a while, so one that keeps failing doesn't hold up the older days. */
const failedAt = new Map<string, number>();
const RETRY_MS = 6 * HOUR;

/**
 * Fetch the newest past day that some network was never asked for whole: one not there at all, or only partly (the
 * builder started, or woke, in the middle of it). One day a round. How many station-hours came.
 */
export async function fillOneDay(st: StationStore, sources: StationSource[], stations: Station[], keepDays: number, now = Date.now()): Promise<number> {
  for (let d = 1; d < keepDays; d++) {
    const day = dayOf(now - d * DAY), from = Date.parse(day);
    const whole = (await st.day(day))?.whole ?? [];
    const missing = sources.filter((s) => !whole.includes(s.id) && now - (failedAt.get(`${day} ${s.id}`) ?? -Infinity) > RETRY_MS);
    if (!missing.length) continue;
    let n = 0;
    const done: string[] = [];
    for (const s of missing) {
      const got = await fetchNetwork(st, s, stations, from, from + DAY - 1);
      if (got === undefined) failedAt.set(`${day} ${s.id}`, now);
      else { n += got; done.push(s.id); failedAt.delete(`${day} ${s.id}`); }
    }
    if (done.length) {
      const f = (await st.day(day)) ?? { day, updatedAt: new Date(now).toISOString(), hours: {} };
      await st.saveDay({ ...f, whole: [...whole, ...done] });
    }
    return n;
  }
  return 0;
}

/**
 * One round, when due: the station list once a day (all networks, merged), the last 3 hours of values (late values and
 * corrections come in), and one past day not fetched whole yet (so the 14 days fill up over a few hours without a burst of
 * requests). A network that fails is skipped for the round; the others go on.
 */
export async function stationsRound(store: ObjectStore, st: StationStore, sources: StationSource[], boxOf: (id: string) => BBox | undefined) {
  if (busy || Date.now() - lastRound < config.stations.everyMin * 60e3 - 30e3) return;
  busy = true;
  lastRound = Date.now();
  const t0 = Date.now();
  try {
    let list = await getJsonObject<StationList>(store, STATION_LIST);
    const ids = new Set(sources.map((s) => s.id));
    if (!list || Date.now() - Date.parse(list.builtAt) > DAY || !sameNetworks(list, ids)) {
      const lists = await Promise.all(sources.map((s) => (boxOf(s.id) ? s.stations(boxOf(s.id)!) : Promise.resolve([])).catch((e) => {
        console.warn(`  ✗ stations from ${s.id}: ${(e as Error).message}`);
        return list?.stations.filter((x) => networkOf(x.id) === s.id) ?? []; // keep yesterday's
      })));
      list = { builtAt: new Date().toISOString(), networks: [...ids], stations: mergeStations(lists) };
      await putJsonObject(store, STATION_LIST, list, 'public, max-age=3600', true);
      console.log(`  ✓ stations: ${list.stations.length} in the list (${sources.map((s, i) => `${s.id} ${lists[i].length}`).join(', ')}; same place in two networks counted once)`);
    }
    const now = Date.now(), hourNow = Math.floor(now / HOUR) * HOUR;
    let n = 0;
    const from = Math.max(hourNow - DAY, Math.min(fetchedTo, hourNow) - 3 * HOUR);
    for (const x of sources) n += (await fetchNetwork(st, x, list.stations, from, now)) ?? 0;
    fetchedTo = now;
    n += await fillOneDay(st, sources, list.stations, config.stations.keepDays, now);
    // Days past the ones kept go.
    const oldest = dayOf(hourNow - config.stations.keepDays * DAY);
    for (const k of await listDays(store)) if (k < oldest) await store.deletePrefix(dayFile(k));
    console.log(`  ✓ stations: ${n} station-hours, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  } catch (e) {
    console.warn(`  ✗ stations: ${(e as Error).message}`);
  } finally {
    busy = false;
  }
}

/** The list was made from the networks set now (a key added or removed: make it again). */
const sameNetworks = (l: StationList, ids: Set<string>) => (l.networks ?? ['frost']).length === ids.size && (l.networks ?? ['frost']).every((x) => ids.has(x));

/** The days kept, from a store that only lists "folders": day files are listed by trying the kept span. */
async function listDays(store: ObjectStore) {
  const out: string[] = [];
  const now = Date.now();
  for (let d = config.stations.keepDays; d < config.stations.keepDays + 7; d++) {
    const day = dayOf(now - d * DAY);
    if (await store.get(dayFile(day))) out.push(day);
  }
  return out;
}
