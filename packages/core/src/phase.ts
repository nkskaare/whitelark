// Rain or snow at a point on the terrain: an estimate, behind one interface so the way it is made can be swapped.
// Today: a rule of thumb on the model's freezing level. Later, perhaps a small model fitted on past forecasts against
// what was observed (see docs/PLAN-layers.md, "Phase estimators"). Whatever estimates it, the map, the legend and the
// explanation next to the layer only talk to this interface.
import type { WeatherVariable } from './domain';

/**
 * What an estimator gets for one point on the terrain. `weather` holds the forecast at that point and hour, sampled
 * from the model's grid, for the variables the estimator asked for in `inputs`. Reused between calls: read, don't keep.
 */
export type PhaseInput = {
  /** Terrain height, m above sea level (from the elevation tiles, not the model). */
  elevation: number;
  lat: number;
  lon: number;
  /** The hour the precipitation falls in (ms). */
  time: number;
  /** The forecast at this point and hour. Values are NaN where the model has none. */
  weather: Partial<Record<WeatherVariable, number>>;
};

export interface PhaseEstimator {
  readonly id: string;
  readonly name: string;
  /** In plain words, how the estimate is made and how far to trust it: shown next to the layer and in the legend. */
  readonly note: string;
  /** The short version, for the one-line legend. */
  readonly short: string;
  /** The forecast variables it needs at each point (the app loads them with the layer). */
  readonly inputs: WeatherVariable[];
  /**
   * The share of the precipitation that falls as snow, 0 (rain) to 1 (snow); NaN when it can't tell. Called for every
   * pixel of a map tile, so keep it cheap and free of allocation.
   */
  snowFraction(x: PhaseInput): number;
  /**
   * The same rule in GLSL (WebGL2), for the map's terrain tiles drawn by the graphics card: an expression in `elevation`
   * (m) and `inputs[i]` (the forecast for `inputs[i]` at that point, never missing), giving the share of snow, 0 to 1.
   * Must match snowFraction.
   */
  readonly glsl: string;
}

/**
 * Snow falls this far below the freezing level, as a rule of thumb: flakes need a few hundred metres of air above
 * 0 °C to melt. Real values range from about 100 to 500 m (more in dry air, less in heavy precipitation).
 */
export const SNOW_LINE_MARGIN_M = 300;

/** Snow above the freezing level minus a fixed margin, rain below: a hard line, no sleet band. */
export function freezingLevelMargin(marginM = SNOW_LINE_MARGIN_M): PhaseEstimator {
  return {
    id: `freezing-level-${marginM}`,
    name: `Freezing level − ${marginM} m`,
    short: `snow above the freezing level − ${marginM} m (an estimate)`,
    note:
      `An estimate made by Whitelark, not by the forecasters: snow where the terrain is higher than the snow line, rain ` +
      `below it. Snow line = the model’s freezing level minus ${marginM} m (a rule of thumb; in reality 100–500 m), ` +
      `compared with the terrain height under each point. The freezing level is smoothed over the model’s grid. Near ` +
      `the line expect sleet or either; trust what you see on the day.`,
    inputs: ['freezingLevel'],
    snowFraction: (x) => {
      const fl = x.weather.freezingLevel;
      if (fl === undefined || Number.isNaN(fl)) return NaN;
      return x.elevation > fl - marginM ? 1 : 0;
    },
    glsl: `(elevation > inputs[0] - ${marginM.toFixed(1)} ? 1.0 : 0.0)`,
  };
}

/**
 * Rain to snow over a band of height, 300 m wide by default: about ±1 °C at the usual lapse rate, as snow models such
 * as seNorge and HBV ramp rain to snow over about ±1 °C around their threshold.
 */
export const SLEET_BAND_M = 300;

/** 0 below the band, 1 above, smooth between (flat at both ends, so the band joins the solid colours without a kink). */
export const smoothstep = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * Snow and rain mixed over a band centred on the snow line (the freezing level minus a margin): all rain below it,
 * all snow above, sleet in between. Half and half where the hard line was.
 */
export function freezingLevelBand(marginM = SNOW_LINE_MARGIN_M, bandM = SLEET_BAND_M): PhaseEstimator {
  return {
    id: `freezing-level-band-${marginM}-${bandM}`,
    name: `Freezing level − ${marginM} m, ${bandM} m band`,
    short: `snow above the freezing level − ${marginM} m, sleet ±${bandM / 2} m (an estimate)`,
    note:
      `An estimate made by Whitelark, not by the forecasters: the snow line is the model’s freezing level minus ${marginM} m ` +
      `(a rule of thumb; in reality 100–500 m), compared with the terrain height under each point. Rain below the ` +
      `snow line, snow above, and a mix over the ${bandM} m around it (about ±1 °C), drawn as colours blending from ` +
      `rain to snow. The band is where to expect sleet, wet snow or either, and ` +
      `where the estimate is least sure. The freezing level is smoothed over the model’s grid; trust what you see on the day.`,
    inputs: ['freezingLevel'],
    snowFraction: (x) => {
      const fl = x.weather.freezingLevel;
      if (fl === undefined || Number.isNaN(fl)) return NaN;
      return smoothstep((x.elevation - (fl - marginM)) / bandM + 0.5);
    },
    // GLSL's smoothstep(0, 1, t) is the same curve, clamped the same way.
    glsl: `smoothstep(0.0, 1.0, (elevation - (inputs[0] - ${marginM.toFixed(1)})) / ${bandM.toFixed(1)} + 0.5)`,
  };
}

/** The estimators the app can use; the first is the default. */
export const PHASE_ESTIMATORS: PhaseEstimator[] = [freezingLevelBand(), freezingLevelMargin()];
export const phaseEstimator = (id?: string) => PHASE_ESTIMATORS.find((e) => e.id === id) ?? PHASE_ESTIMATORS[0];
