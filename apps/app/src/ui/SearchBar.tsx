// The search field (docs/PLAN-search.md): place names from each country's live API through our Worker, and typed
// coordinates. Opened from the magnifier at the top of the right rail, or with / and Ctrl/⌘ K. Picking a result is
// the same as tapping that spot on the map (App: the map goes there and the point card opens).
//
// The list: a coordinate first when the text is one, then the places, ranked in core (`rankPlaces`: match, kind,
// distance from the map's centre). Countries answer one by one, each within a few tenths of a second: the list is
// ranked again as each one comes in.
import { useQueries } from '@tanstack/react-query';
import {
  PLACE_KIND_NAMES,
  COUNTRIES as COUNTRY_SHAPES,
  formatLatLon,
  parseCoordinate,
  rankPlaces,
  sourceInfo,
  type BBox,
  type LatLon,
  type PlaceHit,
  type PlaceKind,
} from '@whitelark/core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { IconType } from 'react-icons';
import {
  TbArrowsHorizontal,
  TbBuilding,
  TbBuildingCommunity,
  TbBuildingCottage,
  TbChevronsDown,
  TbClock,
  TbHome,
  TbMap2,
  TbMapPin,
  TbMountain,
  TbRipple,
  TbSearch,
  TbSnowflake,
  TbTriangles,
  TbWaveSine,
  TbWorldLatitude,
  TbX,
} from 'react-icons/tb';
import {
  SearchFailed,
  addRecent,
  clearRecent,
  loadRecent,
  searchKey,
  searchQuery,
  searchRegions,
  type Recent,
} from '../data/search';
import { Button, Chip } from './Button';
import './SearchBar.css';

const KIND_ICON: Record<PlaceKind, IconType> = {
  peak: TbMountain,
  ridge: TbTriangles,
  pass: TbArrowsHorizontal,
  glacier: TbSnowflake,
  valley: TbChevronsDown,
  area: TbMap2,
  lake: TbRipple,
  river: TbWaveSine,
  hut: TbBuildingCottage,
  farm: TbHome,
  village: TbBuildingCommunity,
  town: TbBuilding,
  transport: TbMapPin,
  other: TbMapPin,
};

/** How close the map comes for each kind: a peak or a hut close up, an area from further out. */
export const PICK_ZOOM: Record<PlaceKind | 'coordinate', number> = {
  peak: 13,
  ridge: 13,
  pass: 13,
  hut: 14,
  farm: 14,
  transport: 14,
  other: 13,
  coordinate: 14,
  glacier: 12,
  lake: 12,
  village: 12,
  valley: 11,
  river: 11,
  town: 11,
  area: 10,
};

/** What the app does with a pick: where, and how close. */
export type SearchPick = { at: LatLon; zoom: number };

/** After this pause in typing the countries are asked. */
const DEBOUNCE_MS = 250;
const MIN_LETTERS = 2;
const SHOWN = 30;

const REGION_NAME = Object.fromEntries(COUNTRY_SHAPES.map((c) => [c.id, c.name]));
const placeCountries = searchRegions().map((id) => REGION_NAME[id]);
const COUNTRIES =
  placeCountries.length > 1
    ? `${placeCountries.slice(0, -1).join(', ')} or ${placeCountries.at(-1)}`
    : (placeCountries[0] ?? '');

