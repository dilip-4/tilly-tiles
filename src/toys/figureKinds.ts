/** The little characters, and the space each one takes up. */
export type FigureKind = 'girl' | 'boy' | 'dog' | 'cat' | 'bunny';
export const FIGURE_ORDER: FigureKind[] = ['girl', 'boy', 'dog', 'cat', 'bunny'];
export const isFigure = (k: unknown): k is FigureKind => typeof k === 'string' && (FIGURE_ORDER as string[]).includes(k);

export const FIGURES: Record<FigureKind, { emoji: string; radius: number; height: number }> = {
  girl: { emoji: '👧', radius: 0.17, height: 0.74 },
  boy: { emoji: '👦', radius: 0.17, height: 0.74 },
  dog: { emoji: '🐶', radius: 0.19, height: 0.5 },
  cat: { emoji: '🐱', radius: 0.19, height: 0.5 },
  bunny: { emoji: '🐰', radius: 0.17, height: 0.5 },
};
