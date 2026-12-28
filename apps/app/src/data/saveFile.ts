// Saving a file the app made. A browser downloads it. The iOS app can't: there the system's share sheet opens, with
// "Save to Files" among the choices.
import { Capacitor } from '@capacitor/core';
import { download } from '../route/store';

/**
 * Must follow a tap. Answers false when the tap was too long ago for iOS to open the sheet (the file took its time to
 * make): ask for another tap, and call again.
 */
export async function saveFile(name: string, data: string | Blob, type: string): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    download(name, data, type);
    return true;
  }
  try {
    await navigator.share({ files: [new File([data], name, { type })] });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotAllowedError') return false;
    if (!(e instanceof DOMException && e.name === 'AbortError')) throw e; // closed without choosing: fine
  }
  return true;
}
