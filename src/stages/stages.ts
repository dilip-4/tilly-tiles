/**
 * Adventure mode: worlds of small building challenges, in order of difficulty.
 * Each stage is plain data; the checks live in StageRunner (and are tested).
 */
import type { LightModeId } from '../config';
import type { ShapeId } from '../tiles/shapes';
import { centered, hexCorners, rect, rt, sq, tri, type Slot } from './layout';
import { dog, elephant, fish, frog, mouse, turtle, type ModelPiece } from './models';

const H = Math.sqrt(3) / 2;

export type Goal =
  /** Fill every outline on the table (any colours; matching colours = bonus star). */
  | { kind: 'pattern'; slots: Slot[] }
  /** A flat net is on the table: fold it into a closed shape (no tile popping off = bonus star). */
  | { kind: 'fold'; target: string; start: Slot[] }
  /** Build a closed shape from scratch; the hint shows its net (4+ colours = bonus star). */
  | { kind: 'shape'; target: string; net: Slot[] }
  /** Build up to the star line; the higher line is the bonus star. */
  | { kind: 'tower'; height: number; bonus: number }
  /**
   * Build it (tall enough and/or a closed shape), then press Quake: it has to
   * still be standing afterwards. Nothing coming apart = bonus star.
   */
  | { kind: 'quake'; strength: number; height?: number; shape?: string; net?: Slot[] }
  /** Fill every see-through tile of a 3D model (an animal); matching colours = bonus star. */
  | { kind: 'model'; pieces: ModelPiece[] };

export interface StageDef {
  id: string;
  /** Short name for grown-ups (aria labels); kids go by the picture. */
  title: string;
  emoji: string;
  goal: Goal;
  /** Shapes offered in the tray (default: all). */
  shapes?: ShapeId[];
  /** Light mode while playing this stage. */
  light?: LightModeId;
}

export interface WorldDef {
  id: string;
  name: string;
  emoji: string;
  /** Accent colour of the world on the map. */
  color: string;
  stages: StageDef[];
  /** Not playable yet (needs a later feature). */
  soon?: boolean;
}

/** Stages of the world before must be finished to open a world. */
export const STAGES_TO_UNLOCK_NEXT_WORLD = 3;

// ---------- Nets (flat layouts that fold into shapes) ----------

const cubeCross = (): Slot[] =>
  centered([
    sq('blue', 0, 0),
    sq('red', 1, 0),
    sq('yellow', -1, 0),
    sq('green', 0, -1),
    sq('orange', 0, 1),
    sq('purple', 0, 2),
  ]);

const cubeStairs = (): Slot[] =>
  centered([
    sq('red', 0, 0),
    sq('orange', 1, 0),
    sq('yellow', 2, 0),
    sq('green', 3, 0),
    sq('blue', 1, 1),
    sq('purple', 2, -1),
  ]);

const tetraNet = (): Slot[] =>
  centered([
    tri('yellow', 0, 0, 1, 0),
    tri('red', 1, 0, 0, 0),
    tri('blue', 0.5, H, 1, 0),
    tri('green', 0, 0, 0.5, H),
  ]);

const squarePyramidNet = (): Slot[] =>
  centered([
    sq('blue', 0, 0),
    tri('red', 0, 1, 1, 1),
    tri('yellow', 1, 0, 0, 0),
    tri('green', 0, 0, 0, 1),
    tri('purple', 1, 1, 1, 0),
  ]);

const tentNet = (): Slot[] =>
  centered([
    sq('green', 0, -1),
    sq('blue', 0, 0),
    sq('green', 0, 1),
    tri('orange', 0, 0, 0, 1),
    tri('orange', 1, 1, 1, 0),
  ]);

const boxNet = (): Slot[] =>
  centered([
    rect('purple', 0, 0),
    rect('blue', 1, 0),
    rect('purple', 2, 0),
    rect('blue', 3, 0),
    sq('yellow', 1, 2),
    sq('yellow', 1, -1),
  ]);

// ---------- Pictures ----------

const hexagon = (): Slot[] => {
  const c = hexCorners();
  const colors = ['red', 'orange', 'yellow', 'green', 'blue', 'purple'] as const;
  return c.map((p, k) => {
    const q = c[(k + 1) % 6] as [number, number];
    return tri(colors[k] ?? 'red', p[0], p[1], q[0], q[1]);
  });
};

const sun = (): Slot[] => {
  const c = hexCorners();
  const rays = c.map((p, k) => {
    const q = c[(k + 1) % 6] as [number, number];
    return tri(k % 2 ? 'orange' : 'yellow', q[0], q[1], p[0], p[1]);
  });
  return [...hexagon().map((s) => ({ ...s, color: 'yellow' as const })), ...rays];
};

