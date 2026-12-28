// Settings: everything about how the app looks and works, out of the way of the map. A dialog with tabs:
// appearance (theme, how wind is drawn), maps (the advanced map controls), the full legend (every layer and symbol explained, colours editable),
// the rail, hotkeys, and release notes. Open from the gear on the rail, or with ",".
import { setPerfOpen } from '../perf/open';
import { Button, Chip, Tile } from './Button';
import { Segmented } from './Segmented';
import { useEffect, useState, type ReactNode } from 'react';
import type { IconType } from 'react-icons';
import {
  TbBook2,
  TbChevronDown,
  TbHelp,
  TbCpu,
  TbChevronRight,
  TbDatabase,
  TbKeyboard,
  TbMap,
  TbNews,
  TbAlertTriangle,
  TbBrandGithub,
  TbPalette,
  TbPinned,
  TbRestore,
  TbUser,
  TbX,
} from 'react-icons/tb';
import { AccountSettings } from '../account/AccountSettings';
import { checkAccount, useAccount } from '../account/store';
import { MAPS, SOURCES, TERRAINS, type LibraryRoute, type Scale, type ScaleId } from '@whitelark/core';
import { rendererFor } from '../map/fieldRenderers';
import type { WindStyle } from '../map/wind';
import type { RailItem } from '../rail';
import { searchCountries } from '../data/search';
import { autoSunModel, setPrefs, usePrefs, type MapDetailPref, type SunModelPref } from '../prefs';
import { COMMIT, markNotesSeen, RELEASES, SOURCE_URL, VERSION } from '../releaseNotes';
import { isEdited, resetScale, useScales } from '../scales';
import { THEMES, type ThemeId } from '../themes';
import { HOTKEYS } from './hotkeys';
import { FEATURE_INFO, SCALE_USERS, WEATHER_INFO } from './layerInfo';
import { WIND_STYLES } from './LayerPanel';
import { AspectKey, LegendNow, RadarKey, ScaleKey, SunKey, ThresholdKey, type LegendProps } from './Legend';
import { MapSettings, type MapSettingsProps } from './MapSettings';
import { ScaleEditor } from './ScaleEditor';
import { DiagnosticsSettings } from './Diagnostics';
import { DisclaimerSettings } from './Disclaimer';
import {
  FIELD_SYMBOLS,
  isGridField,
  MAP_FEATURES,
  OBSERVATION_KINDS,
  OVERLAY_SYMBOLS,
  type WeatherLayerId,
} from './symbols';
import './Settings.css';

export type SettingsTab =
  | 'help'
  | 'account'
  | 'appearance'
  | 'maps'
  | 'legend'
  | 'rail'
  | 'advanced'
  | 'hotkeys'
  | 'sources'
  | 'notes'
  | 'disclaimer';

const TABS: { id: SettingsTab; icon: IconType; label: string }[] = [
  { id: 'help', icon: TbHelp, label: 'Help' },
  { id: 'account', icon: TbUser, label: 'Account' },
  { id: 'appearance', icon: TbPalette, label: 'Appearance' },
  { id: 'maps', icon: TbMap, label: 'Maps' },
  { id: 'legend', icon: TbBook2, label: 'Legend and colours' },
  { id: 'rail', icon: TbPinned, label: 'Rail' },
  { id: 'advanced', icon: TbCpu, label: 'Advanced' },
  { id: 'hotkeys', icon: TbKeyboard, label: 'Hotkeys' },
  { id: 'sources', icon: TbDatabase, label: 'Data sources' },
  { id: 'notes', icon: TbNews, label: 'Release notes' },
  { id: 'disclaimer', icon: TbAlertTriangle, label: 'Disclaimer' },
];

