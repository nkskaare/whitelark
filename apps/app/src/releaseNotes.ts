// What changed, newest first, for the settings' release notes. The newest id is remembered as seen
// (snowy.notes.seen): until then the settings button carries a dot.
export type Release = { id: string; date: string; title: string; items: string[] };

export const RELEASES: Release[] = [
  {
    id: '0.8', date: '2026-12-08', title: 'Settings, faster sun',
    items: [
      'Settings: appearance (theme, how wind is drawn), the full legend with every symbol explained and its colours editable, the rail, hotkeys, and these notes. Open with the gear on the rail or ,',
      'Sun exposure draws about ten times faster, and scrubbing back to an hour already seen is instant.',
    ],
  },
  {
    id: '0.7', date: '2026-12-08', title: 'Footer and hotkeys',
    items: [
      'The time track runs along the footer’s top edge; one button sizes the whole footer; minimised it is one thin line.',
      'The legend stays lean; click it (or press ?) for the details.',
      'Hotkeys for the desktop.',
      'Each theme has an accent colour for the time arrow.',
    ],
  },
  {
    id: '0.6', date: '2026-12-08', title: 'New layout and layers',
    items: [
      'Footer with the time slider and legend; side panel that folds to a rail of icons; map-layers menu under 3D.',
      'Weather layers (move with time) and map features (terrain and the season) in two groups.',
      'New: aspect, cloud base on the terrain, weather radar, sun exposure with cast shadows.',
      'Wind as arrows, barbs or particles; editable colour scales; themes (light, dark, night, paper).',
    ],
  },
  { id: '0.5', date: '2026-12-07', title: 'Routes', items: ['Draw a route or load GPX: Munter timing, and a profile with the conditions along the way.'] },
  { id: '0.4', date: '2026-12-07', title: 'Point card', items: ['Tap the map: terrain, the danger for that slope, conditions, and graphs over time.'] },
  { id: '0.3', date: '2026-12-07', title: 'Map controls', items: ['Map controls, a minimisable legend, and the freezing level drawn on the terrain.'] },
  { id: '0.2', date: '2026-12-07', title: 'Base maps and views', items: ['Map providers, layer opacity, and saved views.'] },
  { id: '0.1', date: '2026-12-07', title: 'First version', items: ['Map, conditions along a time slider, avalanche forecast and observations, offline packs, and the iOS app.'] },
];

const SEEN = 'snowy.notes.seen';
export const hasUnseenNotes = () => localStorage.getItem(SEEN) !== RELEASES[0].id;
export const markNotesSeen = () => localStorage.setItem(SEEN, RELEASES[0].id);
