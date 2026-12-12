/**
 * Counting stages (no Three.js): how many tiles of each colour a picture asks
 * for, and how the tiles on the table compare.
 */
import type { ColorId } from '../tiles/palette';

export interface RecipeRow {
  color: ColorId;
  want: number;
  have: number;
}

/**
 * One row per colour asked for, in the order the picture first uses it, then a
 * row for any colour on the table that isn't wanted at all.
 */
export function tally(picture: readonly { color: ColorId }[], table: readonly { color: ColorId }[]): RecipeRow[] {
  const rows = new Map<ColorId, RecipeRow>();
  const row = (color: ColorId): RecipeRow => {
    let r = rows.get(color);
    if (!r) rows.set(color, (r = { color, want: 0, have: 0 }));
    return r;
  };
  for (const s of picture) row(s.color).want++;
  for (const t of table) row(t.color).have++;
  return [...rows.values()];
}

export const tooMany = (rows: readonly RecipeRow[]): RecipeRow | undefined => rows.find((r) => r.have > r.want);
export const stillNeeded = (rows: readonly RecipeRow[]): RecipeRow | undefined => rows.find((r) => r.have < r.want);
export const exact = (rows: readonly RecipeRow[]): boolean => rows.every((r) => r.have === r.want);
