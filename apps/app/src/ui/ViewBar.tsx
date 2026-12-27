// The views at the top of the menu (docs/PLAN-one-menu.md): a tab each, `*` on one with unsaved changes, and under
// them what can be done with the picked one. Save held down turns autosave on or off on a touch screen; the ▾ has it for
// everyone, with the rest that is seldom needed.
import { Children, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  TbArrowBackUp,
  TbCheck,
  TbChevronDown,
  TbChevronLeft,
  TbChevronRight,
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
  const file = useRef<HTMLInputElement>(null);
  const auto = !!view?.autosave;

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
      <TabRow picked={view?.id}>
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
      </TabRow>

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
            <Button
              small
              icon={auto ? TbRefresh : TbDeviceFloppy}
              on={auto}
              // Not `disabled`: it can still be held.
              aria-disabled={!auto && !edited}
              className="save"
              label={auto ? 'Autosave: changes are saved to this view as you make them' : `Save to “${view.name}”`}
              {...hold}
            />
            {!auto && edited && (
              <>
                <Button
                  small
                  icon={TbPlus}
                  label="Save as a new view"
                  onClick={() => setNaming({ as: 'new', name: '' })}
                />
                <Button
                  small
                  icon={TbArrowBackUp}
                  label="Undo: back to the view as it was saved"
                  onClick={views.undo}
                />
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

/** The width of the fade at a side with more tabs (`.more-tabs` in ViewBar.css). */
const FADE = 44;

/**
 * The row of tabs: it scrolls sideways, by finger, wheel or the arrow that shows, over a fade, at a side with more.
 */
function TabRow({ picked, children }: { picked?: string; children: ReactNode }) {
  const tabs = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  // The picked tab in sight, also when it was picked before the menu opened.
  useEffect(() => {
    const row = tabs.current,
      on = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !on) return;
    const left = on.offsetLeft - row.offsetLeft;
    // Clear of the fades too (ViewBar.css); at the ends of the row there are none, and it can't scroll further.
    if (left < row.scrollLeft + FADE || left + on.offsetWidth > row.scrollLeft + row.clientWidth - FADE)
      row.scrollLeft = left - (row.clientWidth - on.offsetWidth) / 2;
  }, [picked]);

  useEffect(() => {
    const row = tabs.current!;
    const look = () => {
      const left = row.scrollLeft > 1,
        right = row.scrollLeft + row.clientWidth < row.scrollWidth - 1;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    // An ordinary wheel only goes up and down. React's own onWheel can't keep the menu from scrolling with it.
    const wheel = (e: WheelEvent) => {
      if (row.scrollWidth <= row.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      row.scrollLeft += e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
    };
    look();
    row.addEventListener('scroll', look, { passive: true });
    row.addEventListener('wheel', wheel, { passive: false });
    // The row's own width, and that of its tabs (a view added, renamed or edited).
    const size = new ResizeObserver(look);
    size.observe(row);
    for (const tab of row.children) size.observe(tab);
    return () => {
      row.removeEventListener('scroll', look);
      row.removeEventListener('wheel', wheel);
      size.disconnect();
    };
  }, [Children.count(children), picked]);

  const go = (dir: -1 | 1) =>
    tabs.current?.scrollBy({ left: dir * tabs.current.clientWidth * 0.7, behavior: 'smooth' });
  // The arrows are for the mouse: the keyboard and screen readers have the tabs themselves.
  const arrow = (side: 'left' | 'right') => (
    <Button
      icon={side === 'left' ? TbChevronLeft : TbChevronRight}
      label={`More views to the ${side}`}
      className={`more-tabs ${side} ${more[side] ? 'shown' : ''}`}
      tabIndex={-1}
      aria-hidden
      onClick={() => go(side === 'left' ? -1 : 1)}
    />
  );
  return (
    <div className="view-tabs-row">
      <div className="view-tabs" ref={tabs} role="group" aria-label="Views">
        {children}
      </div>
      {arrow('left')}
      {arrow('right')}
    </div>
  );
}