const tree = (): Slot[] => [
  sq('orange', 0, 0),
  // Bottom row of the canopy: up, down, up, down, up.
  tri('green', -1, 1, 0, 1),
  tri('green', 0.5, 1 + H, -0.5, 1 + H),
  tri('green', 0, 1, 1, 1),
  tri('green', 1.5, 1 + H, 0.5, 1 + H),
  tri('green', 1, 1, 2, 1),
  // Middle row.
  tri('green', -0.5, 1 + H, 0.5, 1 + H),
  tri('green', 1, 1 + 2 * H, 0, 1 + 2 * H),
  tri('green', 0.5, 1 + H, 1.5, 1 + H),
  // Top.
  tri('yellow', 0, 1 + 2 * H, 1, 1 + 2 * H),
];

export const WORLDS: WorldDef[] = [
  {
    id: 'flat',
    name: 'Picture Puzzles',
    emoji: '🧩',
    color: '#ff8a1c',
    stages: [
      { id: 'flat-1', title: 'Two friends', emoji: '👫', shapes: ['square'], goal: { kind: 'pattern', slots: centered([sq('red', 0, 0), sq('blue', 1, 0)]) } },
      {
        id: 'flat-2',
        title: 'Little train',
        emoji: '🚂',
        shapes: ['square'],
        goal: { kind: 'pattern', slots: centered([sq('red', 0, 0), sq('yellow', 1, 0), sq('green', 2, 0)]) },
      },
      { id: 'flat-3', title: 'House', emoji: '🏠', shapes: ['square', 'triangle'], goal: { kind: 'pattern', slots: centered([sq('yellow', 0, 0), tri('red', 0, 1, 1, 1)]) } },
      {
        id: 'flat-4',
        title: 'Big square',
        emoji: '🟦',
        shapes: ['square'],
        goal: { kind: 'pattern', slots: centered([sq('blue', 0, 0), sq('green', 1, 0), sq('yellow', 0, 1), sq('red', 1, 1)]) },
      },
      {
        id: 'flat-5',
        title: 'Ice cream',
        emoji: '🍦',
        shapes: ['square', 'triangle'],
        goal: { kind: 'pattern', slots: centered([tri('orange', 1, 0, 0, 0), sq('purple', 0, 0), sq('red', 0, 1)]) },
      },
      {
        id: 'flat-6',
        title: 'Rocket',
        emoji: '🚀',
        shapes: ['rectangle', 'triangle', 'rightTriangle'],
        goal: {
          kind: 'pattern',
          slots: centered([rect('blue', 0, 0), tri('red', 0, 2, 1, 2), rt('orange', 0, 0, -1, 0, 0, 1), rt('orange', 1, 0, 1, 0, 0, 1)]),
        },
      },
    ],
  },
  {
    id: 'fold',
    name: 'Fold It',
    emoji: '📦',
    color: '#1f8bff',
    stages: [
      { id: 'fold-1', title: 'Fold a pyramid', emoji: '🔺', goal: { kind: 'fold', target: 'pyramid', start: tetraNet() } },
      { id: 'fold-2', title: 'Fold a cube', emoji: '🧊', goal: { kind: 'fold', target: 'cube', start: cubeCross() } },
      { id: 'fold-3', title: 'Fold a tent', emoji: '⛺', goal: { kind: 'fold', target: 'tent', start: tentNet() } },
      { id: 'fold-4', title: 'Fold a big pyramid', emoji: '🗻', goal: { kind: 'fold', target: 'pyramid', start: squarePyramidNet() } },
      { id: 'fold-5', title: 'Fold a box', emoji: '🎁', goal: { kind: 'fold', target: 'box', start: boxNet() } },
      { id: 'fold-6', title: 'Tricky cube', emoji: '🎲', goal: { kind: 'fold', target: 'cube', start: cubeStairs() } },
    ],
  },
  {
    id: 'tall',
    name: 'Up, Up, Up',
    emoji: '🏰',
    color: '#2fd35a',
    stages: [
      { id: 'tall-1', title: 'Stand it up', emoji: '🧍', shapes: ['square', 'rectangle'], goal: { kind: 'tower', height: 0.9, bonus: 1.9 } },
      { id: 'tall-2', title: 'Two high', emoji: '🗼', goal: { kind: 'tower', height: 1.9, bonus: 2.9 } },
      { id: 'tall-3', title: 'Three high', emoji: '🏯', goal: { kind: 'tower', height: 2.9, bonus: 3.9 } },
      { id: 'tall-4', title: 'Super tower', emoji: '🏙️', goal: { kind: 'tower', height: 3.9, bonus: 4.9 } },
      { id: 'tall-5', title: 'Sky tower', emoji: '☁️', goal: { kind: 'tower', height: 4.9, bonus: 5.9 } },
    ],
  },
  {
    id: 'make',
    name: 'Shape Makers',
    emoji: '🔨',
    color: '#8f4dff',
    stages: [
      { id: 'make-1', title: 'Make a pyramid', emoji: '🔺', shapes: ['triangle'], goal: { kind: 'shape', target: 'pyramid', net: tetraNet() } },
      { id: 'make-2', title: 'Make a cube', emoji: '🧊', shapes: ['square'], goal: { kind: 'shape', target: 'cube', net: cubeCross() } },
      { id: 'make-3', title: 'Make a tent', emoji: '⛺', shapes: ['square', 'triangle'], goal: { kind: 'shape', target: 'tent', net: tentNet() } },
      { id: 'make-4', title: 'Make a big pyramid', emoji: '🗻', shapes: ['square', 'triangle'], goal: { kind: 'shape', target: 'pyramid', net: squarePyramidNet() } },
      { id: 'make-5', title: 'Make a box', emoji: '🎁', shapes: ['square', 'rectangle'], goal: { kind: 'shape', target: 'box', net: boxNet() } },
    ],
  },
  {
    id: 'animals',
    name: 'Animal Builders',
    emoji: '🐾',
    color: '#2fb36a',
    stages: [
      { id: 'animal-1', title: 'Turtle', emoji: '🐢', shapes: ['square', 'triangle'], goal: { kind: 'model', pieces: turtle() } },
      { id: 'animal-2', title: 'Mouse', emoji: '🐭', shapes: ['triangle', 'rightTriangle'], goal: { kind: 'model', pieces: mouse() } },
      { id: 'animal-3', title: 'Frog', emoji: '🐸', shapes: ['square', 'rightTriangle'], goal: { kind: 'model', pieces: frog() } },
      { id: 'animal-4', title: 'Fish', emoji: '🐟', shapes: ['square', 'triangle', 'rightTriangle'], goal: { kind: 'model', pieces: fish() } },
      { id: 'animal-5', title: 'Dog', emoji: '🐶', goal: { kind: 'model', pieces: dog() } },
      { id: 'animal-6', title: 'Elephant', emoji: '🐘', shapes: ['square', 'triangle', 'rectangle'], goal: { kind: 'model', pieces: elephant() } },
    ],
  },
  {
    id: 'glow',
    name: 'Light Table Art',
    emoji: '🌈',
    color: '#ffd21c',
    stages: [
      {
        id: 'glow-1',
        title: 'Flower',
        emoji: '🌸',
        light: 'lightTable',
        shapes: ['square', 'triangle'],
        goal: { kind: 'pattern', slots: centered([sq('yellow', 0, 0), tri('red', 0, 1, 1, 1), tri('red', 1, 0, 0, 0), tri('purple', 0, 0, 0, 1), tri('purple', 1, 1, 1, 0)]) },
      },
      { id: 'glow-2', title: 'Rainbow hexagon', emoji: '⬡', light: 'lightTable', shapes: ['triangle'], goal: { kind: 'pattern', slots: centered(hexagon()) } },
      {
        id: 'glow-3',
        title: 'Butterfly',
        emoji: '🦋',
        light: 'lightTable',
        shapes: ['square', 'triangle', 'rectangle', 'rightTriangle'],
        goal: {
          kind: 'pattern',
          slots: centered([
            rect('purple', 0, 0),
            sq('blue', -1, 1),
            sq('blue', 1, 1),
            rt('green', 0, 1, -1, 0, 0, -1),
            rt('green', 1, 1, 1, 0, 0, -1),
            tri('red', -1, 2, 0, 2),
            tri('red', 1, 2, 2, 2),
          ]),
        },
      },
      { id: 'glow-4', title: 'Tree', emoji: '🌲', light: 'lightTable', shapes: ['square', 'triangle'], goal: { kind: 'pattern', slots: centered(tree()) } },
      { id: 'glow-5', title: 'Sunshine', emoji: '☀️', light: 'lightTable', shapes: ['triangle'], goal: { kind: 'pattern', slots: centered(sun()) } },
    ],
  },
  {
    id: 'shake',
    name: 'Shake Survivors',
    emoji: '🌋',
    color: '#ff2d4a',
    stages: [
      { id: 'shake-1', title: 'Wobbly friend', emoji: '🧍', shapes: ['square', 'rectangle'], goal: { kind: 'quake', strength: 0.45, height: 0.9 } },
      { id: 'shake-2', title: 'Strong cube', emoji: '🧊', shapes: ['square'], goal: { kind: 'quake', strength: 0.6, shape: 'cube', net: cubeCross() } },
      { id: 'shake-3', title: 'Pyramid power', emoji: '🔺', shapes: ['triangle'], goal: { kind: 'quake', strength: 0.7, shape: 'pyramid', net: tetraNet() } },
      { id: 'shake-4', title: 'Quake tower', emoji: '🗼', goal: { kind: 'quake', strength: 0.6, height: 1.9 } },
      { id: 'shake-5', title: 'Mega quake', emoji: '🏯', goal: { kind: 'quake', strength: 0.85, height: 2.9 } },
    ],
  },
];

export const ALL_STAGES: StageDef[] = WORLDS.flatMap((w) => w.stages);

export function findStage(id: string): { world: WorldDef; stage: StageDef; index: number } | null {
  for (const world of WORLDS) {
    const index = world.stages.findIndex((s) => s.id === id);
    const stage = world.stages[index];
    if (stage) return { world, stage, index };
  }
  return null;
}

/** The stage after `id` (next in its world, else the first of the next world), if any. */
export function nextStage(id: string): StageDef | null {
  const i = ALL_STAGES.findIndex((s) => s.id === id);
  return i >= 0 ? (ALL_STAGES[i + 1] ?? null) : null;
}
