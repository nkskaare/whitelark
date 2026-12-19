import { useEffect, useState } from 'react';
import { TbCloudDownload, TbDownload, TbMap, TbTrash, TbWorld } from 'react-icons/tb';
import {
  DETAIL_LEVELS,
  atDetail,
  detailHint,
  opfsPackStore as store,
  packBytes,
  type DetailId,
  type OpenPack,
  type PackManifest,
  type Progress,
} from './data/packStore';
import { Section } from './ui/Section';
import './OfflinePanel.css';

const mb = (b: number) => `${(b / 1e6).toFixed(0)} MB`;

export function OfflinePanel({ active, onUse }: { active?: OpenPack; onUse: (p?: OpenPack) => void }) {
  const [available, setAvailable] = useState<PackManifest[]>([]);
  const [installed, setInstalled] = useState<PackManifest[]>([]);
  const [progress, setProgress] = useState<Record<string, Progress>>({});
  const [error, setError] = useState<string>();
  const [quota, setQuota] = useState<string>();
  const [detail, setDetail] = useState<Record<string, DetailId>>({});

  const refresh = async () => {
    setInstalled(await store.installed());
    const est = await navigator.storage.estimate();
    setQuota(`${mb(est.usage ?? 0)} used of ${mb(est.quota ?? 0)} available`);
  };

  useEffect(() => {
    store.available().then(setAvailable, () => setAvailable([])); // offline: only installed packs are listed
    refresh();
  }, []);

  const all = [...installed, ...available.filter((a) => !installed.some((i) => i.id === a.id))];

  const install = async (m: PackManifest) => {
    setError(undefined);
    const level = DETAIL_LEVELS.find((l) => l.id === (detail[m.id] ?? 'standard'))!;
    try {
      await store.install(m, level, (p) => setProgress((s) => ({ ...s, [m.id]: p })));
    } catch (e) {
      setError(`Download failed: ${e}`);
    } finally {
      setProgress(({ [m.id]: _, ...rest }) => rest);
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
      {all.length === 0 && <p className="hint">No packs. Build one with pipeline/packs/build_pack.py.</p>}
      {all.map((m) => {
        const isInstalled = installed.some((i) => i.id === m.id);
        const isActive = active?.manifest.id === m.id;
        const p = progress[m.id];
        return (
          <div key={m.id} className="pack">
            <div>
              <b>{m.name}</b>{' '}
              {isInstalled && (
                <span className="muted">
                  {mb(packBytes(m))} · {DETAIL_LEVELS.find((l) => l.id === m.detail)?.label ?? 'full'} detail
                </span>
              )}
              {isActive && <span className="badge">in use</span>}
            </div>
            {p ? (
              <progress value={p.loaded} max={p.total} style={{ width: '100%' }} />
            ) : isInstalled ? (
              <div className="row">
                {isActive ? (
                  <button className="btn" onClick={() => onUse(undefined)}>
                    <TbWorld /> Online map
                  </button>
                ) : (
                  <button className="btn" onClick={async () => onUse(await store.open(m.id))}>
                    <TbMap /> Use offline
                  </button>
                )}
                <button
                  className="btn"
                  title="Delete"
                  onClick={async () => {
                    if (isActive) onUse(undefined);
                    await store.remove(m.id);
                    refresh();
                  }}
                >
                  <TbTrash />
                </button>
              </div>
            ) : (
              <>
                {DETAIL_LEVELS.map((l) => (
                  <label key={l.id} className="detail">
                    <input
                      type="radio"
                      name={`detail-${m.id}`}
                      checked={(detail[m.id] ?? 'standard') === l.id}
                      onChange={() => setDetail((s) => ({ ...s, [m.id]: l.id }))}
                    />
                    <b>{l.label}</b>{' '}
                    <span className="muted">
                      {mb(packBytes(atDetail(m, l)))} · {detailHint(m, l)}
                    </span>
                  </label>
                ))}
                <button className="btn" onClick={() => install(m)}>
                  <TbDownload /> Download
                </button>
              </>
            )}
          </div>
        );
      })}
      {error && (
        <p className="hint" style={{ color: '#b91c1c' }}>
          {error}
        </p>
      )}
      {quota && <p className="hint">Storage: {quota}</p>}
    </Section>
  );
}
