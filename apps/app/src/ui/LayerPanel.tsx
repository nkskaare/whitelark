// The map's sections of the menu: the base map, with the way to its advanced controls (MapSettings), and, under the
// weather layers (App), the map features (terrain and the season's state: slope, aspect, danger, observations, regions)
// with what some of them have to choose.
import type { ReactNode } from 'react';
import { Button, Chip, Tile } from './Button';
import type { IconType } from 'react-icons';
import {
  TbAdjustmentsHorizontal,
  TbArrowNarrowUp,
  TbHeartFilled,
  TbLetterCase,
  TbMap,
  TbMountain,
  TbRoute,
  TbSatellite,
  TbSparkles,
  TbWind,
} from 'react-icons/tb';
import { BASEMAP_KINDS, basemap, namesFor, rockIn, type AvalancheProblem, type BBox } from '@whitelark/core';
import { TerrainFilterEditor } from './TerrainFilter';
import { offersRock } from '../map/vector/rock';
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

/** Topo or Satellite: in the menu, and in Settings → Maps. */
export function BaseMapTiles({
  state,
  onChange,
  packMode,
  children,
}: {
  state: ViewState;
  onChange: (s: Partial<ViewState>) => void;
  /** In pack mode the base map is the pack's own. */
  packMode: boolean;
  /** After them, in the same row. */
  children?: ReactNode;
}) {
  const { kind } = basemap(state.basemap);
  return (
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
      {children}
    </div>
  );
}

/** The base map: the first thing in the menu, under the views. */
export function BaseMapPanel({
  area,
  state,
  onChange,
  packMode,
  onAdvanced,
}: {
  area: BBox;
  state: ViewState;
  onChange: (s: Partial<ViewState>) => void;
  packMode: boolean;
  /** Opens Settings → Maps. */
  onAdvanced: () => void;
}) {
  const signs = basemap(state.basemap).kind === 'topo' || (state.names && !packMode && namesFor(area).length > 0);
  return (
    <Section id="basemap" title="Base map">
      <BaseMapTiles state={state} onChange={onChange} packMode={packMode}>
        {signs && <MapSigns />}
        <Chip className="advanced" title="Advanced map controls: maps, colour and opacity" onClick={onAdvanced}>
          <TbAdjustmentsHorizontal size={14} /> Advanced
        </Chip>
      </BaseMapTiles>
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
              label={`Names, heights and signs over the imagery\nFrom: ${nameMaps.map((p) => p.label).join(', ')}`}
              onClick={() => onChange({ names: !state.names })}
            />
          )}
          {rock.length > 0 && (
            <Button
              small
              icon={TbMountain}
              on={state.rock}
              label={`Rock (trial): based on laser-scanned terrain. Not a judgement of a slope\nHere: ${rock.map((r) => r.name).join(', ')}`}
              onClick={() => onChange({ rock: !state.rock })}
            />
          )}
        </div>
      </div>
    </Section>
  );
}

/** What some map features have to choose, under them: a section each, there while the feature is on. */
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
