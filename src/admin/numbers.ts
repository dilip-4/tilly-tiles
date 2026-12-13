/** The sums behind the admin page (no page code, so they can be tested). */
import type { Report } from '../stats/report';
import { PLACES } from '../stats/protocol';

export type StageRow = Report['stages'][number];

/** Fewer tries than this says little about a stage. */
export const ENOUGH = 5;

export const totalSec = (r: Report): number => PLACES.reduce((a, p) => a + r.totals.sec[p], 0);

/** Tries that began but weren't finished. Someone may be playing right now, or have just closed the game. */
export const gaveUp = (s: StageRow): number => Math.max(0, s.starts - s.done);
export const gaveUpShare = (s: StageRow): number => (s.starts ? gaveUp(s) / s.starts : 0);

/** The stages where most tries end early, hardest first. */
export function hardest(stages: StageRow[], n = 3): StageRow[] {
  return stages
    .filter((s) => s.starts >= ENOUGH && gaveUpShare(s) >= 0.3)
    .sort((a, b) => gaveUpShare(b) - gaveUpShare(a) || b.starts - a.starts)
    .slice(0, n);
}

export function minutes(sec: number): string {
  if (sec < 60) return `${Math.round(sec)} s`;
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

export const percent = (part: number, whole: number): string => (whole ? `${Math.round((part / whole) * 100)}%` : '–');

/** A round top for a chart's scale: at least 4, in easy steps. */
export function niceTop(max: number): number {
  if (max <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(max));
  const top = ([1, 2, 4, 6, 8, 10].find((m) => m * p >= max) ?? 10) * p;
  return top;
}
