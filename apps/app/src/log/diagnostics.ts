// The diagnostics text: what someone copies to tell us about a fault. What the app runs on, then the kept log lines.
// Nothing in it says who or where the person is: no User-Agent as it is, no place, no view, route or pack by name.
import { Capacitor } from '@capacitor/core';
import { COMMIT, VERSION } from '../releaseNotes';
import { browserName, linesText } from './kept';
import { kept } from './log';

const mb = (n = 0) => `${Math.round(n / 1e6)} MB`;

function graphics(): string {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'no WebGL 2';
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    gl.getExtension('WEBGL_lose_context')?.loseContext(); // a page has only a few
    return `WebGL 2, textures up to ${max}`;
  } catch {
    return 'not known';
  }
}

/** Set by the app: is an offline pack open. Only whether, never which. */
let packOpen = false;
export const tellPackOpen = (open: boolean) => void (packOpen = open);

export async function diagnosticsText(): Promise<string> {
  const used = await navigator.storage?.estimate?.().catch(() => undefined);
  const standalone = matchMedia('(display-mode: standalone)').matches;
  return [
    'Whitelark diagnostics',
    `Version: ${VERSION}${COMMIT ? ` (${COMMIT})` : ''}, ${Capacitor.isNativePlatform() ? 'the iOS app' : standalone ? 'web, on the home screen' : 'web'}`,
    `Browser: ${browserName(navigator.userAgent)}`,
    `Screen: ${innerWidth} × ${innerHeight}, ${devicePixelRatio} pixels to a point`,
    `Graphics: ${graphics()}; processor cores: ${navigator.hardwareConcurrency ?? 'not known'}`,
    `Storage: ${used ? `${mb(used.usage)} of ${mb(used.quota)} used` : 'not known'}`,
    `Connection: ${navigator.onLine ? 'online' : 'offline'}; offline pack open: ${packOpen ? 'yes' : 'no'}`,
    '',
    linesText(kept.lines()) || 'Nothing in the log.',
    '',
  ].join('\n');
}

/** Copies the text; false where the browser won't, so that it can be shown to copy by hand. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