const distance = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${Math.round(m / 1000)} km`);

type Row = {
  id: string;
  icon: IconType;
  name: ReactNode;
  /** The kind in our words, then the source's word, the place and the distance. */
  detail: string;
  pick: SearchPick;
  recent: Recent;
};

function placeRow(h: PlaceHit): Row {
  const p = h.place,
    m = h.match;
  // The matched letters bold; an alternative spelling that matched first, the main name after it.
  const mark = (s: string) =>
    m.to > m.from && m.spelling === s ? (
      <>
        {s.slice(0, m.from)}
        <b>{s.slice(m.from, m.to)}</b>
        {s.slice(m.to)}
      </>
    ) : (
      s
    );
  const name = m.alt ? (
    <>
      {mark(m.spelling)} <span className="search-alt">({p.name})</span>
    </>
  ) : (
    mark(p.name)
  );
  const kind = PLACE_KIND_NAMES[p.kind],
    own = p.sourceKind && p.sourceKind !== kind ? ` (${p.sourceKind})` : '';
  return {
    id: p.id,
    icon: KIND_ICON[p.kind],
    name,
    detail: [
      kind + own,
      p.context,
      p.heightM !== undefined ? `${Math.round(p.heightM)} m` : undefined,
      h.distanceM !== undefined ? distance(h.distanceM) : undefined,
    ]
      .filter(Boolean)
      .join(' · '),
    pick: { at: p.at, zoom: PICK_ZOOM[p.kind] },
    recent: { id: p.id, name: p.name, at: p.at, kind: p.kind, sourceKind: p.sourceKind, context: p.context },
  };
}

function coordinateRow(at: LatLon): Row {
  const name = formatLatLon(at);
  return {
    id: `coordinate:${at.lat},${at.lon}`,
    icon: TbWorldLatitude,
    name,
    detail: 'Coordinate',
    pick: { at, zoom: PICK_ZOOM.coordinate },
    recent: { id: `coordinate:${at.lat},${at.lon}`, name, at },
  };
}

function recentRow(r: Recent): Row {
  const kind = r.kind ? PLACE_KIND_NAMES[r.kind] : 'Coordinate';
  return {
    id: r.id,
    icon: r.kind ? KIND_ICON[r.kind] : TbWorldLatitude,
    name: r.name,
    detail: [kind + (r.sourceKind && r.sourceKind !== kind ? ` (${r.sourceKind})` : ''), r.context]
      .filter(Boolean)
      .join(' · '),
    pick: { at: r.at, zoom: r.kind ? PICK_ZOOM[r.kind] : PICK_ZOOM.coordinate },
    recent: r,
  };
}

export function SearchBar({
  where,
  offline,
  onPick,
  onClose,
}: {
  /** The map's centre and view now, for ranking by distance. */
  where: () => { near: LatLon; view: BBox };
  /** Offline or in pack mode: no place names, only coordinates and recent picks. */
  offline: boolean;
  onPick: (p: SearchPick) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [asked, setAsked] = useState('');
  const [active, setActive] = useState(0);
  const [recent, setRecent] = useState(loadRecent);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    const t = setTimeout(() => setAsked(searchKey(text)), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [text]);

  // Where the map was when this text was asked: the order doesn't jump while the map moves under the list.
  const at = useMemo(() => where(), [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  const regions = useMemo(() => searchRegions(at.near), [at]);
  // A coordinate is never a place name: no need to ask.
  const asking = !offline && asked.length >= MIN_LETTERS && !parseCoordinate(asked);
  const answers = useQueries({
    queries: regions.map((r) => ({ ...searchQuery(r, asked), enabled: asking })),
  });

  const coordinate = useMemo(() => parseCoordinate(text), [text]);
  const ranked = useMemo(
    () =>
      asking
        ? rankPlaces(
            asked,
            answers.map((a) => a.data ?? []),
            at.near,
            at.view,
          )
        : [],
    // A new array each render from useQueries: what changes is each answer's data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [asking, asked, at, ...answers.map((a) => a.data)],
  );

  const places = ranked.slice(0, SHOWN);

  const typed = searchKey(text);
  const rows: Row[] =
    typed.length < MIN_LETTERS && !coordinate
      ? recent.map(recentRow)
      : [...(coordinate ? [coordinateRow(coordinate)] : []), ...places.map(placeRow)];
  const showingRecent = typed.length < MIN_LETTERS && !coordinate;
  useEffect(() => setActive(0), [typed, showingRecent]);

  const pending = asking && answers.some((a) => a.isFetching);
  const failed = asking
    ? regions.flatMap((r, i) => {
        const e = answers[i].error;
        return e
          ? [`${REGION_NAME[r]}'s names ${e instanceof SearchFailed && e.busy ? 'are busy' : 'did not load'}`]
          : [];
      })
    : [];
  const sources = [...new Set(places.map((h) => h.place.source))]
    .map((id) => sourceInfo(id)?.attribution)
    .filter(Boolean);

  const pick = (r: Row) => {
    setRecent(addRecent(r.recent));
    onPick(r.pick);
  };
  const move = (by: number) => {
    if (!rows.length) return;
    const i = (active + by + rows.length) % rows.length;
    setActive(i);
    list.current?.querySelectorAll('[role="option"]')[i]?.scrollIntoView({ block: 'nearest' });
  };

  const note = (() => {
    if (showingRecent) return recent.length ? undefined : 'Type a place name, or a coordinate (61.6364, 8.3125).';
    if (offline) return 'Place names need a connection. Coordinates still work.';
    if (coordinate) return undefined;
    if (typed !== asked || pending) return rows.length ? undefined : 'Searching …';
    if (!rows.length && !failed.length) return `No places named “${text.trim()}” in ${COUNTRIES}.`;
    return undefined;
  })();

  return (
    <div className="search-bar panel" role="search">
      <div className="search-field">
        <TbSearch aria-hidden="true" />
        <input
          ref={input}
          type="search"
          enterKeyHint="search"
          role="combobox"
          aria-expanded={rows.length > 0}
          aria-controls="search-results"
          aria-activedescendant={rows[active] ? `search-row-${active}` : undefined}
          aria-label="Search places"
          placeholder="Search places or coordinates"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') move(1);
            else if (e.key === 'ArrowUp') move(-1);
            else if (e.key === 'Enter' && rows[active]) pick(rows[active]);
            else if (e.key === 'Escape') {
              if (text) setText('');
              else onClose();
            } else return;
            e.preventDefault();
            e.stopPropagation();
          }}
        />
        <Button
          icon={TbX}
          small
          label={text ? 'Clear' : 'Close search (Esc)'}
          onClick={() => (text ? (setText(''), input.current?.focus()) : onClose())}
        />
      </div>
      {showingRecent && recent.length > 0 && (
        <div className="search-head">
          <TbClock aria-hidden="true" /> Recent
          <Chip
            title="Forget the recent picks on this device"
            onClick={() => {
              clearRecent();
              setRecent([]);
            }}
          >
            Clear
          </Chip>
        </div>
      )}
      {rows.length > 0 && (
        <div className="search-results" id="search-results" role="listbox" aria-label="Results" ref={list}>
          {rows.map((r, i) => (
            <button
              type="button"
              key={r.id}
              id={`search-row-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'active' : ''}
              onPointerEnter={() => setActive(i)}
              onClick={() => pick(r)}
            >
              <r.icon aria-hidden="true" />
              <span>
                <span className="search-name">{r.name}</span>
                <span className="search-detail">{r.detail}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {(note || failed.length > 0 || pending) && (
        <p className="search-note">
          {note}
          {failed.map((f) => (
            <span key={f}>{f}.</span>
          ))}
          {!note && pending && <span>Searching more …</span>}
        </p>
      )}
      {sources.length > 0 && <p className="search-credit">Names: {sources.join(', ')}</p>}
    </div>
  );
}
