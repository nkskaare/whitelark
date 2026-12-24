// The log kept on this device, for the person to see and copy (log/diagnostics.ts): in Settings, and on the page shown
// when the app breaks. Copying is the only way it leaves the device.
import { useState } from 'react';
import { TbCheck, TbCopy } from 'react-icons/tb';
import { copyText, diagnosticsText } from '../log/diagnostics';
import { kept } from '../log/log';
import { SOURCE_URL } from '../releaseNotes';
import { Chip } from './Button';
import './Diagnostics.css';

/** "Copy" and "Show": the text itself opens under them, also where the browser refuses to copy. */
export function DiagnosticsButtons({ clear = false }: { clear?: boolean }) {
  const [text, setText] = useState<string>();
  const [state, setState] = useState<'copied' | 'refused'>();
  const copy = async () => {
    const t = await diagnosticsText();
    const ok = await copyText(t);
    setState(ok ? 'copied' : 'refused');
    if (!ok) setText(t);
  };
  return (
    <>
      <div className="chips">
        <Chip className="diagnostics-copy" onClick={copy}>
          {state === 'copied' ? <TbCheck size={14} /> : <TbCopy size={14} />}
          {state === 'copied' ? 'Copied' : 'Copy diagnostics'}
        </Chip>
        <Chip
          on={text !== undefined}
          onClick={async () => setText(text === undefined ? await diagnosticsText() : undefined)}
        >
          Show
        </Chip>
        {clear && (
          <Chip
            onClick={() => {
              kept.clear();
              setText(undefined);
              setState(undefined);
            }}
          >
            Clear
          </Chip>
        )}
      </div>
      {state === 'refused' && <p className="hint">This browser did not allow copying. Mark the text and copy it:</p>}
      {text !== undefined && (
        <textarea className="diagnostics-text" readOnly aria-label="Diagnostics" value={text} rows={12} />
      )}
    </>
  );
}

/** In Settings, under Advanced. */
export function DiagnosticsSettings() {
  return (
    <section className="diagnostics">
      <h4>Diagnostics</h4>
      <p className="hint">
        The app keeps a short log of what went wrong on this device: the last 300 lines, for at most 7 days. It is never
        sent. To report a fault, copy it into <a href={`${SOURCE_URL}/issues`}>an issue on GitHub</a>. It names your
        browser and system, but not you, your routes or where you have looked.
      </p>
      <DiagnosticsButtons clear />
    </section>
  );
}
