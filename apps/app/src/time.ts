// The time on the slider, kept outside React (docs/PLAN-performance.md, step 2). The map and the time track follow it
// at once (useTime); the rest of the app follows at most about 10 times a second while it moves, and exactly once it
// stops (useTimeLagged), so a step on the track costs the map's work, not a render of the whole app.
import { startTransition, useEffect, useRef, useState, useSyncExternalStore } from 'react';

const HOUR = 3600e3;
let now = Math.round(Date.now() / HOUR) * HOUR;
const subs = new Set<() => void>();

export const getTime = () => now;
export const setTime = (t: number) => {
  if (t === now || !Number.isFinite(t)) return;
  now = t;
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => (
  subs.add(f),
  () => {
    subs.delete(f);
  }
);

/** The time, exactly: for the map and the time track. */
export const useTime = () => useSyncExternalStore(subscribe, getTime);

/**
 * The time for everything else: the first change after a quiet spell at once, then at most one every `ms` while it
 * keeps changing, and always the last one. Rendered as a transition, so the map's own update goes first.
 */
export function useTimeLagged(ms = 100) {
  const [t, setT] = useState(now);
  useEffect(() => {
    let last = 0,
      timer: number | undefined;
    const flush = () => {
      timer = undefined;
      last = performance.now();
      startTransition(() => setT(now));
    };
    const on = () => {
      if (timer !== undefined) return;
      const wait = last + ms - performance.now();
      if (wait <= 0) flush();
      else timer = window.setTimeout(flush, wait);
    };
    if (now !== t) on();
    const off = subscribe(on);
    return () => {
      off();
      clearTimeout(timer);
    };
  }, [ms]);
  return t;
}

/**
 * The time for the map: the latest one, but never faster than the map can draw. After each change has been drawn
 * (the effects below run after the map's own), the next waits as long as that one took, so the map keeps at most
 * half of the main thread and the time track stays smooth. With a cheap map (GPU drawing) this is every frame.
 */
export function useTimePaced() {
  const [t, setT] = useState(now);
  const s = useRef({ started: 0, until: 0, timer: undefined as number | undefined, busy: false, dirty: false });
  const go = () => {
    const r = s.current;
    r.timer = undefined;
    if (r.busy) return void (r.dirty = true);
    r.busy = true;
    r.started = performance.now();
    setT((old) => {
      if (old === now) r.busy = false; // nothing to draw
      return now;
    });
  };
  const on = () => {
    const r = s.current;
    if (r.busy) return void (r.dirty = true);
    if (r.timer !== undefined) return;
    r.timer = window.setTimeout(() => requestAnimationFrame(go), Math.max(0, r.until - performance.now()));
  };
  // After the map has drawn this time: note what it cost, and take up a change that came meanwhile.
  useEffect(() => {
    const r = s.current;
    if (!r.busy) return;
    const done = performance.now();
    r.until = done + (done - r.started);
    r.busy = false;
    if (r.dirty || now !== t) {
      r.dirty = false;
      on();
    }
  }, [t]);
  useEffect(() => {
    const off = subscribe(on);
    if (now !== t) on();
    return () => {
      off();
      clearTimeout(s.current.timer);
    };
  }, []);
  return t;
}

/** `f` with its last few results kept by time: the map (exact time) and the app (lagged) ask for the same hours. */
export function byTime<T>(f: (t: number) => T, keep = 4): (t: number) => T {
  const cache = new Map<number, T>();
  return (t) => {
    if (cache.has(t)) return cache.get(t)!;
    const v = f(t);
    cache.set(t, v);
    if (cache.size > keep) cache.delete(cache.keys().next().value!);
    return v;
  };
}
