import { AUDIO } from '../config';

/** User preferences, kept on the device only. */
export interface Settings {
  sound: boolean;
  volume: number;
  bedtime: boolean;
  vibration: boolean;
  /** Shaking the device starts a quake (grown-ups turn this on). */
  shake: boolean;
}

const KEY = 'tilly.settings';

export const DEFAULT_SETTINGS: Settings = {
  sound: true,
  volume: AUDIO.defaultVolume,
  bedtime: false,
  vibration: true,
  shake: false,
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const v = JSON.parse(raw) as Partial<Settings>;
    return {
      sound: typeof v.sound === 'boolean' ? v.sound : DEFAULT_SETTINGS.sound,
      volume: typeof v.volume === 'number' && v.volume >= 0 && v.volume <= 1 ? v.volume : DEFAULT_SETTINGS.volume,
      bedtime: typeof v.bedtime === 'boolean' ? v.bedtime : DEFAULT_SETTINGS.bedtime,
      vibration: typeof v.vibration === 'boolean' ? v.vibration : DEFAULT_SETTINGS.vibration,
      shake: typeof v.shake === 'boolean' ? v.shake : DEFAULT_SETTINGS.shake,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}
