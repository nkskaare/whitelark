// Settings → Maps, the advanced map controls (docs/PLAN-map-controls.md): which map each country has, the base map's
// colours, and the opacity of it and of each layer. All of it is part of the view. The map stays in sight while it is
// open (Settings.css).
import type { IconType } from 'react-icons';
import { TbBrightnessHalf, TbColorFilter, TbMountain, TbPalette, TbPhoto } from 'react-icons/tb';
import { basemap, preferred, type BasemapProvider } from '@whitelark/core';
import type { LayerOpacity } from '../map/MapView';
import { MAP_LOOKS } from '../map/vector/looks';
import type { ViewState } from '../views';
import { Button, ButtonGroup } from './Button';
import { BaseMapTiles } from './LayerPanel';
import { Segmented } from './Segmented';
import { isAvalancheFeature, OVERLAY_SYMBOLS } from './symbols';
import './MapSettings.css';

export type MapSettingsProps = {
  state: ViewState;
  onChange: (s: Partial<ViewState>) => void;
  /** In pack mode the base map is the pack's own. */
  packMode: boolean;
  /** The night theme is on: the map has its Night look, whatever the view says. */
  night: boolean;
};

type Slider = {
  key: keyof LayerOpacity;
  icon: IconType;
  label: string;
  min: number;
  max: number;
  enabled?: (s: ViewState, pack: boolean) => boolean;
};
/** The base map's look. */
const COLOURS: Slider[] = [
  { key: 'brightness', icon: TbBrightnessHalf, label: 'Brightness', min: 0.3, max: 1 },
  { key: 'saturation', icon: TbColorFilter, label: 'Colour (left: grey)', min: -1, max: 0.5 },
  {
    key: 'hillshade',
    icon: TbMountain,
    label: 'Relief shading',
    min: 0,
    max: 1,
    enabled: (s, pack) => pack || basemap(s.basemap).hillshade,
  },
];
/** How strongly the map and each layer on it show. */
const OPACITIES: Slider[] = [
  { key: 'base', icon: TbPhoto, label: 'Base map', min: 0, max: 1 },
  { key: 'weather', icon: TbPalette, label: 'Weather layer', min: 0, max: 1, enabled: (s) => !!s.field },
  { key: 'slope', ...OVERLAY_SYMBOLS.slope, min: 0, max: 1, enabled: (s) => s.layers.slope },
  { key: 'aspect', ...OVERLAY_SYMBOLS.aspect, min: 0, max: 1, enabled: (s) => s.layers.aspect },
  {
    key: 'danger',
    ...OVERLAY_SYMBOLS.danger,
    label: 'Avalanche danger',
    min: 0,
    max: 1,
    enabled: (s) => s.layers.danger,
  },
  {
    key: 'filter',
    ...OVERLAY_SYMBOLS.filter,
    label: 'Terrain filter',
    min: 0,
    max: 1,
    enabled: (s) => s.layers.filter,
  },
];

/** Which to show where a country has both. */
const KINDS_OF_MAP = [
  { id: 'vector' as const, content: 'Vector', title: 'Sharp at every zoom, and can change look' },
  { id: 'paper' as const, content: 'Paper', title: "The mapping agencies' own maps, where there are any" },
];

/** The base map's colour in one tap; the sliders under them go in between. */
const MAP_COLOURS = [
  { name: 'Colour', saturation: 0, note: 'The base map in its own colours' },
  { name: 'Muted', saturation: -0.5, note: 'Paler colours: the layers stand out more' },
  { name: 'Grey', saturation: -1, note: 'No colour: the weather colours stand out most' },
];

export function MapSettings(p: MapSettingsProps) {
  const { state, onChange, packMode, night } = p,
    { opacity } = state,
    topo = packMode || state.basemap === 'topo';
  return (
    <>
      <BaseMapTiles {...p} />
      <p className="hint">Changes here are part of the view.</p>
      {topo && !packMode && (
        <>
          <h4>Kind of map</h4>
          <Segmented
            label="Kind of map"
            items={KINDS_OF_MAP}
            value={state.paperMaps ? 'paper' : 'vector'}
            onPick={(id) => onChange({ paperMaps: id === 'paper' })}
          />
        </>
      )}
      {topo && (
        <>
          <h4>Look</h4>
          <Segmented
            label="Look"
            items={MAP_LOOKS.map((l) => ({ id: l.id, content: l.name, title: l.note }))}
            value={night ? 'night' : state.mapLook}
            onPick={(id) => id && onChange({ mapLook: id })}
          />
          {night && <p className="hint">The Night theme shows the map in Night.</p>}
          {!night && (state.mapLook === 'winter' || state.mapLook === 'contrast') && (
            <p className="hint">Shows on vector maps only.</p>
          )}
        </>
      )}
      <h4>Base map colour</h4>
      <ButtonGroup className="fill" label="Base map colour">
        {MAP_COLOURS.map((c) => (
          <Button
            key={c.name}
            label={c.note}
            on={opacity.saturation === c.saturation && opacity.brightness === 1}
            onClick={() => onChange({ opacity: { ...opacity, brightness: 1, saturation: c.saturation } })}
          >
            {c.name}
          </Button>
        ))}
      </ButtonGroup>
      <Sliders {...p} rows={COLOURS} />
      <h4>Opacity</h4>
      <Sliders {...p} rows={OPACITIES} />
      {!packMode && <MapsUsed id={preferred(state.basemap, state.paperMaps)} />}
    </>
  );
}

/** Of a country's maps, those that show: a vector map drawn at every zoom keeps the others out. */
const shownOf = (maps: BasemapProvider[], id: string) => {
  const [top] = maps,
    whole =
      top.tiles &&
      'vector' in top.tiles &&
      (!top.tiles.drawnTo || basemap(id).under?.some((u) => u.id === top.id && u.everyZoom));
  return (whole ? [top] : maps).map((m) => m.label);
};

/** The maps the picked one is put together from: each country's own, the top one first, and the one for everywhere else. */
function MapsUsed({ id }: { id: string }) {
  const byCountry = new Map<string, BasemapProvider[]>();
  for (const u of [...(basemap(id).under ?? [])].reverse()) {
    const m = basemap(u.id),
      country = m.map?.outline?.name ?? 'Elsewhere';
    byCountry.set(country, [...(byCountry.get(country) ?? []), m]);
  }
  return (
    <>
      <h4>Maps by country</h4>
      <dl className="maps-used">
        {[...byCountry].map(([country, maps]) => (
          <div key={country} title={maps.map((m) => `${m.label}: ${m.note}`).join('\n')}>
            <dt>{country}</dt>
            <dd>{shownOf(maps, id).join(', ')}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

function Sliders({ rows, state, onChange, packMode }: MapSettingsProps & { rows: Slider[] }) {
  const { opacity } = state;
  return (
    <div className="layers">
      {rows
        .filter((r) => state.avalanche || !isAvalancheFeature(r.key))
        .map((r) => {
          const Icon = r.icon;
          return (
            <label key={r.key} className="layer" title={r.label}>
              <Icon size={16} />
              <span className="name">{r.label}</span>
              <input
                type="range"
                min={r.min}
                max={r.max}
                step={0.05}
                value={opacity[r.key]}
                disabled={r.enabled && !r.enabled(state, packMode)}
                aria-label={r.label}
                onChange={(e) => onChange({ opacity: { ...opacity, [r.key]: +e.target.value } })}
              />
            </label>
          );
        })}
    </div>
  );
}