export function Settings(p: {
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
  onClose: () => void;
  theme: ThemeId;
  onTheme: (t: ThemeId) => void;
  windStyle: WindStyle;
  onWindStyle: (w: WindStyle) => void;
  wind3d: boolean;
  onWind3d: (on: boolean) => void;
  avalanche: boolean;
  onAvalanche: (on: boolean) => void;
  history: boolean;
  onHistory: (on: boolean) => void;
  rail: RailItem[];
  onRail: (r: RailItem[]) => void;
  /** No network, or an offline pack open: nothing is asked. */
  offline: boolean;
  /** Opens a shared route on the map. */
  onRoute: (r: LibraryRoute) => void;
  onPerson: (id: string) => void;
  /** The view's map, for the advanced map controls. */
  map: MapSettingsProps;
  /** What is on the map now, for Help. */
  legend?: LegendProps;
}) {
  useEffect(() => {
    if (p.tab === 'notes') markNotesSeen();
  }, [p.tab]);
  const account = useAccount();
  useEffect(() => {
    if (!p.offline) void checkAccount();
  }, [p.offline]);
  // Hidden where the server has no accounts, as the wind model is.
  const tabs = TABS.filter((t) => t.id !== 'account' || account.served || account.email);
  return (
    <div
      className={`settings-backdrop ${p.tab === 'maps' ? 'see-map' : ''}`}
      onPointerDown={(e) => e.target === e.currentTarget && p.onClose()}
    >
      <div className="panel settings" role="dialog" aria-label="Settings">
        <nav className="settings-nav" aria-label="Settings sections">
          <h2>Settings</h2>
          {tabs.map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              className={p.tab === id ? 'on' : ''}
              aria-current={p.tab === id}
              title={label}
              onClick={() => p.onTab(id)}
            >
              <Icon size={16} />
              <span>{label}</span>
            </button>
          ))}
          {/* Phone: the tabs as one row of icons, a sliding control (press and slide along it to pick), like the
              weather layers. The list above is for a computer; CSS shows one or the other. */}
          <Segmented
            className="icons settings-tabs"
            label="Settings sections"
            value={p.tab}
            onPick={(id) => id && p.onTab(id)}
            items={tabs.map(({ id, icon: Icon, label }) => ({ id, content: <Icon />, title: label }))}
          />
        </nav>
        <div className="settings-body">
          <header>
            <h3>{TABS.find((t) => t.id === p.tab)!.label}</h3>
            <Button small icon={TbX} label="Close (Esc)" onClick={p.onClose} />
          </header>
          {p.tab === 'help' && <Help legend={p.legend} onTab={p.onTab} />}
          {p.tab === 'account' && <AccountSettings offline={p.offline} onRoute={p.onRoute} onPerson={p.onPerson} />}
          {p.tab === 'appearance' && <Appearance {...p} />}
          {p.tab === 'maps' && <MapSettings {...p.map} />}
          {p.tab === 'legend' && <FullLegend />}
          {p.tab === 'rail' && <Rail rail={p.rail} onRail={p.onRail} />}
          {p.tab === 'advanced' && <Advanced onClose={p.onClose} />}
          {p.tab === 'hotkeys' && <Hotkeys />}
          {p.tab === 'sources' && <Sources />}
          {p.tab === 'notes' && <Notes />}
          {p.tab === 'disclaimer' && <DisclaimerSettings />}
        </div>
      </div>
    </div>
  );
}

/**
 * Help: the explanations, gathered in one place so the screen can stay free of them (docs/PLAN-phone-sheet.md). A
 * start: what is on the map now, how to read the graphs, and the way to the rest. More moves in over time.
 */
