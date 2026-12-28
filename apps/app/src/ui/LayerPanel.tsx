// The map's sections of the menu: the base map, map features (terrain and the season's state: slope, aspect, danger,
// observations, regions) and, apart and folded, opacity per layer and the base map's colour. Weather layers, which move
// with the time slider, are between the two (App).
import { Button, ButtonGroup, Chip, Tile } from './Button';
import type { IconType } from 'react-icons';
import {
  TbArrowNarrowUp,
  TbBrightnessHalf,
  TbColorFilter,
  TbHeartFilled,
  TbLetterCase,
  TbMap,
  TbMountain,
  TbPalette,
  TbPhoto,
  TbRoute,
  TbSatellite,
  TbSparkles,
  TbWind,
} from 'react-icons/tb';
import { BASEMAP_KINDS, basemap, namesFor, rockIn, type AvalancheProblem, type BBox } from '@whitelark/core';
import { TerrainFilterEditor } from './TerrainFilter';
import { offersRock } from '../map/vector/rock';
import type { LayerOpacity } from '../map/MapView';
import type { WindStyle } from '../map/wind';
import type { ViewState } from '../views';
import { MAP_FEATURES, OVERLAY_SYMBOLS, isAvalancheFeature } from './symbols';
import { RouteKinds, RouteKindsInfo } from './RouteKinds';
import { MapSigns } from './MapSigns';
import { Section } from './Section';
import './LayerPanel.css';

const KIND_ICON = { topo: TbMap, satellite: TbSatellite };
export const WIND_STYLES: { id: WindStyle; icon: IconType; label: string }[] = [
  { id: 'arrows', icon: TbArrowNarrowUp, label: 'Arrows: where the wind blows, longer = stronger' },
  { id: 'barbs', icon: TbWind, label: 'Barbs: where the wind comes from; feathers = knots (half 5, full 10, flag 50)' },
  { id: 'particles', icon: TbSparkles, label: 'Particles: they drift with the wind, faster = stronger' },
];

