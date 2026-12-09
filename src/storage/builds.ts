import type { BuildSnapshot } from '../tiles/TileManager';

/** A saved build: the tiles and joins, plus a small picture of it. */
export interface SavedBuild {
  id: string;
  /** Saved at (ms since 1970). */
  at: number;
  /** JPEG data URL. */
  thumb: string;
  build: BuildSnapshot;
}

const KEY = 'tilly.builds';
export const MAX_BUILDS = 12;

function isBuild(v: unknown): v is SavedBuild {
  const b = v as SavedBuild;
  return (
    !!b &&
    typeof b.id === 'string' &&
    typeof b.at === 'number' &&
    typeof b.thumb === 'string' &&
    !!b.build &&
    Array.isArray(b.build.tiles) &&
    Array.isArray(b.build.connections)
  );
}

export function parseBuilds(raw: string | null): SavedBuild[] {
  if (!raw) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter(isBuild).slice(0, MAX_BUILDS) : [];
  } catch {
    return [];
  }
}

export function loadBuilds(): SavedBuild[] {
  try {
    return parseBuilds(localStorage.getItem(KEY));
  } catch {
    return [];
  }
}

/** Write the list; false if the device is out of room. */
function store(list: SavedBuild[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** Add a build at the front. Returns the new list, or null when full / no room. */
export function addBuild(list: SavedBuild[], build: BuildSnapshot, thumb: string, now = Date.now()): SavedBuild[] | null {
  if (list.length >= MAX_BUILDS) return null;
  const next = [{ id: `b${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: now, thumb, build }, ...list];
  return store(next) ? next : null;
}

export function removeBuild(list: SavedBuild[], id: string): SavedBuild[] {
  const next = list.filter((b) => b.id !== id);
  store(next);
  return next;
}
