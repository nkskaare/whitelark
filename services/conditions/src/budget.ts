// The source's call limits, kept here so the service never goes over them. Every fetch takes its cost first: within
// the minute it waits, over the hour or the day it is refused. The hourly refresh gets only a share of the hour and
// the day, so requests from the app still get through.
import { readFileSync, writeFileSync } from 'node:fs';

export class BudgetExceeded extends Error {}

type Limits = { minute: number; hour: number; day: number };
const WINDOW = { minute: 60e3, hour: 3600e3, day: 86400e3 };

export class Budget {
  private spent: [number, number][] = []; // [time, cost], the last day
  /** The source refused us until then (its own count, which may differ from ours). */
  private blockedUntil = 0;

  constructor(private limits: Limits, private refreshShare: number, private file: string) {
    try {
      const d = JSON.parse(readFileSync(file, 'utf8'));
      this.spent = Array.isArray(d) ? d : d.spent;
      this.blockedUntil = d.blockedUntil ?? 0;
    } catch {
      this.spent = [];
    }
  }

  private save() {
    writeFileSync(this.file, JSON.stringify({ spent: this.spent, blockedUntil: this.blockedUntil }));
  }

  /** The source said stop: no calls until then. */
  block(until: number) {
    this.blockedUntil = Math.max(this.blockedUntil, until);
    this.save();
  }

  used(window: keyof typeof WINDOW, now = Date.now()) {
    let s = 0;
    for (const [t, c] of this.spent) if (t > now - WINDOW[window]) s += c;
    return s;
  }

  status() {
    return {
      used: { minute: this.used('minute'), hour: this.used('hour'), day: this.used('day') }, limits: this.limits,
      blockedUntil: this.blockedUntil > Date.now() ? new Date(this.blockedUntil).toISOString() : undefined,
    };
  }

  /** Whether a refresh of this cost still fits its share. */
  refreshFits(cost: number) {
    return this.blockedUntil <= Date.now() && this.used('hour') + cost <= this.limits.hour * this.refreshShare && this.used('day') + cost <= this.limits.day * this.refreshShare;
  }

  async take(cost: number, kind: 'request' | 'refresh') {
    if (this.blockedUntil > Date.now()) throw new BudgetExceeded(`the source asked us to wait until ${new Date(this.blockedUntil).toISOString()}`);
    const share = kind === 'refresh' ? this.refreshShare : 1;
    for (const w of ['day', 'hour'] as const) {
      if (this.used(w) + cost > this.limits[w] * share) throw new BudgetExceeded(`over the ${w}'s calls (${this.used(w)} of ${this.limits[w]})`);
    }
    if (cost > this.limits.minute) throw new BudgetExceeded(`one request of ${cost} calls is over the minute's ${this.limits.minute}`);
    while (this.used('minute') + cost > this.limits.minute) await new Promise((r) => setTimeout(r, 2000));
    const now = Date.now();
    this.spent = this.spent.filter(([t]) => t > now - WINDOW.day);
    this.spent.push([now, cost]);
    this.save();
  }
}
