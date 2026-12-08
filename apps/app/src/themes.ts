// Themes are sets of CSS variables (styles.css, [data-theme]). Here: the list, for the picker.
// Each also has one accent (--accent), for the time arrow. Night keeps the eyes dark-adapted on an early start: red on black, and the map dimmed and tinted.
export type ThemeId = 'light' | 'dark' | 'night' | 'paper';

export const THEMES: { id: ThemeId; name: string; bg: string; fg: string; note: string }[] = [
  { id: 'light', name: 'Light', bg: '#ffffff', fg: '#000000', note: 'Black on white: daylight and sun on the screen' },
  { id: 'dark', name: 'Dark', bg: '#000000', fg: '#ffffff', note: 'White on black' },
  { id: 'night', name: 'Night', bg: '#000000', fg: '#ff3b30', note: 'Red on black, map dimmed: keeps night vision' },
  { id: 'paper', name: 'Paper', bg: '#f3efe6', fg: '#1d1b16', note: 'Warm and soft, for long reading' },
];
