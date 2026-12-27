// The hearts and badges of the signed-in user (docs/PLAN-sharing.md), and what they have been told of them: a setting, so
// that it is told on one device only.
import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  readStandingSeen,
  standingNews,
  standingTold,
  type OwnStanding,
  type Standing,
  type StandingSeen,
} from '@whitelark/core';
import { items } from '../store';
import { trackedSetting } from '../store/tracked';
import { useOwn } from './shared';

const saved = trackedSetting<StandingSeen | undefined>(items, 'heartsSeen', readStandingSeen);
let seen = saved.load();
const subs = new Set<() => void>();
const became = (next?: StandingSeen) => {
  seen = next;
  subs.forEach((f) => f());
};
saved.onElsewhere(became);
const useSeen = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => seen,
  );

/** Whether there is a badge the user hasn't been told of. */
export function useNewBadge(online: boolean): boolean {
  const own = useOwn(online),
    told = useSeen();
  return !!own && standingNews(own.standing, own.person, told).badges.length > 0;
}

/** For where it is told: what is new since before it opened, which counts as told from now on. */
export function useStandingNews(own?: { person: string; standing: OwnStanding }): Standing | undefined {
  const [before] = useState(seen);
  useEffect(() => {
    if (!own) return;
    const next = standingTold(own.standing, own.person, seen);
    saved.save(next);
    became(next);
  }, [own]);
  return own && standingNews(own.standing, own.person, before);
}
