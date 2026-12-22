// Shared by the place-name searches whose source compares letters as they are written (docs/PLAN-search.md).

/** Fewer hits than this: worth a second, looser request. */
export const FEW = 5;
/** Shorter texts than this are not asked loosely: they would fit half the names. */
const LOOSE_FROM = 4;

/**
 * The text for names typed without their accents and special letters: every vowel may be any one letter (forli →
 * Forlì, hutte → Hütte), and `ss`, `ae`, `oe` and `ue` anything (grossglockner → Großglockner, stuedl → Stüdl).
 * `one` and `any` are the source's signs for one letter and for any number. Nothing when the text is too short or has
 * none of these. The app's ranking leaves out the names this finds that are nothing like the text.
 */
export function loosely(text: string, one: string, any: string): string | undefined {
  if (text.replace(/\s/g, '').length < LOOSE_FROM) return undefined;
  const loose = text.replace(/ss|[aou]e|[aeiouàáâäèéêëìíîïòóôöùúûü]/gi, (m) => (m.length > 1 ? any : one));
  return loose === text ? undefined : loose;
}
