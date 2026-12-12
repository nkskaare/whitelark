import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { DisclaimerGate, disclaimerAccepted } from './ui/Disclaimer';
import { installHaptics } from './ui/haptics';
import './styles.css';

/** The disclaimer first: nothing of the app runs (no map, no fetching) until it is accepted on this device. */
function Root() {
  const [ok, setOk] = useState(() => disclaimerAccepted() !== undefined);
  return ok ? <App /> : <DisclaimerGate onAccept={() => setOk(true)} />;
}

installHaptics();
createRoot(document.getElementById('root')!).render(<Root />);
