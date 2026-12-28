// Offline areas (docs/PLAN-packs.md, decision H): the packs on this device, and a new one made from a box drawn on
// the map. The panel shows what the box gets before anything is downloaded: the maps and their credits, the weather
// model, the size at each detail level against the limit, and what part of the box will be blank. The device builds
// the pack (data/packBuild.ts); a stopped build continues where it ended.
import { useEffect, useMemo, useRef, useState } from 'react';
import { TbCloudDownload, TbMap, TbPlayerStop, TbPlus, TbRefresh, TbTrash, TbWorld, TbX } from 'react-icons/tb';
import {
  COUNTRIES,
  PACK_MAX_BYTES,
  basemap as basemapOf,
  packSets,
  planPack,
  sourceInfo,
  type BBox,
  type PackDetail,
  type PackPlan,
} from '@whitelark/core';
import { buildBoxPack, unfinishedBuilds, type BoxPackRequest, type BuildStage } from './data/packBuild';
import { opfsPackStore as store, packBytes, packOutdated, type OpenPack, type PackManifest } from './data/packStore';
import { updatePackWeather } from './data/packWeather';
import { requestFailed } from './log/log';
import { mapHandle } from './map/handle';
import { isMissing } from './map/tileFetch';
import { Button, Chip } from './ui/Button';
import { InfoTip } from './ui/InfoTip';
import { Section } from './ui/Section';
import { Segmented } from './ui/Segmented';
import './OfflinePanel.css';

/** Sizes in MiB, as the limit is set (PACK_MAX_BYTES: 250). */
const mb = (b: number) => `${b < 10 * 2 ** 20 ? (b / 2 ** 20).toFixed(1) : (b / 2 ** 20).toFixed(0)} MB`;
const pct = (x: number) => `${Math.max(1, Math.round(x * 100))} %`;
const AUTO = 'auto';

const DETAILS: { id: PackDetail; label: string; hint: string }[] = [
  { id: 'overview', label: 'Overview', hint: 'Map to about 1:70 000' },
  { id: 'standard', label: 'Standard', hint: 'Map to about 1:35 000' },
  { id: 'detailed', label: 'Detailed', hint: 'Map to about 1:17 000' },
];
const detailLabel = (id?: string) => DETAILS.find((d) => d.id === id)?.label;

const countryName = (id: string) => COUNTRIES.find((c) => c.id === id)?.name ?? 'other countries';

const day = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/**
 * The part of the map in sight (beside the side panel or above it, above the time slider), made a little smaller so every handle
 * of the box can be reached; the map's view when the map can't be asked.
 */
function startBox(v: BBox | undefined): BBox | undefined {
  const m = mapHandle();
  if (!m) {
    if (!v) return undefined;
    const dx = (v.east - v.west) * 0.15,
      dy = (v.north - v.south) * 0.15;
    return { west: v.west + dx, east: v.east - dx, south: v.south + dy, north: v.north - dy };
  }
  const c = m.getContainer().getBoundingClientRect();
  const dock = document.querySelector('aside.dock.left.open')?.getBoundingClientRect();
  let { left, right, top, bottom } = c;
  if (dock && dock.height > c.height / 2 && dock.right < right - 200) left = Math.max(left, dock.right);
  else if (dock && dock.top > top + 200) bottom = Math.min(bottom, dock.top);
  const footer = document.querySelector('footer.panel.footer')?.getBoundingClientRect(); // the time slider
  if (footer && footer.top > top + 200) bottom = Math.min(bottom, footer.top);
  const mx = (right - left) * 0.15,
    my = (bottom - top) * 0.15;
  const a = m.unproject([left + mx - c.left, top + my - c.top]),
    b = m.unproject([right - mx - c.left, bottom - my - c.top]);
  return {
    west: Math.min(a.lng, b.lng),
    east: Math.max(a.lng, b.lng),
    south: Math.min(a.lat, b.lat),
    north: Math.max(a.lat, b.lat),
  };
}

type Building = { request: BoxPackRequest; stage: BuildStage; loaded: number; total: number };

