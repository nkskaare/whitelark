// Device preferences: how this device should work, not how a view looks (so not saved with views).
// Stored in localStorage (snowy.prefs); components subscribe with usePrefs.
import { useSyncExternalStore } from 'react';

/**
 * Sun exposure:
 * - shadows: cast shadows from the terrain, ray-marched towards the sun per pixel (heavy).
 * - light: no ray march; slope facing the sun, sun above the horizon (sunrise to sunset), cloud cover.
 * - auto: light on touch-first devices with few cores, shadows elsewhere.
 */
export type SunModelPref = 'auto' | 'shadows' | 'light';
export type SunModel = Exclude<SunModelPref, 'auto'>;

/** sunGpu: work cast shadows out on the GPU (WebGPU) where the browser has it; otherwise on the CPU. */
export type Prefs = { sunModel: SunModelPref; sunGpu: boolean };
const DEFAULTS: Prefs = { sunModel: 'auto', sunGpu: true };
const KEY = 'snowy.prefs';

let prefs: Prefs = (() => {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
})();
const subs = new Set<() => void>();

export const getPrefs = () => prefs;
export function setPrefs(p: Partial<Prefs>) {
  prefs = { ...prefs, ...p };
  localStorage.setItem(KEY, JSON.stringify(prefs));
  subs.forEach((f) => f());
}
export const usePrefs = () =>
  useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), getPrefs);

/** What "auto" means on this device. */
export const autoSunModel = (): SunModel =>
  matchMedia('(pointer: coarse)').matches && (navigator.hardwareConcurrency ?? 4) <= 4 ? 'light' : 'shadows';
/** Whether this browser offers WebGPU at all (the adapter may still fail; then the CPU takes over). */
export const hasWebGpu = () => 'gpu' in navigator;
export const sunModelOf = (p: SunModelPref): SunModel => (p === 'auto' ? autoSunModel() : p);
