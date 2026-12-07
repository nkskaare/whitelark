// Base map picker and overlay list: on/off and opacity per layer.
import type { IconType } from 'react-icons';
import { TbMap, TbMountain, TbPalette, TbPhoto, TbSatellite } from 'react-icons/tb';
import { basemap, basemapsFor, type BBox, type BasemapKind } from '@snowy/core';
import type { LayerOpacity } from '../map/MapView';
import type { ViewState } from '../views';
import { OVERLAY_SYMBOLS, type OverlayId } from './symbols';

const KIND_ICON: Record<BasemapKind, IconType> = { topo: TbMap, grey: TbMap, satellite: TbSatellite };

type Row = { id: OverlayId | 'weather' | 'base' | 'hillshade'; icon: IconType; label: string; opacity?: keyof LayerOpacity; toggle?: OverlayId };

const ROWS: Row[] = [
  { id: 'base', icon: TbPhoto, label: 'Base map', opacity: 'base' },
  { id: 'hillshade', icon: TbMountain, label: 'Relief shading', opacity: 'hillshade' },
  { id: 'weather', icon: TbPalette, label: 'Weather colours', opacity: 'weather' },
  { id: 'slope', ...OVERLAY_SYMBOLS.slope, toggle: 'slope', opacity: 'slope' },
  { id: 'danger', ...OVERLAY_SYMBOLS.danger, label: 'Avalanche danger', toggle: 'danger', opacity: 'danger' },
  ...(['arrows', 'observations', 'regions', 'terrain3d'] as const).map((k): Row => ({ id: k, ...OVERLAY_SYMBOLS[k], toggle: k })),
];

export function LayerPanel({ area, state, onChange, packMode }: {
  area: BBox;
  state: ViewState;
  onChange: (s: Partial<ViewState>) => void;
  /** In pack mode the base map is the pack's own. */
  packMode: boolean;
}) {
  const { layers, opacity } = state;
  return (
    <>
      <div className="ibar basemaps" title={packMode ? 'Offline pack in use: base map from the pack' : undefined}>
        {basemapsFor(area).map((p) => {
          const Icon = KIND_ICON[p.kind];
          const on = state.basemap === p.id;
          return (
            <button key={p.id} className={`tile ${on ? 'on' : ''} ${p.kind}`} disabled={packMode} aria-pressed={on}
              title={[p.name, p.note, p.attribution].filter(Boolean).join('\n')} onClick={() => onChange({ basemap: p.id })}>
              <Icon size={18} /><span>{p.name}</span>
            </button>
          );
        })}
      </div>
      <div className="layers">
        {ROWS.map((r) => {
          const Icon = r.icon;
          // Imagery has its own light and shadow: our relief shading is off there (pack maps always have it).
          const on = r.toggle ? layers[r.toggle] : r.id === 'hillshade' ? packMode || basemap(state.basemap).hillshade : true;
          return (
            <div key={r.id} className="layer">
              {r.toggle
                ? <button className={`ib small ${on ? 'on' : ''}`} title={r.label} aria-pressed={on}
                    onClick={() => onChange({ layers: { ...layers, [r.toggle!]: !on } })}><Icon /></button>
                : <span className="ib small static" title={r.label}><Icon /></span>}
              <span className="name">{r.label}</span>
              {r.opacity && (
                <input type="range" min={0} max={1} step={0.05} value={opacity[r.opacity]} disabled={!on}
                  aria-label={`${r.label} opacity`} title={`${Math.round(opacity[r.opacity] * 100)} %`}
                  onChange={(e) => onChange({ opacity: { ...opacity, [r.opacity!]: +e.target.value } })} />
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
