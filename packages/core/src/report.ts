// Reporting shared routes, and looking after them (docs/PLAN-sharing.md): the reasons, what each does, and which words
// can't be used. Used by the app and the accounts Worker.
import type { Avatar } from './profile';
import type { SharedRoute } from './sharedRoute';

/** Why a route is reported, and what three people saying it does: a warning on its card, hiding it, or nothing by itself. */
export const REPORT_REASONS = {
  unsafe: 'mark',
  wrong: 'mark',
  closed: 'hide',
  'not-theirs': 'hide',
  offensive: 'hide',
  other: 'list',
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;
export type ReportMark = 'unsafe' | 'wrong';
/** Those that fit a person: their tag and avatar. */
export const PERSON_REASONS = ['offensive', 'other'] as const satisfies ReportReason[];

export const REPORT_LIMITS = {
  /** Different accounts with the same reason, for it to do something. */
  people: 3,
  /** Routes hidden or taken down, before their author can't share more until someone has looked. */
  strikes: 3,
  note: 500,
} as const;

/** `route`: its id among the shared ones, without "user:". `person`: the id others know them by. */
export type Report = ({ route: string } | { person: string }) & { reason: ReportReason; note?: string };
/** As the moderators see one. `signedIn`: from an account, so that it counts. */
export type OpenReport = { reason: ReportReason; note?: string; at: string; signedIn: boolean };

/** One route on the moderators' list. Neither its author's address nor who reported it is told. */
export type ModeratedRoute = Omit<SharedRoute, 'origin'> & {
  author: { id: string; tag?: string };
  /** The open ones, newest first. */
  reports: OpenReport[];
};
/** Someone reported, or who can't share now: too many routes hidden, or stopped by a moderator. */
export type ModeratedPerson = {
  id: string;
  tag?: string;
  avatar?: Avatar;
  strikes: number;
  stopped: boolean;
  /** Their tag and avatar don't show to others: hidden by reports. */
  hidden: boolean;
  reports: OpenReport[];
};
export type Moderation = { routes: ModeratedRoute[]; people: ModeratedPerson[] };

export type ModeratorAct =
  /** Fine as it is: shown again, and those who reported it don't count for it again. */
  | { act: 'keep'; route: string }
  | { act: 'down'; route: string; reason: ReportReason; note?: string }
  /**
   * Whether a person can share (those shared already stay), and their tag and avatar: fine as they are ('keep'), or
   * taken away ('clear').
   */
  | { act: 'stop' | 'allow' | 'keep' | 'clear'; person: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === 'string' && !!v && v.length <= 100;
export const isReportReason = (v: unknown): v is ReportReason =>
  typeof v === 'string' && Object.hasOwn(REPORT_REASONS, v);

export function readReport(v: unknown): Report | undefined {
  if (!isObject(v) || !isReportReason(v.reason)) return;
  const { route, person } = v;
  if (person !== undefined && (route !== undefined || !(PERSON_REASONS as readonly string[]).includes(v.reason)))
    return;
  const about = isId(route) ? { route } : isId(person) && { person };
  if (!about) return;
  if (v.note !== undefined && typeof v.note !== 'string') return;
  const note = v.note?.replace(/\p{Cc}/gu, ' ').trim();
  if (note && note.length > REPORT_LIMITS.note) return;
  return { ...about, reason: v.reason, ...(note && { note }) };
}

export function readModeratorAct(v: unknown): ModeratorAct | undefined {
  if (!isObject(v)) return;
  if (v.act === 'stop' || v.act === 'allow' || v.act === 'clear' || (v.act === 'keep' && v.person !== undefined))
    return isId(v.person) ? { act: v.act, person: v.person } : undefined;
  if (v.act === 'keep') return isId(v.route) ? { act: 'keep', route: v.route } : undefined;
  const report = v.act === 'down' && readReport(v);
  return report && 'route' in report ? { act: 'down', ...report } : undefined;
}

// ---------- Words ----------

/**
 * Whole words only, and none that is a decent word or a place in another language: "slut" is "end" in Norwegian, "fag" a
 * subject at school, "Hora" a mountain. Whoever runs a copy adds their own (SHARING_BLOCKED).
 */
const BLOCKED = [
  ...['fuck', 'fucker', 'fucking', 'motherfucker', 'shit', 'bullshit', 'cunt', 'asshole', 'whore', 'nigger', 'nigga'],
  ...['faggot', 'fitte', 'kuk', 'neger', 'arschloch', 'fotze', 'hurensohn', 'connard', 'salope', 'stronzo', 'puttana'],
  ...['porn', 'porno', 'viagra', 'casino'],
];
/** Small letters, so that "the hut.No water" is no address. */
const ADDRESS =
  /:\/\/|\bwww\.|[\p{L}\d-]{2,}\.(?:com|net|org|info|io|app|xyz|shop|site|online|link|co|me|no|se|dk|fi|de|ch|at|fr|it|es|uk|eu|ru)(?![\p{L}\d-])/u;

/** What can't be in the text of a shared route, or a tag: a web or e-mail address, or a word on the list. */
export function wordsProblem(text: string, more: string[] = []): 'address' | 'word' | undefined {
  if (ADDRESS.test(text)) return 'address';
  const words = text.toLowerCase().split(/[^\p{L}\p{M}]+/u);
  return words.some((w) => BLOCKED.includes(w) || more.includes(w)) ? 'word' : undefined;
}