function Help({ legend, onTab }: { legend?: LegendProps; onTab: (t: SettingsTab) => void }) {
  return (
    <div className="help">
      <h4>On the map now</h4>
      {legend ? <LegendNow {...legend} /> : <p className="hint">Nothing to explain yet.</p>}

      <h4>Graphs</h4>
      <p>
        Tap the map, a station or a route: its card and graphs open (in the bottom sheet on a phone). The graphs span
        the time track: on the left the days behind now (daily values: the day's range, maximum or total), narrower the
        older they are, on the right the forecast hour by hour. Each row is one quantity, marked by its symbol at the
        left edge. Tap or drag a graph to move the time. Tap the time under the track (N on a keyboard) to go back to
        now.
      </p>
      <ul>
        <li>
          <b>Temperature</b>: the day's range, then the hourly forecast; other models in grey; blue below 0 °C.
        </li>
        <li>
          <b>Wind</b>: arrows show where it blows; bars the day's strongest, then hourly speed with gusts dotted.
        </li>
        <li>
          <b>Snow and rain</b>: per hour, so equal areas hold equal amounts; numbers are cm of snow per day.
        </li>
        <li>
          <b>Snow depth</b> from the snow model, and the <b>freezing level</b> against the point's height.
        </li>
      </ul>

      <h4>More</h4>
      <div className="chips">
        <Chip onClick={() => onTab('legend')}>Every layer explained, and its colours</Chip>
        <Chip onClick={() => onTab('hotkeys')}>Hotkeys</Chip>
        <Chip onClick={() => onTab('disclaimer')}>Disclaimer</Chip>
      </div>
    </div>
  );
}

/** A device preference, not saved with views: search is about this device's user, not a trip. */
function SearchSwitch() {
  const prefs = usePrefs();
  return (
    <label className="check">
      <input type="checkbox" checked={prefs.search} onChange={(e) => setPrefs({ search: e.target.checked })} />
      <span>
        Search for place names ({searchCountries('and')}) and coordinates: the magnifier at the top of the right bar, or
        / and Ctrl K. Not part of saved views.
      </span>
    </label>
  );
}

function Appearance(p: {
  theme: ThemeId;
  onTheme: (t: ThemeId) => void;
  windStyle: WindStyle;
  onWindStyle: (w: WindStyle) => void;
  wind3d: boolean;
  onWind3d: (on: boolean) => void;
  avalanche: boolean;
  onAvalanche: (on: boolean) => void;
  history: boolean;
  onHistory: (on: boolean) => void;
}) {
  return (
    <>
      <h4>Theme</h4>
      <div className="themes">
        {THEMES.map((t) => (
          <Tile key={t.id} className="theme" on={p.theme === t.id} title={t.note} onClick={() => p.onTheme(t.id)}>
            <i className="swatch2" style={{ background: t.bg, color: t.fg, borderColor: t.fg }}>
              Aa
              <b className="acc" style={{ borderTopColor: t.accent }} />
            </i>
            <span>{t.name}</span>
          </Tile>
        ))}
      </div>
      <p className="hint">
        {THEMES.find((t) => t.id === p.theme)?.note}. The arrow over the time track is the theme’s accent.
      </p>

      <h4>Avalanche insight</h4>
      <label className="check">
        <input type="checkbox" checked={p.avalanche} onChange={(e) => p.onAvalanche(e.target.checked)} />
        <span>
          The avalanche forecast, danger on matching slopes, observations and snow profiles. Saved with views, so a
          summer view can leave it out; on by default from November to May.
        </span>
      </label>

      <h4>Search</h4>
      <SearchSwitch />

      <h4>Time track</h4>
      <label className="check">
        <input type="checkbox" checked={p.history} onChange={(e) => p.onHistory(e.target.checked)} />
        <span>
          Weather history: the days behind now, as observed and analysed, with now in the middle of the track. The last
          two days stop at every hour, older ones at every 3rd, and those over a week old at every 6th. Off, the track
          starts 6 h before now and the forecast gets the room. Avalanche insight turns it on. Saved with views.
        </span>
      </label>

      <h4>Wind direction</h4>
      <div className="choice-list">
        {WIND_STYLES.map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            className={`choice ${p.windStyle === id ? 'on' : ''}`}
            aria-pressed={p.windStyle === id}
            onClick={() => p.onWindStyle(id)}
          >
            <Icon size={18} />
            <span>
              <b>{id[0].toUpperCase() + id.slice(1)}</b>
              {label.slice(label.indexOf(':') + 1) || label}
            </span>
          </button>
        ))}
      </div>
      <p className="hint">Turn wind direction on and off in the weather section of the side panel, or with W.</p>
      <p className="hint">Wind aloft in 3D is an option under the wind button ({p.wind3d ? 'on' : 'off'} now).</p>
    </>
  );
}

