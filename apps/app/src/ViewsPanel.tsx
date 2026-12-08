// Saved map + layer combinations: built-ins and the user's own. Apply with one tap; save, delete, export, import.
import { useRef, useState } from 'react';
import { TbBookmark, TbCheck, TbDeviceFloppy, TbFileExport, TbFileImport, TbPlus, TbTrash, TbX } from 'react-icons/tb';
import { BUILTIN_VIEWS, exportViews, importViews, sameLook, type SavedView, type ViewState } from './views';
import { Section } from './ui/Section';

export function ViewsPanel({ state, views, onViews, onApply, current }: {
  state: ViewState;
  views: SavedView[];
  onViews: (v: SavedView[]) => void;
  onApply: (v: SavedView) => void;
  /** Reads the live camera when saving. */
  current: () => ViewState;
}) {
  const [naming, setNaming] = useState<string>();
  const [error, setError] = useState<string>();
  const [selectedId, setSelectedId] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
  const all = [...BUILTIN_VIEWS, ...views];
  // The last view picked or saved stays selected while you adjust it, so it can be updated.
  const selected = all.find((v) => v.id === selectedId) ?? all.find((v) => sameLook(v.state, state));
  const edited = selected && !sameLook(selected.state, state);

  const save = () => {
    const name = naming?.trim();
    if (!name) return;
    const id = crypto.randomUUID();
    onViews([...views, { id, name, state: current() }]);
    setSelectedId(id);
    setNaming(undefined);
  };

  return (
    <Section id="views" title={<><TbBookmark size={14} /> Views</>}>
      <div className="chips">
        {all.map((v) => (
          <button key={v.id} className={`chip ${selected?.id === v.id ? (edited ? 'edited' : 'on') : ''}`}
            onClick={() => { setSelectedId(v.id); onApply(v); }}
            title={v.builtin ? 'Built-in view' : v.state.camera ? 'Your view, with its place on the map' : 'Your view'}>
            {v.name}{selected?.id === v.id && edited && ' •'}
          </button>
        ))}
        {naming === undefined
          ? <button className="ib small" title="Save the current map and layers as a view" onClick={() => setNaming('')}><TbPlus /></button>
          : (
            <form className="row name" onSubmit={(e) => { e.preventDefault(); save(); }}>
              <input autoFocus value={naming} placeholder="View name" onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setNaming(undefined)} />
              <button className="ib small" type="submit" title="Save view, with the current place on the map" disabled={!naming.trim()}><TbCheck /></button>
              <button className="ib small" type="button" title="Cancel" onClick={() => setNaming(undefined)}><TbX /></button>
            </form>
          )}
      </div>
      <div className="row">
        {selected && !selected.builtin && (
          <>
            <button className="btn" title="Update this view with the current map, layers and place"
              onClick={() => onViews(views.map((v) => (v.id === selected.id ? { ...v, state: current() } : v)))}>
              <TbDeviceFloppy /> Update
            </button>
            <button className="btn" title={`Delete “${selected.name}”`} onClick={() => onViews(views.filter((v) => v.id !== selected.id))}>
              <TbTrash />
            </button>
          </>
        )}
        <span style={{ flex: 1 }} />
        <button className="ib small" title="Export your views (JSON)" disabled={!views.length} onClick={() => exportViews(views)}><TbFileExport /></button>
        <button className="ib small" title="Import views (JSON)" onClick={() => file.current?.click()}><TbFileImport /></button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            setError(undefined);
            onViews([...views, ...(await importViews(f))]);
          } catch (err) {
            setError(`Import failed: ${err}`);
          }
        }} />
      </div>
      {error && <p className="hint">{error}</p>}
    </Section>
  );
}