type Slider = {
  key: keyof LayerOpacity;
  icon: IconType;
  label: string;
  min: number;
  max: number;
  enabled?: (s: ViewState, pack: boolean) => boolean;
};
const SLIDERS: Slider[] = [
  { key: 'base', icon: TbPhoto, label: 'Base map', min: 0, max: 1 },
  { key: 'brightness', icon: TbBrightnessHalf, label: 'Base map brightness', min: 0.3, max: 1 },
  { key: 'saturation', icon: TbColorFilter, label: 'Base map colour (left: grey)', min: -1, max: 0.5 },
  {
    key: 'hillshade',
    icon: TbMountain,
    label: 'Relief shading',
    min: 0,
    max: 1,
    enabled: (s, pack) => pack || basemap(s.basemap).hillshade,
  },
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

/** The base map: the first thing in the menu, under the views. */
export function BaseMapPanel({
  area,
  state,
  onChange,
  packMode,
}: {
  area: BBox;
  state: ViewState;
  onChange: (s: Partial<ViewState>) => void;
  /** In pack mode the base map is the pack's own. */
  packMode: boolean;
}) {
  const { kind } = basemap(state.basemap),
    signs = kind === 'topo' || (state.names && !packMode && namesFor(area).length > 0);
  return (
    <Section id="basemap" title="Base map">
      <div className="ibar basemaps" title={packMode ? 'Offline pack in use: base map from the pack' : undefined}>
        {BASEMAP_KINDS.map((k) => {
          const Icon = KIND_ICON[k.id];
          return (
            <Tile
              key={k.id}
              className={k.id}
              on={kind === k.id}
              disabled={packMode}
              title={k.note}
              onClick={() => onChange({ basemap: k.id })}
            >
              <Icon size={18} />
              <span>{k.name}</span>
            </Tile>
          );
        })}
        {signs && <MapSigns />}
      </div>
    </Section>
  );
}

export function FeaturesPanel({
  area,
  state,
  onChange,
  packMode,
}: {
  area: BBox;
  state: ViewState;
  onChange: (s: Partial<ViewState>) => void;
  packMode: boolean;
}) {
  const { layers } = state,
    map = basemap(state.basemap);
  // Only where there is something to show: names over imagery from the maps we draw ourselves, and drawn rock (a trial).
  const nameMaps = !packMode && map.kind === 'satellite' ? namesFor(area) : [],
    rock = !packMode && offersRock(map) ? rockIn(area) : [];
  return (
    <Section id="features" title="Map features">
      <div className="map-layers">
        <div className="ibar">
          {MAP_FEATURES.filter((id) => state.avalanche || !isAvalancheFeature(id)).map((id) => {
            const { icon: Icon, label } = OVERLAY_SYMBOLS[id];
            const on = layers[id];
            return (
              <Button
                small
                icon={Icon}
                on={on}
                key={id}
                label={label}
                onClick={() => onChange({ layers: { ...layers, [id]: !on } })}
              />
            );
          })}
          {nameMaps.length > 0 && (
            <Button
              small
              icon={TbLetterCase}
              on={state.names}
              label={`Names, heights and signs over the imagery\nHere from: ${nameMaps.map((p) => p.label).join(', ')}`}
              onClick={() => onChange({ names: !state.names })}
            />
          )}
          {rock.length > 0 && (
            <Button
              small
              icon={TbMountain}
              on={state.rock}
              label={`Drawn rock (trial): rock faces, ridges and gullies in the Swiss manner, worked out from laser-scanned terrain: not a surveyed rock drawing, and not a judgement of a slope. From zoom 13\nHere: ${rock.map((r) => r.name).join(', ')}`}
              onClick={() => onChange({ rock: !state.rock })}
            />
          )}
        </div>
      </div>
    </Section>
  );
}

/** What some map features have to choose, under the weather layers: a section each, there while the feature is on. */
export function FeatureChoices({
  state,
  onChange,
  packMode,
  onRoutes,
  shared,
  hearts,
  forecast,
}: {
  state: ViewState;
  onChange: (s: Partial<ViewState>) => void;
  packMode: boolean;
  /** Opens the routes menu. */
  onRoutes: () => void;
  /** Users share routes on this server. */
  shared: boolean;
  /** How many routes the user gave a heart; undefined when signed out. */
  hearts?: number;
  /** The forecast at the map centre (avalanche insight on): the terrain filter's "From the forecast". */
  forecast?: { region: string; problems: AvalancheProblem[] };
}) {
  const { layers } = state;
  return (
    <>
      {layers.routes && (
        <Section id="routes" title="Routes" info={<RouteKindsInfo shared={shared} />}>
          <div className="map-layers">
            <RouteKinds
              kinds={state.routeKinds}
              months={state.routeMonths}
              shared={shared ? state.sharedRoutes : undefined}
              onChange={onChange}
              packMode={packMode}
            />
            <div className="chips">
              <Chip onClick={onRoutes}>
                <TbRoute size={14} /> My routes
              </Chip>
              {hearts !== undefined && (
                <Chip
                  on={state.heartedRoutes}
                  title={
                    state.heartedRoutes ? 'Only routes you gave a heart are shown' : 'Show only routes you gave a heart'
                  }
                  onClick={() => onChange({ heartedRoutes: !state.heartedRoutes })}
                >
                  <TbHeartFilled size={14} /> Hearted
                </Chip>
              )}
            </div>
            {hearts === 0 && state.heartedRoutes && (
              <p className="hint">Give a route a heart on its card to see it here.</p>
            )}
          </div>
        </Section>
      )}
      {layers.filter && (
        <Section id="terrain-filter" title="Terrain filter" extra={state.terrainFilter.length || undefined}>
          <div className="map-layers">
            <TerrainFilterEditor
              rules={state.terrainFilter}
              onChange={(terrainFilter) => onChange({ terrainFilter })}
              forecast={forecast}
              mix={state.filterMix}
              onMix={(filterMix) => onChange({ filterMix })}
            />
          </div>
        </Section>
      )}
    </>
  );
}

/** The base map's colour in one tap; the sliders under them go in between. */
const MAP_COLOURS = [
  { name: 'Colour', saturation: 0, note: 'The base map in its own colours' },
  { name: 'Muted', saturation: -0.5, note: 'Paler colours: the layers stand out more' },
  { name: 'Grey', saturation: -1, note: 'No colour: the weather colours stand out most' },
];

/** Opacity per layer, and the base map's colour. */
export function LookPanel({
  state,
  onChange,
  packMode,
}: {
  state: ViewState;
  onChange: (s: Partial<ViewState>) => void;
  packMode: boolean;
}) {
  const { opacity } = state;
  return (
    <Section id="look" title="Opacity and colour" defaultClosed>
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
      <div className="layers">
        {SLIDERS.filter((r) => state.avalanche || !isAvalancheFeature(r.key)).map((r) => {
          const Icon = r.icon;
          const on = r.enabled ? r.enabled(state, packMode) : true;
          const v = opacity[r.key];
          return (
            <label key={r.key} className="layer" title={r.label}>
              <Icon size={16} />
              <span className="name">{r.label}</span>
              <input
                type="range"
                min={r.min}
                max={r.max}
                step={0.05}
                value={v}
                disabled={!on}
                aria-label={r.label}
                onChange={(e) => onChange({ opacity: { ...opacity, [r.key]: +e.target.value } })}
              />
            </label>
          );
        })}
      </div>
    </Section>
  );
}
