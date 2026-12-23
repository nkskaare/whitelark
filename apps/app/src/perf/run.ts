// The performance check (docs/PLAN-performance.md, step 1): fixed actions on the live app, and how much each one
// blocks the main thread and drops frames. The same runs before and after each step of the plan, on the computer, in
// the iOS simulator and on a phone, so the numbers compare.
//
// Three measures, because browsers differ:
// - stalls: a timer every 10 ms notes how late it fires; lateness over 50 ms counts as the main thread blocked
//   (works everywhere, Safari too);
// - frames: the gaps between animation frames; over 34 ms is a dropped frame (only valid while the page is visible);
// - long tasks: the browser's own list, where it has one (Chrome; not Safari).
import { mapHandle } from '../map/handle';

export type ActionId = 'steps' | 'drag' | 'layer' | 'pan' | 'zoom' | 'tap';
export const ACTIONS: { id: ActionId; label: string; what: string }[] = [
  { id: 'steps', label: 'Hour steps', what: '10 steps forward on the time track, 150 ms apart, then back' },
  { id: 'drag', label: 'Time drag', what: 'Drag along the time track for 1 s, then back' },
  { id: 'layer', label: 'Layer switch', what: 'Temperature, then back to wind' },
  { id: 'pan', label: 'Pan', what: '30 frames of panning, then back' },
  { id: 'zoom', label: 'Zoom', what: 'Zoom in 1.5 levels and wait for the tiles, then back' },
  { id: 'tap', label: 'Tap to card', what: 'Tap the map centre; time until the card shows its values' },
];

export type Result = {
  id: ActionId;
  ms: number;
  /** Main thread blocked: total and worst, in ms (timer lateness over 50 ms). */
  blockedMs: number;
  worstBlockMs: number;
  /** Frames over 34 ms, the 95th percentile and the worst gap (ms). */
  dropped: number;
  frames: number;
  p95FrameMs: number;
  worstFrameMs: number;
  /** Chrome only. */
  longTasks?: number;
  /** Tap only: from the tap to the card's values on screen. */
  cardMs?: number;
};
export type Run = { at: string; device: string; visible: boolean; results: Result[] };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// A frame, or 100 ms where frames don't come (a hidden page): the run finishes either way, marked not visible.
const frame = () =>
  new Promise<number>((r) => {
    const id = setTimeout(() => {
      cancelAnimationFrame(f);
      r(performance.now());
    }, 100);
    const f = requestAnimationFrame((t) => {
      clearTimeout(id);
      r(t);
    });
  });
const key = (k: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));

async function measure(id: ActionId, action: () => Promise<Partial<Result> | void>, settle = 800): Promise<Result> {
  // Stalls
  let blocked = 0,
    worstBlock = 0,
    last = performance.now(),
    on = true;
  const beat = () => {
    if (!on) return;
    const now = performance.now(),
      late = now - last - 10;
    if (late > 50) {
      blocked += late;
      worstBlock = Math.max(worstBlock, late);
    }
    last = now;
    setTimeout(beat, 10);
  };
  setTimeout(beat, 10);
  // Frames
  const gaps: number[] = [];
  let prev = performance.now();
  const tick = (t: number) => {
    gaps.push(t - prev);
    prev = t;
    if (on) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // Long tasks
  let longTasks: number | undefined;
  let po: PerformanceObserver | undefined;
  if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
    longTasks = 0;
    po = new PerformanceObserver((l) => {
      longTasks! += l.getEntries().length;
    });
    po.observe({ type: 'longtask' });
  }
  const t0 = performance.now();
  const extra = (await action()) ?? {};
  const ms = performance.now() - t0;
  await sleep(settle);
  on = false;
  po?.disconnect();
  gaps.sort((a, b) => a - b);
  return {
    id,
    ms: Math.round(ms),
    blockedMs: Math.round(blocked),
    worstBlockMs: Math.round(worstBlock),
    dropped: gaps.filter((g) => g > 34).length,
    frames: gaps.length,
    p95FrameMs: Math.round(gaps[Math.floor(gaps.length * 0.95)] ?? 0),
    worstFrameMs: Math.round(gaps[gaps.length - 1] ?? 0),
    longTasks,
    ...extra,
  };
}

