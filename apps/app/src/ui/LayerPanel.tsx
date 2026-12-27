// The map's sections of the menu: the base map, map features (terrain and the season's state: slope, aspect, danger,
// observations, regions) and, apart and folded, opacity per layer and the base map's colour. Weather layers, which move
// with the time slider, are above them (App).
import { Button, Chip, Tile } from './Button';
import type { IconType } from 'react-icons';
import {
  TbArrowNarrowUp,
  TbBrightnessHalf,
  TbColorFilter,
  TbMap,
  TbMountain,
  TbPalette,
  TbPhoto,
  TbSatellite,
  TbSnowflake,
  TbSparkles,
  TbWind,
} from 'react-icons/tb';
import {
  BASEMAP_KINDS,
  basemap,
  basemapsFor,
  namesFor,
  rockIn,
  type AvalancheProblem,
  type BBox,
  type BasemapKind,
} from '@whitelark/core';
import { TerrainFilterEditor } from './TerrainFilter';
import { offersRock } from '../map/vector/rock';
import type { LayerOpacity } from '../map/MapView';
import type { WindStyle } from '../map/wind';
import type { ViewState } from '../views';
import { MAP_FEATURES, OVERLAY_SYMBOLS, isAvalancheFeature } from './symbols';
import { MapSigns } from './MapSigns';
import { RouteKinds } from './RouteKinds';
import { Section } from './Section';
import './LayerPanel.css';

const KIND_ICON: Record<BasemapKind, IconType> = {
  topo: TbMap,
  grey: TbMap,
  winter: TbSnowflake,
  satellite: TbSatellite,
};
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

export function LayerPanel({
  area,
  state,
  onChange,
  packMode,
  sharing,
  forecast,
}: {
  area: BBox;
  /** The forecast at the map centre (avalanche insight on): the terrain filter's "From the forecast". */
  forecast?: { region: string; problems: AvalancheProblem[] };
  state: ViewState;
  onChange: (s: Partial<ViewState>) => void;
  /** In pack mode the base map is the pack's own. */
  packMode: boolean;
  /** Users share routes here. */
  sharing: boolean;
}) {
  const { layers } = state;
  // Names over imagery: offered only where one of our own maps has them.
  const nameMaps = basemap(state.basemap).kind === 'satellite' ? namesFor(area) : [],
    rock = offersRock(basemap(state.basemap)) ? rockIn(area) : [],
    namesOn = nameMaps.length > 0 && state.names && !packMode;
  return (
    <>
      <Section id="basemap" title="Base map">
        {(() => {
          // The kind first (Topo, Grey, Winter, Satellite: those with a map here), then that kind's maps by source. The
          // map in use stays listed when the view moves off its country.
          const maps = basemapsFor(area),
            current = basemap(state.basemap);
          const kinds = BASEMAP_KINDS.filter((k) => k.id === current.kind || maps.some((p) => p.kind === k.id));
          // Auto (a stack) first, then the national maps, then the ones for everywhere.
          const rank = (p: typeof current) =>
            p.under && !p.tiles ? 0 : p.coverage.some((c) => c.west <= -179) ? 2 : 1;
          const sources = maps.filter((p) => p.kind === current.kind).sort((a, b) => rank(a) - rank(b));
          if (!sources.includes(current)) sources.unshift(current);
          return (
            <div title={packMode ? 'Offline pack in use: base map from the pack' : undefined}>
              <div className="ibar basemaps">
                {kinds.map((k) => {
                  const Icon = KIND_ICON[k.id],
                    on = current.kind === k.id;
                  return (
                    <Tile
                      key={k.id}
                      className={k.id}
                      on={on}
                      disabled={packMode}
                      title={k.note}
                      onClick={() => !on && onChange({ basemap: maps.find((p) => p.kind === k.id)!.id })}
                    >
                      <Icon size={18} />
                      <span>{k.name}</span>
                    </Tile>
                  );
                })}
                {(['topo', 'grey'].includes(current.kind) || namesOn) && <MapSigns />}
              </div>
              {sources.length > 1 && (
                <div className="chips" role="group" aria-label="Map source">
                  {sources.map((p) => (
                    <Chip
                      key={p.id}
                      on={p.id === current.id}
                      disabled={packMode}
                      title={[p.name, p.note, p.attribution].filter(Boolean).join('\n')}
                      onClick={() => onChange({ basemap: p.id })}
                    >
                      {p.label}
                    </Chip>
                  ))}
                </div>
              )}
              {(nameMaps.length > 0 || rock.length > 0) && (
                <div className="chips">
                  {nameMaps.length > 0 && (
                    <Chip
                      on={state.names}
                      disabled={packMode}
                      title={`Names, heights and signs over the imagery\nHere from: ${nameMaps.map((p) => p.label).join(', ')}`}
                      onClick={() => onChange({ names: !state.names })}
                    >
                      Names and signs
                    </Chip>
                  )}
                  {rock.length > 0 && (
                    <Chip
                      on={state.rock}
                      disabled={packMode}
                      title={`Rock faces, ridges and gullies in the Swiss manner, worked out from laser-scanned terrain: not a surveyed rock drawing, and not a judgement of a slope. From zoom 13\nHere: ${rock.map((r) => r.name).join(', ')}`}
                      onClick={() => onChange({ rock: !state.rock })}
                    >
                      Drawn rock (trial)
                    </Chip>
                  )}
                </div>
              )}
            </div>
          );
        })()}
      </Section>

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
          </div>

          {layers.routes && (
            <RouteKinds
              kinds={state.routeKinds}
              season={state.routeSeason}
              shared={sharing ? state.sharedRoutes : undefined}
              onChange={onChange}
              packMode={packMode}
            />
          )}

          {layers.filter && (
            <>
              <h3 className="menu-h">Terrain filter</h3>
              <TerrainFilterEditor
                rules={state.terrainFilter}
                onChange={(terrainFilter) => onChange({ terrainFilter })}
                forecast={forecast}
                mix={state.filterMix}
                onMix={(filterMix) => onChange({ filterMix })}
              />
            </>
          )}
        </div>
      </Section>
    </>
  );
}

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
        <button
          className="btn small"
          onClick={() => onChange({ opacity: { ...opacity, brightness: 1, saturation: 0 } })}
        >
          Reset base map colour
        </button>
      </div>
    </Section>
  );
}
