// The performance check's panel (perf/run.ts): run the fixed actions, see what each one costs, keep a baseline to
// compare the next run with, and copy the numbers to send. Loaded only when opened.
import { useState } from 'react';
import { TbClipboard, TbPlayerPlayFilled, TbPin, TbX } from 'react-icons/tb';
import { Button } from '../ui/Button';
import { ACTIONS, loadBaseline, runAll, saveBaseline, type Result, type Run } from './run';
import { setPerfOpen } from './open';
import './PerfPanel.css';

const delta = (now: number, was?: number) =>
  was == null || was === now ? '' : ` (${now > was ? '+' : '−'}${Math.abs(now - was)})`;

export default function PerfPanel() {
  const [run, setRun] = useState<Run>();
  const [busy, setBusy] = useState<string>();
  const [base, setBase] = useState(loadBaseline);
  const was = (r: Result) => base?.results.find((b) => b.id === r.id);

  const start = async () => {
    setRun(undefined);
    const r = await runAll(undefined, (id) => setBusy(ACTIONS.find((a) => a.id === id)?.label));
    setBusy(undefined);
    setRun(r);
    console.info('[perf]', JSON.stringify(r));
  };
  return (
    <div className="perf panel" role="dialog" aria-label="Performance check">
      <header>
        <b>Performance check</b>
        <Button small icon={TbX} label="Close" onClick={() => setPerfOpen(false)} />
      </header>
      {busy ? (
        <p className="hint">Running: {busy}… leave the screen alone.</p>
      ) : (
        <div className="ibar">
          <Button icon={TbPlayerPlayFilled} label="Run all actions (about 15 s)" onClick={start} />
          <Button
            icon={TbPin}
            label="Keep this run as the baseline to compare with"
            disabled={!run}
            onClick={() => {
              saveBaseline(run!);
              setBase(run);
            }}
          />
          <Button
            icon={TbClipboard}
            label="Copy the numbers"
            disabled={!run}
            onClick={() => navigator.clipboard?.writeText(JSON.stringify(run, null, 1))}
          />
        </div>
      )}
      {run && (
        <>
          {!run.visible && <p className="hint">The page was in the background: frame numbers are not valid.</p>}
          <table>
            <thead>
              <tr>
                <th>Action</th>
                <th title="Main thread blocked: total, worst (ms)">Blocked</th>
                <th title="Frames over 34 ms, of all">Dropped</th>
                <th title="Tap to card (ms)">Card</th>
              </tr>
            </thead>
            <tbody>
              {run.results.map((r) => {
                const b = was(r);
                return (
                  <tr key={r.id} title={ACTIONS.find((a) => a.id === r.id)?.what}>
                    <td>{ACTIONS.find((a) => a.id === r.id)?.label}</td>
                    <td>
                      {r.blockedMs}
                      {delta(r.blockedMs, b?.blockedMs)} · {r.worstBlockMs}
                    </td>
                    <td>
                      {r.dropped}/{r.frames}
                      {delta(r.dropped, b?.dropped)}
                    </td>
                    <td>{r.cardMs != null ? `${r.cardMs}${delta(r.cardMs, b?.cardMs)}` : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="hint">
            {run.device}
            {base ? ` · compared with the baseline of ${new Date(base.at).toLocaleString()}` : ''}
          </p>
        </>
      )}
    </div>
  );
}
