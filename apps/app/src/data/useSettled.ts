// A value once it has stopped changing: for queries whose inputs change in bursts (dragging a route's point, moving
// the wind model's box), so only the value that settles is asked for. Query has no wait of its own.
import { useEffect, useState } from 'react';

/** `value` once its `key` has held for `ms` (the first value at once); `undefined` passes at once. */
export function useSettled<T>(value: T, key: string, ms: number): T {
  const [settled, setSettled] = useState({ key, value });
  useEffect(() => {
    if (key === settled.key) return;
    const id = setTimeout(() => setSettled({ key, value }), value === undefined ? 0 : ms);
    return () => clearTimeout(id);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return value === undefined ? value : settled.value;
}
