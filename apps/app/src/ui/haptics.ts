// Tactility on a phone (docs/PLAN-phone-sheet.md, D): in the iOS app a light haptic tick when a press changes
// something: a button, a checkbox or a radio. The browser has no vibration on iOS; there the pressed state in
// styles.css carries the feedback. One listener for the whole page, so every button gets it, new ones included.
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

const PRESSABLE = 'button:not(:disabled), [role="button"], [role="radio"], input[type="checkbox"], input[type="radio"]';

export function installHaptics() {
  if (!Capacitor.isNativePlatform()) return;
  document.addEventListener(
    'click',
    (e) => {
      if ((e.target as Element | null)?.closest?.(PRESSABLE))
        void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    },
    { capture: true, passive: true },
  );
}

/** A light tick from code, for a change no press made (a page swiped into view). Nothing outside the iOS app. */
export function tick() {
  if (Capacitor.isNativePlatform()) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
}

/** A firmer one: a button held down long enough. Nothing outside the iOS app. */
export function thump() {
  if (Capacitor.isNativePlatform()) void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
}

const HOUR = 3600e3;
/** Least time between ticks while dragging (ms): a quick swipe over many hours stays a row of ticks, not a buzz. */
const STOP_GAP = 50,
  DAY_GAP = 25;

/**
 * Ticks while the time track is dragged, as in iOS's own time pickers: a soft one for each new stop, a firmer one
 * when the day changes (local midnight). Nothing outside the iOS app.
 */
export const dragTicks = {
  time: 0,
  at: -Infinity,
  start(t: number) {
    if (!Capacitor.isNativePlatform()) return;
    dragTicks.time = t;
    dragTicks.at = -Infinity;
    void Haptics.selectionStart().catch(() => {});
  },
  move(t: number) {
    if (!Capacitor.isNativePlatform()) return;
    const was = dragTicks.time;
    // The sun animation's track moves in minutes: a tick an hour there too.
    if (Math.floor(t / HOUR) === Math.floor(was / HOUR)) return;
    dragTicks.time = t;
    const day = new Date(t).toDateString() !== new Date(was).toDateString();
    const now = performance.now();
    if (now - dragTicks.at < (day ? DAY_GAP : STOP_GAP)) return;
    dragTicks.at = now;
    void (day ? Haptics.impact({ style: ImpactStyle.Light }) : Haptics.selectionChanged()).catch(() => {});
  },
  end() {
    if (Capacitor.isNativePlatform()) void Haptics.selectionEnd().catch(() => {});
  },
};
