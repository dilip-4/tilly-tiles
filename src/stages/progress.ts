import { STAGES_TO_UNLOCK_NEXT_WORLD, WORLDS, type WorldDef } from './stages';

/** Best stars per stage id (1–3). Kept on the device only. */
export type Progress = Record<string, number>;

const KEY = 'tilly.progress';

export function loadProgress(): Progress {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const v = JSON.parse(raw) as unknown;
    if (!v || typeof v !== 'object') return {};
    const out: Progress = {};
    for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
      if (typeof n === 'number' && n >= 1 && n <= 3) out[k] = Math.round(n);
    }
    return out;
  } catch {
    return {};
  }
}

export function saveProgress(p: Progress): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* storage unavailable */
  }
}

/** Stars only ever go up. Returns true if this was a new best. */
export function recordStars(p: Progress, stageId: string, stars: number): boolean {
  const best = p[stageId] ?? 0;
  if (stars <= best) return false;
  p[stageId] = stars;
  return true;
}

export function worldDone(p: Progress, w: WorldDef): number {
  return w.stages.filter((s) => (p[s.id] ?? 0) > 0).length;
}

export function worldUnlocked(p: Progress, worldIndex: number, worlds: WorldDef[] = WORLDS): boolean {
  const w = worlds[worldIndex];
  if (!w || w.soon) return false;
  if (worldIndex === 0) return true;
  // Once played, always open: a world added in front of it later must not lock it again.
  if (worldDone(p, w) > 0) return true;
  const prev = worlds[worldIndex - 1];
  if (!prev) return false;
  return worldDone(p, prev) >= Math.min(STAGES_TO_UNLOCK_NEXT_WORLD, prev.stages.length);
}

/** A stage is open when its world is open and the stage before it is done. */
export function stageUnlocked(p: Progress, worldIndex: number, stageIndex: number, worlds: WorldDef[] = WORLDS): boolean {
  if (!worldUnlocked(p, worldIndex, worlds)) return false;
  if (stageIndex === 0) return true;
  const prev = worlds[worldIndex]?.stages[stageIndex - 1];
  return !!prev && (p[prev.id] ?? 0) > 0;
}

/** Stars earned out of all there are, and challenges finished out of all there are. */
export function totalStars(p: Progress, worlds: WorldDef[] = WORLDS): { got: number; max: number; done: number; stages: number } {
  let got = 0;
  let max = 0;
  let done = 0;
  let stages = 0;
  for (const w of worlds) {
    for (const s of w.stages) {
      const n = p[s.id] ?? 0;
      got += n;
      max += 3;
      if (n > 0) done++;
      stages++;
    }
  }
  return { got, max, done, stages };
}

/** Stars for a finished stage: 1 for finishing, +1 without a hint, +1 for the stage's bonus. */
export function starsFor(hintUsed: boolean, bonus: boolean): number {
  return 1 + (hintUsed ? 0 : 1) + (bonus ? 1 : 0);
}
