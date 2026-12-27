// The views at the top of the menu (docs/PLAN-one-menu.md): a tab each, `*` on one with unsaved changes, and under
// them what can be done with the picked one. Save held down turns autosave on or off on a touch screen; the ▾ has it for
// everyone, with the rest that is seldom needed.
import { useEffect, useRef, useState } from 'react';
import {
  TbArrowBackUp,
  TbCheck,
  TbChevronDown,
  TbChevronUp,
  TbDeviceFloppy,
  TbFileExport,
  TbFileImport,
  TbMapPin,
  TbPencil,
  TbPlus,
  TbRefresh,
  TbRestore,
  TbTrash,
  TbX,
} from 'react-icons/tb';
import { exportViews, importViews } from '../views';
import type { Views } from '../useViews';
import { Button, Chip } from './Button';
import { useHold } from './useHold';
import './ViewBar.css';

export function ViewBar({ views }: { views: Views }) {
  const { all, view, edited } = views;
  const [naming, setNaming] = useState<{ as: 'new' | 'rename'; name: string }>();
  const [more, setMore] = useState(false);
  const [error, setError] = useState<string>();
  const tabs = useRef<HTMLDivElement>(null),
    file = useRef<HTMLInputElement>(null);
  const auto = !!view?.autosave;

  // The picked tab in sight, also when it was picked before the menu opened.
  useEffect(() => {
    const row = tabs.current,
      on = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !on) return;
    const left = on.offsetLeft - row.offsetLeft;
    if (left < row.scrollLeft || left + on.offsetWidth > row.scrollLeft + row.clientWidth)
      row.scrollLeft = left - (row.clientWidth - on.offsetWidth) / 2;
  }, [view?.id]);

  const hold = useHold(
    () => views.setAutosave(!auto),
    () => !auto && edited && views.save(),
  );
  const nameIt = () => {
    const name = naming?.name.trim();
    if (!name) return;
    if (naming!.as === 'new') views.saveAs(name);
    else views.rename(name);
    setNaming(undefined);
  };

  return (
    <div className="view-bar">
      <div className="view-tabs" ref={tabs} role="group" aria-label="Views">
        {all.map((v) => {
          const unsaved = views.unsaved(v.id);
          return (
            <Chip
              key={v.id}
              on={v.id === view?.id}
              className="view-tab"
              title={[
                `${v.name}: ${v.builtin ? 'a built-in view' : 'your view'}`,
                v.autosave && 'saves changes by itself',
                v.state.camera && 'goes to its own place on the map',
                unsaved && 'has unsaved changes',
              ]
                .filter(Boolean)
                .join('\n')}
              onClick={() => views.pick(v)}
            >
              {v.name}
              {unsaved && <span aria-label=", unsaved changes">*</span>}
            </Chip>
          );
        })}
        {!view && (
          <Chip className="view-tab" onClick={() => setNaming({ as: 'new', name: '' })}>
            <TbPlus size={13} /> New view
          </Chip>
        )}
      </div>

      {naming ? (
        <form
          className="view-row"
          onSubmit={(e) => {
            e.preventDefault();
            nameIt();
          }}
        >
          <input
            autoFocus
            value={naming.name}
            placeholder="View name"
            aria-label="View name"
            onChange={(e) => setNaming({ ...naming, name: e.target.value })}
            onKeyDown={(e) => e.key === 'Escape' && setNaming(undefined)}
          />
          <Button small icon={TbCheck} type="submit" label="Save the name" disabled={!naming.name.trim()} />
          <Button small icon={TbX} label="Cancel" onClick={() => setNaming(undefined)} />
        </form>
      ) : (
        view && (
          <div className="view-row">
            <Chip
              on={auto}
              // Not `disabled`: it can still be held.
              aria-disabled={!auto && !edited}
              className="save"
              title={auto ? 'Changes are saved to this view as you make them' : `Save the changes to “${view.name}”`}
              {...hold}
            >
              {auto ? <TbRefresh size={14} /> : <TbDeviceFloppy size={14} />} {auto ? 'Autosave' : 'Save'}
            </Chip>
            {!auto && edited && (
              <>
                <Chip onClick={() => setNaming({ as: 'new', name: '' })}>
                  <TbPlus size={14} /> Save as new
                </Chip>
                <Chip onClick={views.undo} title="Back to the view as it was saved">
                  <TbArrowBackUp size={14} /> Undo
                </Chip>
              </>
            )}
            <span className="gap" />
            <Button
              small
              icon={more ? TbChevronUp : TbChevronDown}
              label="More for this view"
              className="expand"
              aria-expanded={more}
              onClick={() => setMore(!more)}
            />
          </div>
        )
      )}

      {more && view && !naming && (
        <div className="view-more" role="group" aria-label={`More for ${view.name}`}>
          <Chip on={auto} onClick={() => views.setAutosave(!auto)} title="Save changes to this view as you make them">
            <TbRefresh size={14} /> Autosave
          </Chip>
          <Chip
            on={!!view.state.camera}
            onClick={() => views.setPlace(!view.state.camera)}
            title={
              view.state.camera
                ? 'Picking this view moves the map to its place. Turn off to stay where you are'
                : 'Move the map back to where it is now each time you pick this view'
            }
          >
            <TbMapPin size={14} /> Go to this place
          </Chip>
          {/* While there are edits it is in the row above. */}
          {(auto || !edited) && (
            <Chip onClick={() => setNaming({ as: 'new', name: '' })}>
              <TbPlus size={14} /> Save as new
            </Chip>
          )}
          {view.builtin ? (
            views.changed && (
              <Chip onClick={views.remove}>
                <TbRestore size={14} /> Reset to original
              </Chip>
            )
          ) : (
            <>
              <Chip onClick={() => setNaming({ as: 'rename', name: view.name })}>
                <TbPencil size={14} /> Rename
              </Chip>
              <Chip onClick={views.remove} title={`Delete “${view.name}”`}>
                <TbTrash size={14} /> Delete
              </Chip>
            </>
          )}
          <Chip disabled={!views.own.length} onClick={() => exportViews(views.own)} title="Your views, as a JSON file">
            <TbFileExport size={14} /> Export all
          </Chip>
          <Chip onClick={() => file.current?.click()} title="Views from a JSON file">
            <TbFileImport size={14} /> Import
          </Chip>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                setError(undefined);
                views.add(await importViews(f));
              } catch (err) {
                setError(`Import failed: ${err}`);
              }
            }}
          />
        </div>
      )}
      {error && <p className="hint">{error}</p>}
    </div>
  );
}
