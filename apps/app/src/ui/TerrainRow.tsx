// The ground at a place, the same on every card (point, station): elevation, slope angle in the slope colours, and
// the way the slope faces. Fixed facts, read from the elevation tiles.
import type { ReactNode } from 'react';
import { TbAngle, TbMountain } from 'react-icons/tb';
import { aspectSector, rgbaCss, scaleColor, type TerrainCell } from '@snowy/core';
import { AspectRose } from './AspectRose';
import { useScales } from '../scales';

const fmtM = (m: number) => `${Math.round(m).toLocaleString('nb-NO')} m`;

/**
 * `terrain`: undefined while loading, null where there is none. `elevation`, if given, is shown instead of the
 * tiles' height (a station's own surveyed height), with its title saying so.
 */
export function TerrainRow({ terrain, elevation, elevationTitle = 'Elevation', lead }: {
  terrain: TerrainCell | null | undefined;
  elevation?: number;
  elevationTitle?: string;
  /** An item before the height (the point card's weather symbol). */
  lead?: ReactNode;
}) {
  const S = useScales();
  const z = elevation ?? terrain?.elevation;
  return (
    <div className="terrain">
      {lead}
      <div title={elevationTitle}><TbMountain size={18} /><b>{z != null && Number.isFinite(z) ? fmtM(z) : terrain === null ? '–' : '…'}</b></div>
      <div title="Slope angle (10 m)">
        <TbAngle size={18} />
        <span className="swatch" style={{ background: terrain ? rgbaCss(scaleColor(S.slope, terrain.slopeDeg)) : undefined }} />
        <b>{terrain ? `${Math.round(terrain.slopeDeg)}°` : '–'}</b>
      </div>
      <div title="Aspect: the way the slope faces">
        {terrain && terrain.slopeDeg >= 5
          ? <><AspectRose aspects={[aspectSector(terrain.aspectDeg)]} size={30} /><b>{aspectSector(terrain.aspectDeg)}</b></>
          : <span className="muted">flat</span>}
      </div>
    </div>
  );
}
