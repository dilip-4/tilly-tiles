import type { Browser, DeviceKind, Place } from './protocol';

/** What the admin page shows: only totals, never one device's story. */
export interface Report {
  days: number;
  /** Devices that played today, in the last 7 and the last 30 days. */
  active: { today: number; week: number; month: number };
  totals: { devices: number; fresh: number; visits: number; sec: Record<Place, number> };
  /** One row per day, oldest first, with no gaps. */
  daily: { day: string; devices: number; fresh: number; visits: number; sec: number }[];
  /** Devices that went to each place at all. */
  places: { place: Place; devices: number }[];
  stages: { stage: string; devices: number; starts: number; done: number; hints: number; stars: number; sec: number }[];
  devices: { kind: DeviceKind; browser: Browser; devices: number; fps: number | null; measured: number; slow: number }[];
  errors: { message: string; times: number; devices: number; last: number; versions: string; browsers: string }[];
}

/** Below this many frames a second the game feels jerky. */
export const SLOW_FPS = 25;
export const RANGES = [1, 7, 30, 90] as const;
/** Everything older than this is deleted by itself. */
export const KEEP_DAYS = 90;
