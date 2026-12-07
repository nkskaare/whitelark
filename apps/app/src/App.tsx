import { useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SCALES,
  FIELDS,
  basemap,
  dayOf,
  fieldAt,
  pointInRing,
  timeRange,
  windAt,
  type ElevationBand,
  type FieldLayerId,
  type LatLon,
  type Observation,
  type Route,
} from '@snowy/core';
import { TbLayersSubtract, TbMoon, TbStack2, TbSun, TbWifiOff } from 'react-icons/tb';
import { MapView, type ArrowLayer, type Camera, type FieldLayer } from './map/MapView';
import { LayerPanel } from './ui/LayerPanel';
import { rendererFor } from './map/fieldRenderers';
import { ViewsPanel } from './ViewsPanel';
import { loadCurrent, loadViews, saveCurrent, saveViews, type SavedView, type ViewState } from './views';
import { analysisStyle } from './map/analysisProtocol';
import { cacheApiBundleStore, loadSkipped, saveSkipped, type LoadedBundle } from './data/bundleStore';
import { DataPanel } from './DataPanel';
import type { OpenPack } from './data/packStore';
import { OfflinePanel } from './OfflinePanel';
import { PointCard } from './PointCard';
import { RouteCard } from './route/RouteCard';
import { RoutesPanel } from './route/RoutesPanel';
import { loadRoutes, saveRoutes } from './route/store';
import { useRouteProfile } from './route/profile';
import { TimeSlider } from './ui/TimeSlider';
import { AspectRose } from './ui/AspectRose';
import { Legend } from './ui/Legend';
import { FIELD_SYMBOLS, OBSERVATION_KINDS, OVERLAY_SYMBOLS } from './ui/symbols';

const HOUR = 3600e3;
const WINDOWS: { h: number; label: string }[] = [{ h: 24, label: '24h' }, { h: 72, label: '3d' }, { h: 168, label: '7d' }, { h: 336, label: '14d' }];

