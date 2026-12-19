// The source's call limits, kept here so the builder never goes over them. Every fetch takes its cost first: within
// the minute it waits, over the hour or the day it is refused.
import { readFileSync, writeFileSync } from 'node:fs';

export class BudgetExceeded extends Error {}

type Limits = { minute: number; hour: number; day: number };
const WINDOW = { minute: 60e3, hour: 3600e3, day: 86400e3 };

export class Budget {
  private spent: [number, number][] = []; // [time, cost], the last day
  /** The source refused us until then (its own count, which may differ from ours). */
  private blockedUntil = 0;

  constructor(
    private limits: Limits,
    private file: string,
  ) {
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

  async take(cost: number) {
    if (this.blockedUntil > Date.now())
      throw new BudgetExceeded(`the source asked us to wait until ${new Date(this.blockedUntil).toISOString()}`);
    for (const w of ['day', 'hour'] as const) {
      if (this.used(w) + cost > this.limits[w])
        throw new BudgetExceeded(`over the ${w}'s calls (${this.used(w)} of ${this.limits[w]})`);
    }
    if (cost > this.limits.minute)
      throw new BudgetExceeded(`one request of ${cost} calls is over the minute's ${this.limits.minute}`);
    while (this.used('minute') + cost > this.limits.minute) await new Promise((r) => setTimeout(r, 2000));
    const now = Date.now();
    this.spent = this.spent.filter(([t]) => t > now - WINDOW.day);
    this.spent.push([now, cost]);
    this.save();
  }
}
