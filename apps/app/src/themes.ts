// Themes are sets of CSS variables (styles.css, [data-theme]). Here: the list, for the picker.
// Each also has one accent (--accent), for the time arrow. Night keeps the eyes dark-adapted on an early start: red on black, and the map dimmed and tinted.
export type ThemeId = 'light' | 'dark' | 'night' | 'paper' | 'ink';

export const THEMES: { id: ThemeId; name: string; bg: string; fg: string; accent: string; note: string }[] = [
  {
    id: 'light',
    name: 'Light',
    bg: '#ffffff',
    fg: '#000000',
    accent: '#ff4f00',
    note: 'Black on white: daylight and sun on the screen',
  },
  { id: 'dark', name: 'Dark', bg: '#000000', fg: '#ffffff', accent: '#ffd60a', note: 'White on black' },
  {
    id: 'night',
    name: 'Night',
    bg: '#000000',
    fg: '#ff3b30',
    accent: '#ff8a80',
    note: 'Red on black, map dimmed: keeps night vision',
  },
  {
    id: 'paper',
    name: 'Paper',
    bg: '#f3efe6',
    fg: '#1d1b16',
    accent: '#c2410c',
    note: 'Warm and soft, for long reading',
  },
  {
    id: 'ink',
    name: 'Ink',
    bg: '#131a2a',
    fg: '#f3efe6',
    accent: '#ff9a5c',
    note: 'Paper turned around: paper-white on blue-black ink, softer than Dark',
  },
];
