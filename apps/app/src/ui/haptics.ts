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
