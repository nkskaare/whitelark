// Colour scales as data. Absolute: a colour means the same amount everywhere and always, so users build an
// intuition ("that purple is a lot of new snow"). Map layers, the legend and charts all read these objects.
// Defaults below; the app may store user-edited copies.

export type Rgba = [number, number, number, number];

/** value → colour. Colours are '#rrggbb' or '#rrggbbaa'. */
export type ScaleStop = [number, string];

export type ScaleId =
  | 'temperature'
  | 'wind'
  | 'snow'
  | 'rain'
  | 'snowRate'
  | 'rainRate'
  | 'snowDepth'
  | 'wetness'
  | 'cloud'
  | 'freezingLevel'
  | 'slope'
  | 'danger'
  | 'cloudBase'
  | 'aspect'
  | 'sun'
  | 'uv';

export type Scale = {
  id: ScaleId;
  unit: string;
  /** continuous: interpolate between stops. classes: each stop's colour applies from its value up to the next. */
  mode: 'continuous' | 'classes';
  stops: ScaleStop[];
  /** Bumped when what the values mean changes: saved edits from an older meaning are dropped. */
  rev?: number;
};

export const DEFAULT_SCALES: Record<ScaleId, Scale> = {
  temperature: {
    id: 'temperature',
    unit: '°C',
    mode: 'continuous',
    stops: [
      [-30, '#6b21a8b0'],
      [-20, '#1d4ed8a0'],
      [-10, '#38bdf898'],
      [-2, '#a5f3fc90'],
      [0, '#ffffff80'],
      [2, '#bbf7d090'],
      [10, '#facc15a0'],
      [20, '#f97316a8'],
      [30, '#b91c1cb8'],
    ],
  },
  wind: {
    id: 'wind',
    unit: 'm/s',
    mode: 'continuous',
    stops: [
      [0, '#bae6fd00'],
      [3, '#bae6fd70'],
      [6, '#38bdf890'],
      [10, '#facc15a0'],
      [15, '#f97316a8'],
      [20, '#dc2626b8'],
      [30, '#7e22cec8'],
    ],
  },
  snow: {
    id: 'snow',
    unit: 'cm',
    mode: 'continuous',
    stops: [
      [0, '#dbeafe00'],
      [1, '#dbeafe90'],
      [5, '#93c5fdb0'],
      [10, '#3b82f6c0'],
      [20, '#1d4ed8c8'],
      [40, '#6d28d9d0'],
      [80, '#db2777d8'],
    ],
  },
  rain: {
    id: 'rain',
    unit: 'mm',
    mode: 'continuous',
    stops: [
      [0, '#d1fae500'],
      [1, '#d1fae590'],
      [5, '#6ee7b7b0'],
      [15, '#10b981c0'],
      [30, '#047857c8'],
      [60, '#f59e0bd0'],
    ],
  },
  // Precipitation per hour: snow in blues and violets, rain in greens (drawn together, the larger in water wins).
  // The faint end is a light tint, mostly see-through, so a drizzle doesn't lay a white sheet over the map.
  snowRate: {
    id: 'snowRate',
    unit: 'cm/h',
    mode: 'continuous',
    stops: [
      [0.05, '#93c5fd00'],
      [0.2, '#93c5fd40'],
      [0.5, '#93c5fda0'],
      [1, '#3b82f6c8'],
      [2, '#1d4ed8d0'],
      [4, '#7c3aedd8'],
    ],
  },
  rainRate: {
    id: 'rainRate',
    unit: 'mm/h',
    mode: 'continuous',
    stops: [
      [0.05, '#6ee7b700'],
      [0.2, '#6ee7b740'],
      [0.5, '#6ee7b7a0'],
      [1, '#10b981c8'],
      [3, '#047857d0'],
      [8, '#f59e0bd8'],
    ],
  },
  snowDepth: {
    id: 'snowDepth',
    unit: 'cm',
    mode: 'continuous',
    stops: [
      [0, '#e0f2fe00'],
      [10, '#e0f2fe90'],
      [50, '#7dd3fcb0'],
      [100, '#0284c7c0'],
      [200, '#1e3a8ac8'],
      [400, '#581c87d0'],
    ],
  },
  wetness: {
    id: 'wetness',
    unit: '%',
    mode: 'continuous',
    stops: [
      [0, '#fef3c700'],
      [0.5, '#fef3c790'],
      [2, '#fbbf24b8'],
      [5, '#dc2626c8'],
    ],
  },
  cloud: {
    id: 'cloud',
    unit: '%',
    mode: 'continuous',
    stops: [
      [0, '#9ca3af00'],
      [50, '#9ca3af70'],
      [100, '#4b5563b0'],
    ],
  },
  freezingLevel: {
    id: 'freezingLevel',
    unit: 'm',
    mode: 'continuous',
    stops: [
      [0, '#1e40afb8'],
      [500, '#3b82f6b0'],
      [1000, '#93c5fda8'],
      [1500, '#f3f4f6a0'],
      [2000, '#fcd34db0'],
      [3000, '#ef4444c0'],
    ],
  },
  // Cloud base height: low and grey (whiteout in the valleys) to high and clear.
  cloudBase: {
    id: 'cloudBase',
    unit: 'm',
    mode: 'continuous',
    stops: [
      [0, '#374151c0'],
      [500, '#6b7280b0'],
      [1000, '#9ca3afa0'],
      [1500, '#d1d5db90'],
      [2500, '#e5e7eb70'],
      [4000, '#f3f4f640'],
    ],
  },
  // UV index in WHO's bands: low, moderate, high, very high, extreme. Below 1 nothing is drawn (night, winter).
  uv: {
    id: 'uv',
    unit: 'UV',
    mode: 'classes',
    stops: [
      [0, '#4ade8000'],
      [1, '#4ade80a0'],
      [3, '#facc15b8'],
      [6, '#f97316c0'],
      [8, '#dc2626c8'],
      [11, '#7e22ced0'],
    ],
  },
  // Aspect: the way a slope faces, in 8 sectors. Cold (north) blue to warm (south) red. Classes from each sector's
  // start; north appears twice (337.5–360 and 0–22.5).
  aspect: {
    id: 'aspect',
    unit: '°',
    mode: 'classes',
    stops: [
      [0, '#1d4ed8b0'],
      [22.5, '#0891b2b0'],
      [67.5, '#16a34ab0'],
      [112.5, '#ca8a04b0'],
      [157.5, '#dc2626b0'],
      [202.5, '#db2777b0'],
      [247.5, '#9333eab0'],
      [292.5, '#4f46e5b0'],
      [337.5, '#1d4ed8b0'],
    ],
  },
  // Sun on the terrain, in bands (see SUN_BANDS in sun.ts): night, facing away (blue), a ridge's cast shadow (violet),
  // direct sun (pale to amber by how squarely it hits). Cloud fades every band towards diffuse (0.5: a pale veil of
  // flat light under overcast).
  sun: {
    id: 'sun',
    unit: '',
    mode: 'continuous',
    rev: 4,
    stops: [
      [0, '#05081ae0'],
      [0.06, '#05081ae0'],
      [0.12, '#1e3a8ab8'],
      [0.28, '#3b82f670'],
      [0.34, '#7c3aed80'],
      [0.46, '#a21cafc0'],
      [0.5, '#e2e8f040'],
      [0.55, '#fef08a38'],
      [0.8, '#facc1580'],
      [1, '#f59e0bb8'],
    ],
  },
  // Slope classes used in avalanche terrain maps (ATES / Varsom bratthetskart).
  slope: {
    id: 'slope',
    unit: '°',
    mode: 'classes',
    stops: [
      [27, '#84cc16a0'],
      [30, '#facc15b0'],
      [35, '#f97316b8'],
      [40, '#dc2626c0'],
      [45, '#7e22cec8'],
    ],
  },
  // European avalanche danger scale colours: users know these, keep them.
  danger: {
    id: 'danger',
    unit: '',
    mode: 'classes',
    stops: [
      [1, '#ccff66'],
      [2, '#ffff00'],
      [3, '#ff9900'],
      [4, '#ff0000'],
      [5, '#000000'],
    ],
  },
};