/** A scale with its bar, and its colours to edit when unfolded. */
function ScaleRow({ id, scales }: { id: ScaleId; scales: Record<ScaleId, Scale> }) {
  const [open, setOpen] = useState(false);
  const Fold = open ? TbChevronDown : TbChevronRight;
  const shared = SCALE_USERS[id];
  return (
    <>
      <div className="scale-row">
        {id === 'aspect' ? (
          <AspectKey scale={scales.aspect} />
        ) : id === 'sun' ? (
          <SunKey scale={scales.sun} />
        ) : (
          <ScaleKey scale={scales[id]} />
        )}
        <span className="u">{scales[id].unit}</span>
      </div>
      <div className="scale-tools">
        <button className="fold-head" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Fold size={14} /> Edit colours{shared ? ` (shared: ${shared.join(', ')})` : ''}
        </button>
        {isEdited(id) && (
          <Chip onClick={() => resetScale(id)} title="Back to the default colours">
            <TbRestore size={13} /> default
          </Chip>
        )}
      </div>
      {open && <ScaleEditor fixed={id} />}
    </>
  );
}

function Entry({ icon: Icon, name, children }: { icon: IconType; name: string; children: ReactNode }) {
  return (
    <section className="entry">
      <div className="entry-head">
        <Icon size={16} />
        <b>{name}</b>
      </div>
      {children}
    </section>
  );
}

function FullLegend() {
  const scales = useScales();
  const weather = Object.keys(FIELD_SYMBOLS) as WeatherLayerId[];
  return (
    <>
      <p className="hint">
        Colours are absolute: a colour means the same amount on every map, legend and graph. Editing a scale changes all
        of them.
      </p>
      <h4>
        Weather layers <small>move with the time slider; one at a time</small>
      </h4>
      {weather.map((id) => {
        const info = WEATHER_INFO[id],
          r = isGridField(id) ? rendererFor(id) : undefined;
        return (
          <Entry key={id} icon={FIELD_SYMBOLS[id].icon} name={FIELD_SYMBOLS[id].label}>
            <p>{info.text}</p>
            {r?.kind === 'terrain-threshold' && <ThresholdKey r={r} unit="m" />}
            {id === 'radar' && <RadarKey compact />}
            {info.scale && <ScaleRow id={info.scale} scales={scales} />}
          </Entry>
        );
      })}

      <h4>
        Map features <small>terrain and the season; any number at once</small>
      </h4>
      {MAP_FEATURES.map((id) => {
        const info = FEATURE_INFO[id];
        if (!info) return null;
        return (
          <Entry key={id} icon={OVERLAY_SYMBOLS[id].icon} name={OVERLAY_SYMBOLS[id].label}>
            <p>{info.text}</p>
            {id === 'observations' && (
              <div className="syms">
                {OBSERVATION_KINDS.map((k) => (
                  <span key={k.kind}>
                    <i className="dot" style={{ background: k.color }} />
                    {k.label}
                  </span>
                ))}
              </div>
            )}
            {info.scale && <ScaleRow id={info.scale} scales={scales} />}
          </Entry>
        );
      })}

      <h4>Symbols</h4>
      <Entry icon={OVERLAY_SYMBOLS.arrows.icon} name="Wind direction">
        <ul className="sym-list">
          {WIND_STYLES.map(({ id, icon: Icon, label }) => (
            <li key={id}>
              <Icon size={15} /> {label}
            </li>
          ))}
        </ul>
        <p>In the past (hatched part of the track) the arrows show the day’s prevailing strong wind.</p>
      </Entry>
      <Entry icon={TbKeyboard} name="Time track">
        <ul className="sym-list">
          <li>
            <i className="mark hatch" /> Hatched: the past, from analyses and observations. Plain: the forecast.
          </li>
          <li>
            <i className="mark now" /> Dashed line: now.
          </li>
          <li>
            <i className="mark thumb" /> Arrow in the theme’s accent: the time the map shows.
          </li>
          <li>
            <i className="mark win" /> Grey bracket before the arrow: the hours summed by new snow and rain.
          </li>
        </ul>
      </Entry>
    </>
  );
}

