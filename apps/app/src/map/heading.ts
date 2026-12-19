// Which way the device faces, from its compass: degrees clockwise from north (magnetic north on most devices, a few
// degrees from true north in Norway and the Alps: fine for a cone on the map, not for taking a bearing).
// iPhone: `webkitCompassHeading` on deviceorientation, after asking once (DeviceOrientationEvent.requestPermission,
// which must run inside a tap). Android and others: `deviceorientationabsolute`, alpha counter-clockwise from north.
// Desktops have no compass: no events, no cone.

type OrientationEvent = DeviceOrientationEvent & { webkitCompassHeading?: number };
type WithPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/** Ask for the compass where the browser wants that (iPhone). Call from a tap; resolves false when refused. */
export async function askCompass(): Promise<boolean> {
  const ask = (globalThis.DeviceOrientationEvent as unknown as WithPermission | undefined)?.requestPermission;
  if (!ask) return true;
  try {
    return (await ask()) === 'granted';
  } catch {
    return false;
  }
}

/** The screen's turn from the device's natural upright (landscape: 90 or 270), so the cone follows the screen's top. */
const screenTurn = () => screen.orientation?.angle ?? Number((window as { orientation?: number }).orientation ?? 0);

/** Calls `on` with the heading (degrees, 0 = north, clockwise), smoothed; returns a stop function. */
export function watchHeading(on: (deg: number) => void): () => void {
  let last: number | undefined;
  const emit = (raw: number) => {
    const h = (raw + screenTurn() + 360) % 360;
    // Smooth over the circle (359° and 1° are neighbours): a step a quarter of the way, so the cone doesn't jitter.
    last = last === undefined ? h : (last + (((((h - last) % 360) + 540) % 360) - 180) * 0.25 + 360) % 360;
    on(last);
  };
  const ios = (e: OrientationEvent) => {
    if (e.webkitCompassHeading != null && Number.isFinite(e.webkitCompassHeading)) emit(e.webkitCompassHeading);
  };
  const absolute = (e: DeviceOrientationEvent) => {
    if (e.absolute && e.alpha != null) emit(360 - e.alpha);
  };
  const absoluteEvents = 'ondeviceorientationabsolute' in window;
  if (absoluteEvents) window.addEventListener('deviceorientationabsolute', absolute as EventListener);
  else window.addEventListener('deviceorientation', ios as EventListener);
  return () => {
    window.removeEventListener('deviceorientationabsolute', absolute as EventListener);
    window.removeEventListener('deviceorientation', ios as EventListener);
  };
}
