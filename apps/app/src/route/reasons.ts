// The reasons for reporting a shared route, in words.
import type { ReportReason } from '@whitelark/core';

export const REASONS: Record<ReportReason, string> = {
  unsafe: 'Unsafe',
  wrong: 'Wrong or out of date',
  closed: 'Closed or private land',
  'not-theirs': 'Not theirs to share',
  offensive: 'Offensive or spam',
  other: 'Something else',
};