function Rail({ rail, onRail }: { rail: RailItem[]; onRail: (r: RailItem[]) => void }) {
  const pin = (item: RailItem) => onRail(rail.includes(item) ? rail.filter((x) => x !== item) : [...rail, item]);
  const pinButton = (item: RailItem, Icon: IconType, label: string) => (
    <Button
      small
      icon={Icon}
      on={rail.includes(item)}
      key={item}
      label={`${label}: ${rail.includes(item) ? 'on the rail' : 'not on the rail'}`}
      onClick={() => pin(item)}
    />
  );
  return (
    <>
      <p className="hint">
        Layer buttons on the rail stay at hand when the side panel is folded away. Click to pin or unpin.
      </p>
      <h4>Weather layers</h4>
      <div className="ibar">
        {(Object.keys(FIELD_SYMBOLS) as WeatherLayerId[]).map((id) =>
          pinButton(`field:${id}`, FIELD_SYMBOLS[id].icon, FIELD_SYMBOLS[id].label),
        )}
        {pinButton('overlay:arrows', OVERLAY_SYMBOLS.arrows.icon, OVERLAY_SYMBOLS.arrows.label)}
      </div>
      <h4>Map features</h4>
      <div className="ibar">
        {MAP_FEATURES.map((id) => pinButton(`overlay:${id}`, OVERLAY_SYMBOLS[id].icon, OVERLAY_SYMBOLS[id].label))}
      </div>
    </>
  );
}

const SUN_MODELS: { id: SunModelPref; name: string; text: string }[] = [
  {
    id: 'auto',
    name: 'Auto',
    text: 'Cast shadows where the device can take it; the light model on small touch devices.',
  },
  {
    id: 'shadows',
    name: 'Cast shadows',
    text: 'Shadows the mountains throw, worked out from the terrain for every spot on the map by the graphics card. Heavier than the light model on small devices.',
  },
  {
    id: 'light',
    name: 'Light',
    text: 'Which way each slope faces, whether the sun is up (sunrise to sunset) and cloud cover. No cast shadows: a north face under a ridge can show as sunny. Nearly free.',
  },
];

const MAP_DETAILS: { id: MapDetailPref; name: string; text: string }[] = [
  {
    id: 'screen',
    name: 'Sharp as the screen',
    text: 'On a sharp screen, the base map and slope colours one level finer: more paths and contours without zooming in. About four times the map tiles, and the base map\u2019s text smaller.',
  },
  {
    id: 'standard',
    name: 'Standard',
    text: 'One map tile pixel over two or three screen pixels: less to load and draw, coarser detail.',
  },
];

