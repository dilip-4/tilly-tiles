export type ColorId = 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'clear';

export interface TileColor {
  id: ColorId;
  /** UI / scattering colour (sRGB). */
  hex: string;
  /**
   * Light filter of the plastic (sRGB, per channel transmittance for the thin window).
   * Thicker parts (frame, ridges) and grazing angles raise it to a higher power.
   */
  filter: [number, number, number];
}

export const PALETTE: TileColor[] = [
  { id: 'red', hex: '#ff2d4a', filter: [1.0, 0.3, 0.38] },
  { id: 'orange', hex: '#ff8a1c', filter: [1.0, 0.62, 0.2] },
  { id: 'yellow', hex: '#ffd21c', filter: [1.0, 0.9, 0.25] },
  { id: 'green', hex: '#2fd35a', filter: [0.36, 0.9, 0.45] },
  { id: 'blue', hex: '#1f8bff', filter: [0.3, 0.66, 1.0] },
  { id: 'purple', hex: '#8f4dff', filter: [0.66, 0.44, 1.0] },
  { id: 'clear', hex: '#dfe9f2', filter: [0.93, 0.96, 0.99] },
];

export const COLOR_BY_ID: Record<ColorId, TileColor> = Object.fromEntries(PALETTE.map((c) => [c.id, c])) as Record<ColorId, TileColor>;