/** The European avalanche danger levels' names, by level (1–5; 0: no forecast). */
export const DANGER_WORDS = ['no forecast', 'low', 'moderate', 'considerable', 'high', 'very high'] as const;

const parsed = new WeakMap<Scale, { v: number; c: Rgba }[]>();

export function hexToRgba(hex: string): Rgba {
  const h = hex.replace('#', '');
  const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length >= 8 ? n(6) : 255];
}

export const rgbaCss = ([r, g, b, a]: Rgba) => `rgba(${r},${g},${b},${(a / 255).toFixed(3)})`;

function stopsOf(s: Scale) {
  let p = parsed.get(s);
  if (!p) parsed.set(s, (p = s.stops.map(([v, c]) => ({ v, c: hexToRgba(c) }))));
  return p;
}

/** Colour for a value. Transparent for NaN, and below the first class of a class scale. */
export function scaleColor(s: Scale, value: number): Rgba {
  const st = stopsOf(s);
  if (Number.isNaN(value) || st.length === 0) return [0, 0, 0, 0];
  if (s.mode === 'classes') {
    let c: Rgba = [0, 0, 0, 0];
    for (const x of st) if (value >= x.v) c = x.c;
    return c;
  }
  if (value <= st[0].v) return st[0].c;
  for (let k = 1; k < st.length; k++) {
    if (value <= st[k].v) {
      const a = st[k - 1],
        b = st[k];
      const t = (value - a.v) / (b.v - a.v);
      return a.c.map((c, n) => Math.round(c + (b.c[n] - c) * t)) as Rgba;
    }
  }
  return st[st.length - 1].c;
}
