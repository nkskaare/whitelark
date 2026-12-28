// The seasons, as short names for lists of months: the only place they are defined. What takes or keeps a time of year
// takes months (1–12, in order), never a season's name, so that any months can be asked for.
// For the northern hemisphere: in the south they are six months apart from these.

export type Season = 'winter' | 'summer' | 'avalanche';

export const SEASONS: Record<Season, number[]> = {
  /** Snow to ski and walk on in our mountains. */
  winter: [1, 2, 3, 4, 5, 12],
  /** Mostly free of snow. November is in neither. */
  summer: [6, 7, 8, 9, 10],
  /** When avalanche insight is on by itself. */
  avalanche: [1, 2, 3, 4, 5, 11, 12],
};

export const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

/** Whether two lists of months have one in common. */
export const shareMonth = (a: number[], b: number[]) => a.some((m) => b.includes(m));