const ago = (iso: string) => {
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} d`;
};

function bandText(b: ElevationBand) {
  switch (b.kind) {
    case 'all': return 'all elevations';
    case 'above': return `> ${b.m} m`;
    case 'below': return `< ${b.m} m`;
    case 'between': return `${b.lower}–${b.upper} m`;
    case 'outside': return `< ${b.lower} m, > ${b.upper} m`;
  }
}

const dangerBg = (level: number) => DEFAULT_SCALES.danger.stops.find(([v]) => v === level)?.[1] ?? 'var(--soft)';

export function App() {
  const [loaded, setLoaded] = useState<LoadedBundle>();
  const [error, setError] = useState<string>();
  const [skip, setSkip] = useState(loadSkipped);
  // How the map looks (base map, layers, field, theme): one object, so it can be saved as a view and restored.
  const [look, setLook] = useState<ViewState>(loadCurrent);
  const set = (s: Partial<ViewState>) => setLook((l) => ({ ...l, ...s }));
  const { modelId, field, windowH, theme, layers } = look;
  const setModelId = (modelId: string) => set({ modelId });
  const setField = (field: FieldLayerId | null) => set({ field });
  const setWindowH = (windowH: number) => set({ windowH });
  const setTheme = (theme: ViewState['theme']) => set({ theme });
  const [views, setViews] = useState<SavedView[]>(loadViews);
  const [camera, setCamera] = useState<Camera & { key: string }>();
  const cameraRef = useRef<() => Camera>(undefined);
  const [liveCamera, setLiveCamera] = useState<Camera>();
  const [scaleSlot, setScaleSlot] = useState<HTMLDivElement | null>(null);
  const [time, setTime] = useState(() => Math.round(Date.now() / HOUR) * HOUR);
  const [playing, setPlaying] = useState(false);
  const [pick, setPick] = useState<{ lat: number; lon: number }>();
  const [routes, setRoutes] = useState<Route[]>(loadRoutes);
  const [routeId, setRouteId] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [routeCursor, setRouteCursor] = useState<LatLon>();
  /** The top-right card: the active route, or the picked point. Whichever was touched last. */
  const [card, setCard] = useState<'route' | 'point'>('point');
  const [obs, setObs] = useState<Observation>();
  const [pack, setPack] = useState<OpenPack>();

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => saveCurrent(look), [look]);
  useEffect(() => saveViews(views), [views]);
  useEffect(() => saveRoutes(routes), [routes]);
  const route = routes.find((r) => r.id === routeId);
  const routeProfile = useRouteProfile(route?.points ?? [], pack?.manifest.id ?? 'online');
  const updateRoute = (r: Route) => setRoutes((rs) => rs.map((x) => (x.id === r.id ? r : x)));
  const onMapTap = (p: LatLon) => {
    if (route && editing && card === 'route') return updateRoute({ ...route, points: [...route.points, p] });
    setPick(p);
    setCard('point');
  };

  const applyView = (v: SavedView) => {
    const { camera: c, ...rest } = v.state;
    setLook(rest);
    if (c) setCamera({ ...c, key: `${v.id}/${Date.now()}` });
  };

  useEffect(() => {
    saveSkipped(skip);
    cacheApiBundleStore.load('jotunheimen-hemsedal', skip).then(setLoaded, (e) => setError(String(e)));
  }, [skip]);

  const bundle = loaded?.bundle;
  const grid = bundle?.weather.find((g) => g.model.id === modelId) ?? bundle?.weather[0];
  const range = useMemo(() => (bundle ? timeRange(bundle, grid) : undefined), [bundle, grid]);
  const t = range ? Math.min(range.end, Math.max(range.start, time)) : time;

  // The avalanche forecast for the slider's day (nearest day with a forecast).
  const fcDays = useMemo(() => [...new Set(bundle?.forecasts.map((f) => f.validFrom.slice(0, 10)))].sort(), [bundle]);
  const day = dayOf(t);
  const fcDay = fcDays.includes(day) ? day : day < fcDays[0] ? fcDays[0] : fcDays[fcDays.length - 1];
  const forecasts = useMemo(() => bundle?.forecasts.filter((f) => f.validFrom.startsWith(fcDay ?? '')) ?? [], [bundle, fcDay]);

  const spec = field ? FIELDS[field] : undefined;
  const scale = spec ? DEFAULT_SCALES[spec.scale] : undefined;
  const result = useMemo(() => (bundle && field ? fieldAt(bundle, field, grid, t, windowH) : undefined), [bundle, field, grid, t, windowH]);
  const wind = useMemo(() => (bundle ? windAt(bundle, grid, t) : undefined), [bundle, grid, t]);

  const mapField: FieldLayer | undefined = result && scale && { key: `${field}/${modelId}/${t}/${windowH}/${bundle?.generatedAt}`, layer: field!, grid: result.grid, values: result.values, scale };
  const mapArrows: ArrowLayer | undefined = wind && { key: `${modelId}/${wind.kind === 'history' ? day : t}/${bundle?.generatedAt}`, ...wind };

  const pickRegion = pick && bundle?.regions.find((r) => pointInRing(pick.lon, pick.lat, r.polygon));
  const sortedForecasts = [...forecasts].sort((a, b) =>
    a.regionId === pickRegion?.id ? -1 : b.regionId === pickRegion?.id ? 1 : b.dangerLevel - a.dangerLevel);

  if (error) return <div className="panel" style={{ padding: 16 }}>Could not load data: {error}. Run <code>pnpm ingest</code>.</div>;
  if (!bundle || !grid || !range) return <div className="panel" style={{ padding: 16 }}>Loading…</div>;

  const stale = Date.now() - Date.parse(bundle.generatedAt) > 6 * HOUR;
  const DangerIcon = OVERLAY_SYMBOLS.danger.icon, ObsIcon = OVERLAY_SYMBOLS.observations.icon;

  return (
    <>
      <MapView bundle={bundle} forecasts={forecasts} field={mapField} arrows={mapArrows}
        layers={layers} basemap={look.basemap} opacity={look.opacity} camera={camera} cameraRef={cameraRef} pack={pack}
        onToggle3d={() => set({ layers: { ...layers, terrain3d: !layers.terrain3d } })} scaleSlot={scaleSlot} onCameraChange={setLiveCamera} pick={card === 'point' ? pick : undefined} onPick={onMapTap}
        route={route && { points: route.points, profile: routeProfile, editable: editing && card === 'route', cursor: routeCursor }}
        onRoutePointMove={(i, p) => route && updateRoute({ ...route, points: route.points.map((x, k) => (k === i ? p : x)) })}
        onRoutePointRemove={(i) => route && updateRoute({ ...route, points: route.points.filter((_, k) => k !== i) })} onObservation={setObs} />

      <aside className="panel side">
        <header>
          <div className="title">
            <h1>Snowy <small>{bundle.area.name}</small></h1>
            <div className={stale ? 'stamp stale' : 'stamp'}>
              {loaded!.from === 'offline-copy' && <TbWifiOff title="Offline copy" />}
              data {ago(bundle.generatedAt)} old{bundle.errors.length > 0 && ` · ${bundle.errors.length} source errors`}
            </div>
          </div>
          <button className="ib small" title="Light / dark" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
            {theme === 'light' ? <TbMoon /> : <TbSun />}
          </button>
        </header>

        <section>
          <h2>Weather and snow</h2>
          <div className="ibar">
            {(Object.keys(FIELD_SYMBOLS) as FieldLayerId[]).map((id) => {
              const { icon: Icon, label } = FIELD_SYMBOLS[id];
              return (
                <button key={id} className={`ib ${field === id ? 'on' : ''}`} title={label} aria-pressed={field === id}
                  onClick={() => setField(field === id ? null : id)}>
                  <Icon />
                </button>
              );
            })}
          </div>
          {spec?.kind === 'amount' && (
            <div className="chips">
              {WINDOWS.map((w) => (
                <button key={w.h} className={`chip ${windowH === w.h ? 'on' : ''}`} title={`Total over the last ${w.label}`}
                  onClick={() => setWindowH(w.h)}>Σ {w.label}</button>
              ))}
            </div>
          )}
          <div className="row">
            <TbStack2 size={18} title="Forecast model" />
            <select value={grid.model.id} onChange={(e) => setModelId(e.target.value)} title="Forecast model">
              {bundle.weather.map((g) => <option key={g.model.id} value={g.model.id}>{g.model.name} · {g.model.resolutionKm} km</option>)}
            </select>
          </div>
        </section>

        <RoutesPanel routes={routes} activeId={routeId}
          onSelect={(id) => { setRouteId(id); setCard('route'); setEditing(false); }}
          onAdd={(r, edit) => { setRoutes([...routes, r]); setRouteId(r.id); setCard('route'); setEditing(edit); }} />

        <ViewsPanel state={look} views={views} onViews={setViews} onApply={applyView}
          current={() => ({ ...look, camera: cameraRef.current?.() })} />

        <section>
          <h2><TbLayersSubtract size={14} /> Map</h2>
          <LayerPanel area={bundle.area.bbox} state={look} onChange={set} packMode={!!pack} />
        </section>

        <section>
          <h2><DangerIcon size={14} /> Avalanche forecast · {new Date(`${fcDay}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</h2>
          {sortedForecasts.map((f) => (
            <details key={f.regionId} open={f.regionId === (pickRegion?.id ?? sortedForecasts[0]?.regionId)}>
              <summary>
                <span className="level" style={{ background: dangerBg(f.dangerLevel), color: f.dangerLevel === 5 ? '#fff' : '#000' }}>{f.dangerLevel || '–'}</span>
                {f.regionName}
              </summary>
              <p>{f.summary}</p>
              {f.problems.map((pr, i) => (
                <div className="problem" key={i}>
                  <AspectRose aspects={pr.aspects} />
                  <div>
                    <b>{pr.label}</b>
                    <div>{bandText(pr.elevation)}</div>
                    <div className="muted">{[pr.trigger, pr.probability, pr.size].filter(Boolean).join(' · ')}</div>
                  </div>
                </div>
              ))}
            </details>
          ))}
        </section>


        <section>
          <h2><ObsIcon size={14} /> Observations, 7 days · {bundle.observations.length}</h2>
          <ul className="obs">
            {bundle.observations.slice(0, 30).map((o) => (
              <li key={o.id} onClick={() => setObs(o)}>
                <i className="dot" style={{ background: OBSERVATION_KINDS.find((k) => k.kind === o.kinds[0])?.color ?? '#777' }} />
                <b>{o.title}</b>{o.elevation ? ` · ${o.elevation} m` : ''}
                <div className="muted">{o.kinds.join(', ')} · {ago(o.time)} ago</div>
              </li>
            ))}
          </ul>
        </section>

        <OfflinePanel active={pack} onUse={setPack} />
        <DataPanel index={loaded.index} skip={skip} kept={loaded.kept} onChange={setSkip} />
      </aside>

      {route && card === 'route' && (
        <RouteCard route={route} profile={routeProfile} onChange={updateRoute} editing={editing} onEditing={setEditing}
          onDelete={() => { setRoutes(routes.filter((r) => r.id !== route.id)); setRouteId(undefined); setEditing(false); setRouteCursor(undefined); }}
          onClose={() => { setRouteId(undefined); setEditing(false); setRouteCursor(undefined); }}
          bundle={bundle} grid={grid} start={t} onCursor={setRouteCursor} />
      )}
      {pick && card === 'point' && (
        <PointCard onBack={route ? () => setCard('route') : undefined} bundle={bundle} grid={grid} point={pick} time={t} onTime={(x) => { setPlaying(false); setTime(x); }}
          windowH={windowH} forecasts={forecasts} demKey={pack?.manifest.id ?? 'online'} onClose={() => setPick(undefined)} />
      )}

      <TimeSlider range={range} time={t} onTime={setTime} playing={playing} onPlay={setPlaying}
        windowH={spec?.kind === 'amount' ? windowH : undefined} />

      <Legend
        field={field && scale && spec ? { id: field, scale, result, kind: spec.kind, windowH, renderer: rendererFor(field) } : undefined}
        overlays={layers}
        scales={analysisStyle}
        arrowsKind={wind?.kind}
        camera={liveCamera}
        basemapName={pack ? `Offline pack: ${pack.manifest.name}` : basemap(look.basemap).name}
        scaleSlot={setScaleSlot}
      />

      {obs && (
        <div className="panel modal" onClick={() => setObs(undefined)}>
          <h3>{obs.kinds.join(', ')} · {obs.title}</h3>
          <div className="muted">{new Date(obs.time).toLocaleString('en-GB')}{obs.elevation ? ` · ${obs.elevation} m` : ''}{obs.observer ? ` · ${obs.observer}` : ''}</div>
          <pre>{obs.summary}</pre>
          {obs.url && <a href={obs.url} target="_blank" rel="noreferrer">regObs ↗</a>}
        </div>
      )}
    </>
  );
}
