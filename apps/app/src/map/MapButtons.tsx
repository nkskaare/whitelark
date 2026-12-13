// The map's own buttons, top right, from the top: map layers, 3D, my location, the sources ("i"), and the compass
// last, so its coming and going (on a phone it shows only while the map is turned or tilted) moves nothing else.
// They are the app's Button (ui/Button.tsx), so they follow the theme and line up with the rail. MapLibre does the work
// behind them: its GeolocateControl (added, but its own button hidden) and its attribution text.
import type { GeolocateControl, GeolocateControlEventType, Map as MlMap } from 'maplibre-gl';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { TbCurrentLocation, TbInfoCircle } from 'react-icons/tb';
import { Button } from '../ui/Button';
import './MapButtons.css';

type Geo = 'off' | 'waiting' | 'active' | 'background' | 'error';

/** The compass needle: north half filled, south half open. Turned with the map and tilted with its pitch. */
function Needle({ bearing, pitch }: { bearing: number; pitch: number }) {
  return (
    <svg viewBox="0 0 24 24" style={{ transform: `rotateX(${pitch}deg) rotate(${-bearing}deg)` }} aria-hidden="true">
      <path d="M12 2 L16.5 12 H7.5 Z" fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M12 22 L16.5 12 H7.5 Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function MapButtons({ map, geo, attribution, layersIcon, layersOpen, onLayers, terrain3d, onToggle3d, layersRef }: {
  map: MlMap;
  geo: GeolocateControl;
  /** MapLibre's attribution text (its compact control's element), shown under the "i". */
  attribution: HTMLElement;
  layersIcon: ReactNode;
  layersOpen: boolean;
  onLayers: () => void;
  terrain3d: boolean;
  onToggle3d: () => void;
  /** The layers button, so the map menu can open beside it. */
  layersRef: React.Ref<HTMLButtonElement>;
}) {
  const [view, setView] = useState({ bearing: map.getBearing(), pitch: map.getPitch() });
  const [state, setState] = useState<Geo>('off');
  const [info, setInfo] = useState(false);
  const slot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const turn = () => setView({ bearing: map.getBearing(), pitch: map.getPitch() });
    map.on('rotate', turn);
    map.on('pitch', turn);
    return () => { map.off('rotate', turn); map.off('pitch', turn); };
  }, [map]);
  // MapLibre keeps the location state (off, waiting, following, shown but not followed, failed); read it after each
  // of its events and after a tap.
  const sync = () => {
    const w = (geo as unknown as { _watchState?: string })._watchState ?? 'OFF';
    setState(w === 'ACTIVE_LOCK' ? 'active' : w === 'WAITING_ACTIVE' ? 'waiting' : w === 'BACKGROUND' ? 'background'
      : w.endsWith('ERROR') ? 'error' : 'off');
  };
  useEffect(() => {
    const events: (keyof GeolocateControlEventType)[] = ['geolocate', 'trackuserlocationstart', 'trackuserlocationend', 'userlocationlostfocus', 'userlocationfocus', 'error', 'outofmaxbounds'];
    events.forEach((e) => geo.on(e, sync));
    return () => events.forEach((e) => geo.off(e, sync));
  }, [geo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (info && slot.current && !slot.current.contains(attribution)) slot.current.append(attribution); }, [info, attribution]);

  const turned = Math.abs(view.bearing) > 0.5 || view.pitch > 0.5;
  const geoLabel = { off: 'Show my location', waiting: 'Finding your location…', active: 'Following your location: tap to stop',
    background: 'Your location is shown: tap to follow it', error: 'Location not available' }[state];
  return (
    <div className="map-buttons">
      <Button ref={layersRef} label="Map layers" on={layersOpen} onClick={onLayers}>{layersIcon}</Button>
      <Button label="3D terrain" on={terrain3d} onClick={onToggle3d}>3D</Button>
      <Button icon={TbCurrentLocation} label={'geolocation' in navigator ? geoLabel : 'Location not available'}
        on={state === 'active'} className={state === 'background' ? 'half' : state === 'waiting' ? 'waiting' : ''}
        disabled={!('geolocation' in navigator)} onClick={() => { geo.trigger(); sync(); }} />
      <div className="map-info">
        <Button icon={TbInfoCircle} small label="Map sources and licences" on={info} onClick={() => setInfo(!info)} />
        {info && <div ref={slot} className="map-info-text panel" />}
      </div>
      <Button className={`compass ${turned ? 'turned' : ''}`} label="North up: tap to reset the turn and tilt"
        onClick={() => map.resetNorthPitch()}>
        <Needle bearing={view.bearing} pitch={view.pitch} />
      </Button>
    </div>
  );
}