const RUNS: Record<ActionId, () => Promise<Partial<Result> | void>> = {
  steps: async () => {
    for (let i = 0; i < 10; i++) {
      key('ArrowRight');
      await sleep(150);
    }
    // Back, a frame apart: each step reads the time the last one set.
    for (let i = 0; i < 10; i++) {
      key('ArrowLeft');
      await frame();
      await frame();
    }
  },
  drag: async () => {
    const track = document.querySelector<HTMLElement>('.timebar .track'); // the time track, not the side panel's totals strip
    if (!track) return;
    const r = track.getBoundingClientRect(),
      y = r.top + r.height / 2;
    const thumb = track.querySelector<HTMLElement>('.thumb')?.getBoundingClientRect();
    const x0 = thumb ? thumb.left + thumb.width / 2 : r.left + r.width / 2;
    const x1 = Math.min(r.right - 4, x0 + r.width * 0.25);
    const ev = (type: string, x: number) =>
      track.dispatchEvent(
        new PointerEvent(type, { clientX: x, clientY: y, pointerId: 99, bubbles: true, isPrimary: true }),
      );
    ev('pointerdown', x0);
    for (let i = 1; i <= 60; i++) {
      ev('pointermove', x0 + ((x1 - x0) * i) / 60);
      await frame();
    }
    for (let i = 59; i >= 0; i--) {
      ev('pointermove', x0 + ((x1 - x0) * i) / 60);
      await frame();
    }
    ev('pointerup', x0);
  },
  layer: async () => {
    key('2');
    await sleep(1500);
    key('1');
  },
  pan: async () => {
    const m = mapHandle();
    if (!m) return;
    for (let i = 0; i < 30; i++) {
      m.panBy([30, 0], { animate: false });
      await frame();
    }
    for (let i = 0; i < 30; i++) {
      m.panBy([-30, 0], { animate: false });
      await frame();
    }
  },
  zoom: async () => {
    const m = mapHandle();
    if (!m) return;
    const z = m.getZoom();
    const idle = () => new Promise<void>((r) => m.once('idle', () => r()));
    m.zoomTo(z + 1.5, { duration: 600 });
    await idle();
    m.zoomTo(z, { duration: 0 });
    await idle();
  },
  tap: async () => {
    const m = mapHandle();
    if (!m) return;
    document.querySelector<HTMLButtonElement>('.card header button[title^="Close"]')?.click();
    key('Escape');
    await sleep(300);
    const c = m.getCenter(),
      t0 = performance.now();
    m.fire('click', { lngLat: c, point: m.project(c), originalEvent: {} });
    // The card counts as shown when its values have numbers in them, on screen (the next frame after).
    while (performance.now() - t0 < 5000) {
      const v = document.querySelector('.card .val b');
      if (v && /\d/.test(v.textContent ?? '')) break;
      await frame();
    }
    await frame();
    return { cardMs: Math.round(performance.now() - t0) };
  },
};

export async function runAll(only?: ActionId[], onStep?: (id: ActionId) => void): Promise<Run> {
  const results: Result[] = [];
  for (const a of ACTIONS) {
    if (only && !only.includes(a.id)) continue;
    onStep?.(a.id);
    results.push(await measure(a.id, RUNS[a.id], a.id === 'zoom' ? 400 : 800));
  }
  return {
    at: new Date().toISOString(),
    device: `${navigator.userAgent.match(/iPhone|iPad|Android|Macintosh|Windows|Linux/)?.[0] ?? 'device'} · ${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`,
    visible: document.visibilityState === 'visible',
    results,
  };
}

const BASE = 'whitelark.perf.baseline';
export const saveBaseline = (r: Run) => localStorage.setItem(BASE, JSON.stringify(r));
export const loadBaseline = (): Run | undefined => {
  try {
    return JSON.parse(localStorage.getItem(BASE) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
};
