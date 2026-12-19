// The map's own buttons on the right rail (ui/Rail, under settings), from the top: 3D, my location, the sources ("i"),
// and the compass last, so its coming and going (on a phone it shows only while the map is turned or tilted) moves
// nothing else. App draws them, with what MapView hands up once the map is made (MapControls). MapLibre does the work behind them: its
// GeolocateControl (added, but its own button hidden) and its attribution text.
import type { GeolocateControl, GeolocateControlEventType, Map as MlMap } from 'maplibre-gl';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { TbCurrentLocation, TbInfoCircle } from 'react-icons/tb';
import { Button } from '../ui/Button';
import { askCompass } from './heading';
import { watchState } from './userMarker';
import './MapButtons.css';

type Geo = 'off' | 'waiting' | 'active' | 'background' | 'error';

/** The compass needle: north half filled, south half open. Turned with the map and tilted with its pitch. */
function Needle({ bearing, pitch }: { bearing: number; pitch: number }) {
  return (
    <svg viewBox="0 0 24 24" style={{ transform: `rotateX(${pitch}deg) rotate(${-bearing}deg)` }} aria-hidden="true">
      <path
        d="M12 2 L16.5 12 H7.5 Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d="M12 22 L16.5 12 H7.5 Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

export function MapButtons({
  map,
  geo,
  attribution,
  terrain3d,
  onToggle3d,
}: {
  map: MlMap;
  geo: GeolocateControl;
  /** MapLibre's attribution text (its compact control's element), shown beside the "i". */
  attribution: HTMLElement;
  terrain3d: boolean;
  onToggle3d: () => void;
}) {
  const [view, setView] = useState({ bearing: map.getBearing(), pitch: map.getPitch() });
  const [state, setState] = useState<Geo>('off');
  const [denied, setDenied] = useState(false);
  // The sources' box, beside the "i" and fixed to the screen (the rail scrolls, and would cut off a box inside it).
  const [info, setInfo] = useState<CSSProperties>();
  const infoBtn = useRef<HTMLButtonElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const toggleInfo = () => {
    const r = infoBtn.current?.getBoundingClientRect();
    setInfo(info || !r ? undefined : { top: r.top, right: window.innerWidth - r.left + 6 });
  };

  useEffect(() => {
    const turn = () => setView({ bearing: map.getBearing(), pitch: map.getPitch() });
    map.on('rotate', turn);
    map.on('pitch', turn);
    return () => {
      map.off('rotate', turn);
      map.off('pitch', turn);
    };
  }, [map]);
  // MapLibre keeps the location state (off, waiting, following, shown but not followed, failed); read it after each
  // of its events and after a tap.
  const sync = () => {
    const w = watchState(geo);
    setState(
      w === 'ACTIVE_LOCK'
        ? 'active'
        : w === 'WAITING_ACTIVE'
          ? 'waiting'
          : w === 'BACKGROUND'
            ? 'background'
            : w.endsWith('ERROR')
              ? 'error'
              : 'off',
    );
  };
  useEffect(() => {
    const events: (keyof GeolocateControlEventType)[] = [
      'geolocate',
      'trackuserlocationstart',
      'trackuserlocationend',
      'userlocationlostfocus',
      'userlocationfocus',
      'error',
      'outofmaxbounds',
    ];
    events.forEach((e) => geo.on(e, sync));
    // Why it failed: refused (the device's or browser's settings decide now), or no fix in time (try again outside).
    const failed = (e: { code: number }) => setDenied(e.code === 1);
    const ok = () => setDenied(false);
    geo.on('error', failed);
    geo.on('geolocate', ok);
    return () => {
      events.forEach((e) => geo.off(e, sync));
      geo.off('error', failed);
      geo.off('geolocate', ok);
    };
  }, [geo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (info && slot.current && !slot.current.contains(attribution)) slot.current.append(attribution);
  }, [info, attribution]);

  const turned = Math.abs(view.bearing) > 0.5 || view.pitch > 0.5;
  const geoLabel =
    denied && (state === 'off' || state === 'error')
      ? 'Location is turned off for Whitelark: allow it in the settings of your phone or browser, then tap again'
      : {
          off: 'Show my location',
          waiting: 'Finding your location…',
          active: 'Following your location: tap to stop',
          background: 'Your location is shown: tap to follow it',
          error: 'No location fix yet: tap to try again',
        }[state];
  // A tap starts the location and, on an iPhone, asks for the compass too (it must be asked inside a tap).
  const locate = () => {
    if (state === 'off') void askCompass();
    geo.trigger();
    sync();
  };
  return (
    <>
      <Button label="3D terrain" on={terrain3d} onClick={onToggle3d}>
        3D
      </Button>
      <Button
        icon={TbCurrentLocation}
        label={'geolocation' in navigator ? geoLabel : 'Location not available'}
        on={state === 'active'}
        className={state === 'background' ? 'half' : state === 'waiting' ? 'waiting' : ''}
        disabled={!('geolocation' in navigator)}
        onClick={locate}
      />
      <Button ref={infoBtn} icon={TbInfoCircle} label="Map sources and licences" on={!!info} onClick={toggleInfo} />
      {info && <div ref={slot} className="map-info-text panel" style={info} />}
      <Button
        className={`compass ${turned ? 'turned' : ''}`}
        label="North up: tap to reset the turn and tilt"
        onClick={() => map.resetNorthPitch()}
      >
        <Needle bearing={view.bearing} pitch={view.pitch} />
      </Button>
    </>
  );
}
