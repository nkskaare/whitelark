// Customise: theme, which layer buttons stay on the rail, and the colour scales.
import { TbPalette, TbPinned, TbSunMoon } from 'react-icons/tb';
import { THEMES, type ThemeId } from '../themes';
import type { RailItem } from '../rail';
import { ScaleEditor } from './ScaleEditor';
import { FIELD_SYMBOLS, MAP_FEATURES, OVERLAY_SYMBOLS, type OverlayId, type WeatherLayerId } from './symbols';
import { Section } from './Section';


export function Customise({ theme, onTheme, rail, onRail }: {
  theme: ThemeId;
  onTheme: (t: ThemeId) => void;
  rail: RailItem[];
  onRail: (r: RailItem[]) => void;
}) {
  const pin = (item: RailItem) => onRail(rail.includes(item) ? rail.filter((x) => x !== item) : [...rail, item]);
  const pinButton = (item: RailItem, Icon: React.ComponentType, label: string) => (
    <button key={item} className={`ib small ${rail.includes(item) ? 'on' : ''}`} aria-pressed={rail.includes(item)}
      title={`${label}: ${rail.includes(item) ? 'on the rail' : 'not on the rail'}`} onClick={() => pin(item)}><Icon /></button>
  );
  return (
    <>
      <Section id="theme" title={<><TbSunMoon size={14} /> Theme</>}>
        <div className="themes">
          {THEMES.map((t) => (
            <button key={t.id} className={`tile theme ${theme === t.id ? 'on' : ''}`} title={t.note} aria-pressed={theme === t.id} onClick={() => onTheme(t.id)}>
              <i className="swatch2" style={{ background: t.bg, color: t.fg, borderColor: t.fg }}>Aa</i>
              <span>{t.name}</span>
            </button>
          ))}
        </div>
      </Section>
      <Section id="rail" title={<><TbPinned size={14} /> On the rail</>}>
        <p className="hint">These stay at hand when the panel is folded away.</p>
        <div className="ibar">
          <span className="group">Weather</span>
          {(Object.keys(FIELD_SYMBOLS) as WeatherLayerId[]).map((id) => pinButton(`field:${id}`, FIELD_SYMBOLS[id].icon, FIELD_SYMBOLS[id].label))}
          {pinButton('overlay:arrows', OVERLAY_SYMBOLS.arrows.icon, OVERLAY_SYMBOLS.arrows.label)}
        </div>
        <div className="ibar" style={{ marginTop: 6 }}>
          <span className="group">Map</span>
          {MAP_FEATURES.map((id: OverlayId) => pinButton(`overlay:${id}`, OVERLAY_SYMBOLS[id].icon, OVERLAY_SYMBOLS[id].label))}
        </div>
      </Section>
      <Section id="scales" title={<><TbPalette size={14} /> Colour scales</>}>
        <p className="hint">Absolute: a colour means the same amount on every map, legend and graph.</p>
        <ScaleEditor />
      </Section>
    </>
  );
}
