/**
 * The Daily Puzzle: a new challenge every day, made from the date alone, so
 * it's the same all day on every device and needs no internet or new
 * content. Picture days get a freshly grown picture; other days a tower or a
 * quake challenge.
 */
import type { ColorId } from '../tiles/palette';
import type { ShapeId } from '../tiles/shapes';
import { centered, rt, sq, tri, type Slot } from './layout';
import type { StageDef } from './stages';

const DAILY_KEY = 'tilly.daily';
/** How many past days of results to keep. */
const KEEP_DAYS = 120;

const COLORS: ColorId[] = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'];
const PICTURE_EMOJI = ['🌟', '🎈', '🐞', '🌼', '🍭', '🦋', '🐠', '🚁', '🍄', '🐢', '🎨', '🪁'];

/** The day as YYYY-MM-DD in the device's own time zone. */
export function dayKey(d: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const isDaily = (id: string): boolean => id.startsWith('daily-');

/** Small, fast random numbers from a seed (mulberry32): same seed, same numbers. */
function seeded(text: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Cell = [number, number];
const DIRS: Cell[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const key = (c: Cell): string => `${c[0]},${c[1]}`;

/**
 * Grow a picture: squares joined edge to edge (picked so it stays compact),
 * a triangle roof on some top edges, and some end squares cut to a right
 * triangle. Every piece shares a whole edge with another, like real play.
 */
export function growPicture(rand: () => number, pieces: number): Slot[] {
  const pick = <T>(list: T[]): T => list[Math.floor(rand() * list.length)] as T;
  const cells: Cell[] = [[0, 0]];
  const taken = new Set([key([0, 0])]);
  const inBox = (c: Cell): boolean => Math.abs(c[0]) <= 2 && Math.abs(c[1]) <= 2;
  while (cells.length < pieces) {
    const from = pick(cells);
    const d = pick(DIRS);
    const c: Cell = [from[0] + d[0], from[1] + d[1]];
    if (!inBox(c) || taken.has(key(c))) continue;
    cells.push(c);
    taken.add(key(c));
  }

  const neighbours = (c: Cell): Cell[] => DIRS.filter((d) => taken.has(key([c[0] + d[0], c[1] + d[1]])));
  const slots: Slot[] = [];
  const reserved = new Set(taken);
  for (const c of cells) {
    const [x, y] = c;
    const color = pick(COLORS);
    const n = neighbours(c);
    const only = n.length === 1 ? n[0] : undefined;
    // An end square sometimes becomes a right triangle whose leg sits on the shared edge.
    if (only && cells.length > 2 && rand() < 0.3) {
      const [dx, dy] = only;
      if (dx === 1) slots.push(rt(color, x + 1, y, 0, 1, -1, 0));
      else if (dx === -1) slots.push(rt(color, x, y, 0, 1, 1, 0));
      else if (dy === 1) slots.push(rt(color, x, y + 1, 1, 0, 0, -1));
      else slots.push(rt(color, x, y, 1, 0, 0, 1));
      continue;
    }
    slots.push(sq(color, x, y));
    // A roof: an equilateral triangle on the top edge, if the space above is free.
    const above = key([x, y + 1]);
    if (!reserved.has(above) && rand() < 0.35) {
      reserved.add(above);
      slots.push(tri(pick(COLORS), x, y + 1, x + 1, y + 1));
    }
  }
  return centered(slots);
}

/** Today's challenge. */
export function dailyStage(date: Date): StageDef {
  const day = dayKey(date);
  const rand = seeded(`tilly-${day}`);
  const id = `daily-${day}`;
  const weekday = date.getDay(); // 0 = Sunday
  const title = 'Daily puzzle';
  if (weekday === 2) {
    const h = rand() < 0.5 ? 1.9 : 2.9;
    return { id, title, emoji: '🗼', goal: { kind: 'tower', height: h, bonus: h + 1 } };
  }
  if (weekday === 4) {
    const h = rand() < 0.6 ? 0.9 : 1.9;
    return { id, title, emoji: '🌋', goal: { kind: 'quake', strength: 0.45 + rand() * 0.2, height: h } };
  }
  // Picture days; Saturday is on the light table and a little bigger.
  const big = weekday === 6;
  const pieces = (big ? 6 : 4) + Math.floor(rand() * 3);
  const slots = growPicture(rand, pieces);
  const shapes = [...new Set(slots.map((s) => s.shape))] as ShapeId[];
  return {
    id,
    title,
    emoji: PICTURE_EMOJI[Math.floor(rand() * PICTURE_EMOJI.length)] ?? '🌟',
    shapes,
    goal: { kind: 'pattern', slots },
    ...(big ? { light: 'lightTable' as const } : {}),
  };
}

// ---------- Results ----------

/** Stars per day, e.g. { "2026-12-10": 3 }. */
export type DailyResults = Record<string, number>;

export function parseDaily(raw: string | null): DailyResults {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object') return {};
    const out: DailyResults = {};
    for (const [k, n] of Object.entries(v as Record<string, unknown>)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(k) && typeof n === 'number' && n >= 1 && n <= 3) out[k] = Math.round(n);
    }
    return out;
  } catch {
    return {};
  }
}

export function loadDaily(): DailyResults {
  try {
    return parseDaily(localStorage.getItem(DAILY_KEY));
  } catch {
    return {};
  }
}

/** Keep the best stars for a day, and only the most recent days. */
export function recordDaily(r: DailyResults, day: string, stars: number): DailyResults {
  const next = { ...r, [day]: Math.max(r[day] ?? 0, stars) };
  const days = Object.keys(next).sort().reverse();
  for (const d of days.slice(KEEP_DAYS)) delete next[d];
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
  return next;
}
