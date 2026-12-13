import { clampLevel } from './guidedLevels';

const GUIDED_PREFS_KEY = 'mahjong_guided_prefs_v1';

export type GuidedTimer = 0 | 10 | 20 | 30;

export interface GuidedPrefs {
  /** Guided ladder level, 1-9: a win moves it up, a loss down. */
  level: number;
  timer: GuidedTimer;
}

export const DEFAULT_GUIDED_PREFS: GuidedPrefs = { level: 1, timer: 0 };

/** The guided hand's level and last picked timer, or the defaults. */
export function readGuidedPrefs(): GuidedPrefs {
  if (typeof window === 'undefined') return DEFAULT_GUIDED_PREFS;
  try {
    const raw = JSON.parse(localStorage.getItem(GUIDED_PREFS_KEY) ?? 'null');
    const level = raw?.level === undefined ? DEFAULT_GUIDED_PREFS.level : clampLevel(raw.level);
    const timer = [0, 10, 20, 30].includes(raw?.timer) ? raw.timer : DEFAULT_GUIDED_PREFS.timer;
    return { level, timer };
  } catch {
    return DEFAULT_GUIDED_PREFS;
  }
}

export function saveGuidedPrefs(prefs: GuidedPrefs): void {
  try {
    localStorage.setItem(GUIDED_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* ignore quota / private mode */
  }
}
