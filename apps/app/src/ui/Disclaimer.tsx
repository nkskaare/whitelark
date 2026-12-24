// The disclaimer everyone accepts before using Whitelark (docs/PLAN-disclaimer.md): the app shows data and estimates, not
// advice, and each person is responsible for their own decisions. Accepted once per device and per version of the
// text: raise DISCLAIMER_VERSION when the text changes in a way that matters, and everyone is asked again.
import { useState } from 'react';
import { TbAlertTriangle } from 'react-icons/tb';
import './Disclaimer.css';

export const DISCLAIMER_VERSION = 1;
const KEY = 'whitelark.disclaimer';

/**
 * No gate, for development: `VITE_DISCLAIMER=off` (apps/app/README.md). Only on the dev server: a site built on the same
 * machine always asks.
 */
export const DISCLAIMER_OFF = import.meta.env.DEV && import.meta.env.VITE_DISCLAIMER === 'off';

/** When this device accepted the current text (ms), if it has. */
export function disclaimerAccepted(): number | undefined {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { version: number; at: number } | null;
    return v && v.version === DISCLAIMER_VERSION ? v.at : undefined;
  } catch {
    return undefined;
  }
}

function accept() {
  localStorage.setItem(KEY, JSON.stringify({ version: DISCLAIMER_VERSION, at: Date.now() }));
}

/** The text, the same on the gate and in Settings. */
export function DisclaimerText() {
  return (
    <ul className="disclaimer-text">
      <li>
        <b>Data and estimates, not advice.</b> Whitelark shows weather forecasts, avalanche forecasts, other people’s
        observations, measurements from stations and its own calculations (sun, wind, the snow line). It never tells you
        whether a slope or a trip is safe.
      </li>
      <li>
        <b>It can be wrong.</b> Forecasts and models miss, data can be late or missing, and maps and data saved for
        offline use get out of date.
      </li>
      <li>
        <b>You decide.</b> You are responsible for your own decisions in the mountains and for those you bring along.
        Read the official avalanche forecast at varsom.no, look at the conditions where you are, and turn back when in
        doubt.
      </li>
      <li>
        <b>A test version.</b> Whitelark is a proof of concept, made to try ideas out. Use it alongside your own
        judgement and other sources, never instead of them.
      </li>
    </ul>
  );
}

/** Before the app: the text, a checkbox, and a button enabled once it is ticked. */
export function DisclaimerGate({ onAccept }: { onAccept: () => void }) {
  const [read, setRead] = useState(false);
  return (
    <div className="disclaimer-gate">
      <div className="disclaimer" role="dialog" aria-modal="true" aria-labelledby="disclaimer-title">
        <h1 id="disclaimer-title">
          <TbAlertTriangle size={22} /> Before you use Whitelark
        </h1>
        <DisclaimerText />
        {/* Pinned to the bottom of the screen while the text scrolls, so these are always within reach. */}
        <div className="disclaimer-act">
          <label className="disclaimer-check">
            <input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />I have read this and
            understand that I am responsible for my own decisions.
          </label>
          <button
            className="disclaimer-go"
            disabled={!read}
            onClick={() => {
              accept();
              onAccept();
            }}
          >
            Continue
          </button>
        </div>
      </div>
    </div>
  );
}

/** In Settings: the text and when it was accepted on this device. */
export function DisclaimerSettings() {
  const at = disclaimerAccepted();
  return (
    <section>
      <DisclaimerText />
      <p className="muted">
        {at
          ? `Accepted on this device ${new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}.`
          : 'Not accepted on this device.'}
      </p>
    </section>
  );
}