function Advanced(p: { onClose: () => void }) {
  const prefs = usePrefs();
  return (
    <>
      <h4>Sun exposure model</h4>
      <div className="choice-list">
        {SUN_MODELS.map((m) => (
          <button
            key={m.id}
            className={`choice ${prefs.sunModel === m.id ? 'on' : ''}`}
            aria-pressed={prefs.sunModel === m.id}
            onClick={() => setPrefs({ sunModel: m.id })}
          >
            <span>
              <b>
                {m.name}
                {m.id === 'auto' ? ` (here: ${autoSunModel() === 'light' ? 'light' : 'cast shadows'})` : ''}
              </b>
              {m.text}
            </span>
          </button>
        ))}
      </div>
      <h4>Map detail</h4>
      <div className="choice-list">
        {MAP_DETAILS.map((d) => (
          <button
            key={d.id}
            className={`choice ${prefs.mapDetail === d.id ? 'on' : ''}`}
            aria-pressed={prefs.mapDetail === d.id}
            onClick={() => setPrefs({ mapDetail: d.id })}
          >
            <span>
              <b>
                {d.name}
                {d.id === 'screen' && devicePixelRatio < 1.5 ? ' (this screen: the same as standard)' : ''}
              </b>
              {d.text}
            </span>
          </button>
        ))}
      </div>
      <p className="hint">Kept on this device, not in saved views.</p>
      <h4>Performance check</h4>
      <p className="hint">
        Runs a few fixed actions (time steps, a drag, a layer switch, pan, zoom, a tap) and shows how much each one
        makes the app stall. For testing; also opens with ?perf in the address.
      </p>
      <button
        className="btn"
        onClick={() => {
          setPerfOpen(true);
          p.onClose();
        }}
      >
        Open the performance check
      </button>
      <DiagnosticsSettings />
    </>
  );
}

function Hotkeys() {
  return (
    <>
      <p className="hint">On a keyboard. Keys do nothing while you type in a field, or with Ctrl, Cmd or Alt held.</p>
      <dl className="hotkeys">
        {HOTKEYS.map(([k, what]) => (
          <div key={k}>
            <dt>
              {k.split(' ').map((x) => (
                <kbd key={x}>{x}</kbd>
              ))}
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** Every source and map, with who makes it, its licence and the credit it asks for: from the catalogs in core. */
function Sources() {
  return (
    <div className="notes">
      <p className="hint">
        Whitelark shows data from these sources. Each one's licence asks for the credit given here.
      </p>
      <section>
        <h4>Weather, avalanches, stations, observations</h4>
        <ul>
          <li>
            <b>Open-Meteo</b> (open-meteo.com) serves the weather models. CC BY 4.0, credit: Weather data by
            Open-Meteo.com.
          </li>
          {SOURCES.map((s) => (
            <li key={s.id}>
              <b>{s.name}</b> ({s.provider}).{' '}
              {s.licence === s.attribution ? s.licence : `${s.licence}, credit: ${s.attribution}`}.
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h4>Maps and terrain</h4>
        <ul>
          {MAPS.map((m) => (
            <li key={m.id}>
              <b>{m.name}</b> ({m.provider.name}). {m.terms.licence.name}, credit: {m.attribution}.
            </li>
          ))}
          {TERRAINS.map((t) => (
            <li key={t.id}>
              <b>Terrain: {t.name}</b>
              {t.area ? ` (${t.area.outlines.map((o) => o.name).join(', ')})` : ''}. {t.terms.licence.name}, credit:{' '}
              {t.attribution.replace('Terrain: ', '')}.
            </li>
          ))}
          <li>
            <b>Terrain in our prebuilt offline packs</b>: Kartverket's DTM 10 m (Norway), swissALTI3D © swisstopo
            (Switzerland).
          </li>
        </ul>
      </section>
    </div>
  );
}

function Notes() {
  return (
    <div className="notes">
      <p className="version">
        <b>Whitelark {VERSION}</b>
        {COMMIT && (
          <>
            {' '}
            · build{' '}
            <a href={`${SOURCE_URL}/commit/${COMMIT.replace('+', '')}`} target="_blank" rel="noreferrer">
              {COMMIT}
            </a>
          </>
        )}
        <a
          className="repo"
          href={SOURCE_URL}
          target="_blank"
          rel="noreferrer"
          title="Source code on GitHub"
          aria-label="Source code on GitHub"
        >
          <TbBrandGithub size={20} />
        </a>
      </p>
      {RELEASES.map((r) => (
        <section key={r.id}>
          <h4>
            {r.title}{' '}
            <small>
              {r.id} ·{' '}
              {new Date(r.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
            </small>
          </h4>
          <ul>
            {r.items.map((it) => (
              <li key={it}>{it}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
