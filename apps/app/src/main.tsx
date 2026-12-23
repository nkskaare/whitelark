import './nameMigration'; // first: moves storage saved under the old name (docs/PLAN-rename.md)
// CSS order (docs/PLAN-css-split.md): MapLibre's, then styles.css (themes, the base, the layout), then each
// component's own (imported by the component, so after this), and last touch.css, which overrides on purpose.
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { queryClient } from './data/query';
import './App.css';
import { DISCLAIMER_OFF, DisclaimerGate, disclaimerAccepted } from './ui/Disclaimer';
import { installHaptics } from './ui/haptics';
import './touch.css';

/** The disclaimer first: nothing of the app runs (no map, no fetching) until it is accepted on this device. */
function Root() {
  const [ok, setOk] = useState(() => DISCLAIMER_OFF || disclaimerAccepted() !== undefined);
  return ok ? (
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  ) : (
    <DisclaimerGate onAccept={() => setOk(true)} />
  );
}

installHaptics();
createRoot(document.getElementById('root')!).render(<Root />);
