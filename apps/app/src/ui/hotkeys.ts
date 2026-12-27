// Desktop hotkeys. One list, shown in the legend's details; App binds them. Keys never fire while typing in a field.
import { useEffect, useRef } from 'react';

/** [keys, what they do], in the order shown. Space-separated keys are alternatives. */
export const HOTKEYS: [string, string][] = [
  ['Space', 'Play / pause'],
  ['← →', '1 hour back / on (with Shift: 1 day)'],
  ['N', 'Jump to now'],
  ['1 … 9 0', 'Weather layer, in panel order (again: off)'],
  ['[ ]', 'Previous / next weather layer'],
  ['W', 'Wind direction on / off'],
  ['E', 'Terrain filter on / off'],
  ['S A D O R', 'Slope, aspect, danger, observations, regions'],
  ['B', 'Topo / satellite'],
  ['T', '3D terrain on / off'],
  ['+ −', 'Zoom in / out'],
  ['L', 'Menu: views, weather and map'],
  ['P', 'Side panel open / folded'],
  ['F', 'Footer smaller / bigger (bigger: with the graphs for the picked point or route)'],
  ['/ Ctrl+K', 'Search places or coordinates'],
  ['?', 'Help: what is on the map, explained'],
  [',', 'Settings: appearance, full legend and colours, rail, hotkeys, release notes'],
  ['Esc', 'Close a menu or popup, stop editing a route, then close the open card'],
];

const typing = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null;
  return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
};

/** Calls `onKey` for key presses outside text fields and without Ctrl/Cmd/Alt (so browser shortcuts still work). */
export function useHotkeys(onKey: (e: KeyboardEvent) => boolean | void) {
  const handler = useRef(onKey);
  handler.current = onKey;
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      if (handler.current(e) !== false) e.preventDefault();
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, []);
}
