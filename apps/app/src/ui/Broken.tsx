// What shows in place of something that broke while it was drawn (docs/PLAN-logging.md). Without these React removes
// everything, map included, and leaves a blank page. `AppGuard` is round the whole app; `Guard` round one part (a card,
// the side panel, the settings), so that a fault there leaves the map and the rest working. Both write the log line.
import { Component, type ReactNode } from 'react';
import { TbAlertTriangle } from 'react-icons/tb';
import { log } from '../log/log';
import { Chip } from './Button';
import { DiagnosticsButtons } from './Diagnostics';
import './Broken.css';

type CatchProps = {
  part: string;
  /** When this changes, the part is tried again: another card was opened. */
  resetOn?: unknown;
  fallback: (again: () => void) => ReactNode;
  children: ReactNode;
};

/** React catches drawing errors only through a class. */
class Catch extends Component<CatchProps, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch(err: unknown) {
    log.error('drawing failed', { part: this.props.part, err });
  }
  componentDidUpdate(before: CatchProps) {
    if (this.state.broken && before.resetOn !== this.props.resetOn) this.setState({ broken: false });
  }
  render() {
    return this.state.broken ? this.props.fallback(() => this.setState({ broken: false })) : this.props.children;
  }
}

type GuardProps = {
  part: string;
  resetOn?: unknown;
  /** For a part that opens over the map (the settings, the photos): its message does too, with a way to close it. */
  onClose?: () => void;
  children: ReactNode;
};

/** One part of the screen: it says that it failed, and the rest goes on. */
export function Guard({ part, resetOn, onClose, children }: GuardProps) {
  return (
    <Catch
      part={part}
      resetOn={resetOn}
      fallback={(again) => {
        const message = (
          <div className="panel broken-part" role="alert">
            <p>
              <TbAlertTriangle size={16} /> This part ran into a fault. The map still works.
            </p>
            <div className="chips">
              <Chip onClick={again}>Try again</Chip>
              {onClose && <Chip onClick={onClose}>Close</Chip>}
            </div>
            <DiagnosticsButtons />
          </div>
        );
        return onClose ? <div className="broken-over">{message}</div> : message;
      }}
    >
      {children}
    </Catch>
  );
}

/** Forget what was last on the map, if that is what breaks it. Saved views, routes and offline maps are not touched. */
function startAfresh() {
  for (const key of ['whitelark.current', 'whitelark.view', 'whitelark.view.drafts', 'whitelark.camera'])
    try {
      localStorage.removeItem(key);
    } catch {
      /* blocked: then nothing was saved either */
    }
  location.reload();
}

/** The whole app: a page that says what happened and what to do, in place of a blank one. */
export function AppGuard({ children }: { children: ReactNode }) {
  return (
    <Catch
      part="app"
      fallback={() => (
        <div className="broken-app">
          <div className="broken-box" role="alert">
            <h1>
              <TbAlertTriangle size={22} /> Whitelark stopped
            </h1>
            <p>
              Something in the app failed, and it could not go on. Your saved routes, views and offline maps are still
              on this device.
            </p>
            <div className="chips">
              <Chip on onClick={() => location.reload()}>
                Reload
              </Chip>
              <Chip onClick={startAfresh}>Reload with the standard view</Chip>
            </div>
            <p className="hint">
              If it stops again, reload with the standard view: it forgets which layers and place were on the map, and
              nothing else. To help us find the fault, copy the diagnostics and send them to us. Nothing is sent by
              itself.
            </p>
            <DiagnosticsButtons />
          </div>
        </div>
      )}
    >
      {children}
    </Catch>
  );
}
