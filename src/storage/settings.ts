import { AUDIO } from '../config';

/** User preferences, kept on the device only. */
export interface Settings {
  sound: boolean;
  volume: number;
  bedtime: boolean;
  vibration: boolean;
  /** Shaking the device starts a quake (grown-ups turn this on). */
  shake: boolean;
  /** Say a tile's colour and shape aloud when it is tapped or picked. */
  speech: boolean;
  /** Colour-blind help: a symbol on every tile, one per colour. */
  symbols: boolean;
  /** Clear all and settings need a long press. */
  childLock: boolean;
  /** Minutes before a gentle "time for a break" (0 = off). */
  screenTime: number;
  /** Send anonymous play counts to the game's owner (only in builds that have somewhere to send them). */
  stats: boolean;
}

const KEY = 'tilly.settings';

export const SCREEN_TIME_CHOICES = [0, 15, 30, 45, 60] as const;

export const DEFAULT_SETTINGS: Settings = {
  sound: true,
  volume: AUDIO.defaultVolume,
  bedtime: false,
  vibration: true,
  shake: false,
  speech: true,
  symbols: false,
  childLock: true,
  screenTime: 0,
  stats: true,
};

const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);

/** Read saved settings, keeping only valid values. */
export function parseSettings(raw: string | null): Settings {
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof Settings, unknown>>;
    const d = DEFAULT_SETTINGS;
    return {
      sound: bool(v.sound, d.sound),
      volume: typeof v.volume === 'number' && v.volume >= 0 && v.volume <= 1 ? v.volume : d.volume,
      bedtime: bool(v.bedtime, d.bedtime),
      vibration: bool(v.vibration, d.vibration),
      shake: bool(v.shake, d.shake),
      speech: bool(v.speech, d.speech),
      symbols: bool(v.symbols, d.symbols),
      childLock: bool(v.childLock, d.childLock),
      screenTime: (SCREEN_TIME_CHOICES as readonly unknown[]).includes(v.screenTime) ? (v.screenTime as number) : d.screenTime,
      stats: bool(v.stats, d.stats),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** The browser itself says: don't track (Global Privacy Control). That always wins. */
export const privacySignal = (): boolean =>
  typeof navigator !== 'undefined' && (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;

export function loadSettings(): Settings {
  let s: Settings;
  try {
    s = parseSettings(localStorage.getItem(KEY));
  } catch {
    s = { ...DEFAULT_SETTINGS };
  }
  if (privacySignal()) s.stats = false;
  return s;
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}