export function OfflinePanel({
  active,
  onUse,
  view,
  basemap,
  models,
  box,
  onBox,
}: {
  active?: OpenPack;
  onUse: (p?: OpenPack) => void;
  /** The map's view: a new box starts as it. */
  view?: BBox;
  /** The map shown (a basemap id): the pack keeps its tiles as it draws them. */
  basemap: string;
  /** The weather models built (from the conditions manifest). */
  models: string[];
  /** The new pack's box, drawn on the map while set. */
  box?: BBox;
  onBox: (b?: BBox) => void;
}) {
  const [installed, setInstalled] = useState<PackManifest[]>([]);
  const [unfinished, setUnfinished] = useState<BoxPackRequest[]>([]);
  const [error, setError] = useState<string>();
  const [quota, setQuota] = useState<string>();
  const [detail, setDetail] = useState<PackDetail>('standard');
  const [model, setModel] = useState(AUTO);
  const [name, setName] = useState('');
  const [building, setBuilding] = useState<Building>();
  const [updating, setUpdating] = useState<string>();
  const stop = useRef<AbortController>(undefined);

  const refresh = async () => {
    setInstalled(await store.installed());
    setUnfinished(await unfinishedBuilds().catch(() => []));
    const est = await navigator.storage.estimate();
    setQuota(`${mb(est.usage ?? 0)} used of ${mb(est.quota ?? 0)} available`);
  };
  useEffect(() => {
    refresh();
  }, []);

  // Our own tile sets that aren't there (a self-hosted stack without them): the maps under them go in instead.
  const [missing, setMissing] = useState('');
  useEffect(() => {
    let stale = false;
    const sets = box ? packSets(basemapOf(basemap), box) : [];
    Promise.all(sets.map(async (d) => ((await isMissing(d)) ? [d.tiles.tileset] : []))).then((all) => {
      if (!stale) setMissing(all.flat().join());
    });
    return () => void (stale = true);
  }, [box, basemap]);

  // What the box gets at each detail level; counting stops past the limit, so a huge box costs no more than a big one.
  const plans = useMemo(() => {
    if (!box) return undefined;
    const out = {} as Record<PackDetail, PackPlan>,
      gone = missing.split(',');
    for (const d of DETAILS)
      out[d.id] = planPack(box, {
        basemap,
        detail: d.id,
        model: model === AUTO ? undefined : model,
        stopPastLimit: true,
        missing: (s) => gone.includes(s.tileset),
      });
    return out;
  }, [box, basemap, model, missing]);
  const plan = plans?.[detail];
  // Maps we draw ourselves are kept whole: with no other in the box, the levels are the same.
  const oneDetail = !!plans && DETAILS.every((d) => plans[d.id].fits && plans[d.id].bytes === plans.overview.bytes);

  const build = async (request: BoxPackRequest) => {
    setError(undefined);
    const ac = new AbortController();
    stop.current = ac;
    setBuilding({ request, stage: 'terrain', loaded: 0, total: 1 });
    try {
      await buildBoxPack(request, (p) => setBuilding({ request, ...p }), ac.signal);
      onBox(undefined);
      setName('');
    } catch (e) {
      requestFailed('offline map did not download', { err: e }, ac.signal);
      if (!ac.signal.aborted) setError(`Download failed: ${e}. Continue it later from where it stopped.`);
    } finally {
      setBuilding(undefined);
      refresh();
    }
  };

  const newRequest = (): BoxPackRequest => {
    const n = name.trim() || `Offline area ${installed.length + 1}`;
    return {
      id: `${
        n
          .toLowerCase()
          .normalize('NFD')
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 30) || 'area'
      }-${Date.now().toString(36)}`,
      name: n,
      box: box!,
      basemap,
      detail,
      model: model === AUTO ? undefined : model,
    };
  };

  const update = async (m: PackManifest) => {
    setUpdating(m.id);
    setError(undefined);
    try {
      await updatePackWeather(m, () => {}, new AbortController().signal);
      if (active?.manifest.id === m.id) onUse(await store.open(m.id)); // the pack mode reads the new run
    } catch (e) {
      requestFailed('weather for an offline map did not download', { err: e });
      setError(`Weather update failed: ${e}`);
    } finally {
      setUpdating(undefined);
      refresh();
    }
  };

  return (
    <Section
      id="offline"
      title={
        <>
          <TbCloudDownload size={14} /> Offline areas
        </>
      }
    >
      {installed.length === 0 && !box && !building && (
        <p className="hint">
          No offline areas on this device. Make one: draw a box, and the device downloads its map and forecast.
        </p>
      )}

      {installed.map((m) => {
        const isActive = active?.manifest.id === m.id;
        return (
          <div key={m.id} className="pack">
            <div>
              <b>{m.name}</b>{' '}
              <span className="muted">
                {mb(packBytes(m) + (m.weather?.bytes ?? 0))}
                {m.detail ? ` · ${detailLabel(m.detail)}` : ''}
              </span>
              {isActive && <span className="badge">in use</span>}
            </div>
            {m.weather && (
              <div className="muted">
                {sourceInfo(m.weather.model)?.name ?? m.weather.model} forecast to {day(m.weather.until)}
              </div>
            )}
            {packOutdated(m) && <div className="warn">Its map has changed since. Make the area again.</div>}
            <div className="row">
              {isActive ? (
                <Chip onClick={() => onUse(undefined)}>
                  <TbWorld /> Online map
                </Chip>
              ) : (
                <Chip onClick={async () => onUse(await store.open(m.id))}>
                  <TbMap /> Use offline
                </Chip>
              )}
              {m.weather && (
                <Chip
                  disabled={!!updating}
                  title="Download the latest forecast run for this area"
                  onClick={() => update(m)}
                >
                  <TbRefresh /> {updating === m.id ? 'Updating…' : 'Update weather'}
                </Chip>
              )}
              <Button
                icon={TbTrash}
                small
                label={`Delete ${m.name}`}
                onClick={async () => {
                  if (isActive) onUse(undefined);
                  await store.remove(m.id);
                  refresh();
                }}
              />
            </div>
          </div>
        );
      })}

      {unfinished
        .filter((r) => r.id !== building?.request.id)
        .map((r) => (
          <div key={r.id} className="pack">
            <div>
              <b>{r.name}</b> <span className="muted">· stopped part way</span>
            </div>
            <div className="row">
              <Chip disabled={!!building} onClick={() => build(r)}>
                <TbCloudDownload /> Continue
              </Chip>
              <Button
                icon={TbTrash}
                small
                label={`Delete ${r.name}`}
                onClick={async () => {
                  await store.remove(r.id);
                  refresh();
                }}
              />
            </div>
          </div>
        ))}

      {building && (
        <div className="pack">
          <div>
            <b>{building.request.name}</b>{' '}
            <span className="muted">
              · {building.stage} {building.loaded} of {building.total}
            </span>
          </div>
          <div className="row">
            <progress value={building.loaded} max={building.total} />
            <Button icon={TbPlayerStop} small label="Stop (continue later)" onClick={() => stop.current?.abort()} />
          </div>
        </div>
      )}

      {!box && !building && (
        <Chip
          onClick={() => {
            const b = startBox(view);
            if (b) onBox(b);
          }}
        >
          <TbPlus /> New offline area
        </Chip>
      )}

      {box && plan && plans && !building && (
        <div className="pack new">
          <div className="row">
            <b>New offline area</b>
            <InfoTip>
              Drag the corners of the box on the map to change it, and its middle to move it. The device downloads the
              map as you see it, the terrain, and the latest forecast for the box. Nothing outside the box works
              offline.
            </InfoTip>
            <Button icon={TbX} small label="Cancel" onClick={() => onBox(undefined)} />
          </div>
          <input
            type="text"
            value={name}
            placeholder={`Offline area ${installed.length + 1}`}
            aria-label="Name"
            onChange={(e) => setName(e.target.value)}
          />
          {!oneDetail && (
            <Segmented
              label="Detail"
              value={detail}
              onPick={(d) => d && setDetail(d)}
              items={DETAILS.map((d) => ({
                id: d.id,
                content: (
                  <span className="detail">
                    {d.label}
                    <span className="muted">{plans[d.id].fits ? mb(plans[d.id].bytes) : 'too big'}</span>
                  </span>
                ),
                title: `${d.hint}: ${plans[d.id].fits ? mb(plans[d.id].bytes) : `over ${mb(PACK_MAX_BYTES)}`}`,
                na: !plans[d.id].fits,
              }))}
            />
          )}
          <label className="row">
            <span className="muted">Forecast</span>
            <select value={model} onChange={(e) => setModel(e.target.value)} aria-label="Forecast model">
              <option value={AUTO}>Auto · {sourceInfo(plan.weather.model)?.name ?? plan.weather.model}</option>
              {models.map((id) => (
                <option key={id} value={id}>
                  {sourceInfo(id)?.name ?? id}
                </option>
              ))}
            </select>
          </label>
          <div className="muted">
            {plan.map.credits.map((c) => c.replace(/^Map: /, '')).join(', ') || 'No map'} · {plan.terrain.credit}
          </div>
          {plan.map.blank > 0.005 && (
            <div className="warn">
              No offline map for {pct(plan.map.blank)} of the box ({plan.map.blankIn.map(countryName).join(', ')}):
              blank there.
            </div>
          )}
          {plan.weather.blank > 0.005 && (
            <div className="warn">
              {sourceInfo(plan.weather.model)?.name ?? plan.weather.model} has no forecast for {pct(plan.weather.blank)}{' '}
              of the box: blank there.
            </div>
          )}
          {plan.fits ? (
            <Chip on onClick={() => build(newRequest())}>
              <TbCloudDownload /> Download {mb(plan.bytes)}
            </Chip>
          ) : (
            <div className="warn">
              Over the limit of {mb(PACK_MAX_BYTES)} an area: make the box smaller, or pick less detail.
            </div>
          )}
        </div>
      )}

      {error && <p className="hint error">{error}</p>}
      {quota && <p className="hint">Storage: {quota}</p>}
    </Section>
  );
}
