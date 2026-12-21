// What the small signs mean on the maps we draw ourselves (map/vector/signs.ts), behind an "i".
import { SIGNS } from '../map/vector/signs';
import { InfoTip } from './InfoTip';
import './MapSigns.css';

export function MapSigns() {
  return (
    <InfoTip label="Signs on the map">
      <b>Signs on our own maps</b>
      <ul className="map-signs">
        {Object.entries(SIGNS).map(([kind, { label, color, path }]) => (
          <li key={kind}>
            <svg viewBox="0 0 18 18" width={16} height={16} aria-hidden>
              <path d={path} fill={color} fillRule="evenodd" stroke="#ffffff" strokeWidth={3} paintOrder="stroke" />
            </svg>
            {label}
          </li>
        ))}
        <li>
          <svg viewBox="0 0 18 18" width={16} height={16} aria-hidden>
            <rect width={18} height={18} fill="#ffffff" />
            <path d="M2 6 H11 M7 12 H16" stroke="#4a2f27" strokeWidth={2} />
          </svg>
          Avalanche or rockfall barrier
        </li>
      </ul>
      Each country's map has the ones its data has. Zoom in to see them all.
    </InfoTip>
  );
}
