/**
 * Adventure mode: worlds of small building challenges, in order of difficulty.
 * Each stage is plain data; the checks live in StageRunner (and are tested).
 */
import type { LightModeId } from '../config';
import type { ShapeId } from '../tiles/shapes';
import { centered, hexCorners, mirrored, rect, rt, sq, tri, type Slot } from './layout';
import { arch, brokenBridge, humpBridge, plankBridge, towerBridge, tunnel } from './bridges';
import type { Crossing } from './crossing';
import { bigSquare, catFace, crown, fish as fishShadow, house as houseShadow, kite, mountains, type Caster } from './shadows';
import { bus, boat, car, dog, doubleDecker, elephant, fish, frog, mouse, plane, rocket, train, turtle, type ModelPiece } from './models';

const H = Math.sqrt(3) / 2;

export type Goal =
  /** Fill every outline on the table (any colours; matching colours = bonus star). */
  | {
      kind: 'pattern';
      slots: Slot[];
      /** The first `given` pieces are already on the table. */
      given?: number;
      /** The picture is the same on both sides of a line; outlines don't give the colours away. */
      mirror?: 'side' | 'water';
      /**
       * Any colour may go anywhere, but the table must hold exactly as many of
       * each colour as the picture uses (never one too many = bonus star).
       */
      count?: boolean;
    }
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
  /** Fill every see-through tile of a 3D model (an animal or a vehicle); matching colours = bonus star. */
  | {
      kind: 'model';
      pieces: ModelPiece[];
      /**
       * A bridge or an arch: somebody crosses it once it's done. Its tiles stay
       * put until the last one is in, because half an arch can't stand.
       */
      crossing?: Crossing;
    }
  /**
   * Get somebody over the river with any tiles; `given` ones are there already.
   * Room for the boat underneath = bonus star.
   */
  | { kind: 'bridge'; crossing: Crossing; given: ModelPiece[] }
  /**
   * Stand tiles between a lamp and a wall so their shadows make the picture.
   * Matching colours = bonus star; a `secret` picture is one plain shape, and
   * its bonus is for using no more tiles than it needs.
   */
  | { kind: 'shadow'; picture: Caster[]; secret?: boolean };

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

/** One half is there, the child adds the other. */
const mirror = (across: 'side' | 'water', given: Slot[], middle: Slot[] = []): Goal => ({ kind: 'pattern', mirror: across, ...mirrored(across, given, middle) });

/** Use exactly this many of each colour, anywhere in the picture. */
const count = (slots: Slot[]): Goal => ({ kind: 'pattern', count: true, slots: centered(slots) });

/** Stairs of 1, 2, 3 and 4 squares, a colour per step. */
const stairs = (): Slot[] => (['red', 'yellow', 'green', 'blue'] as const).flatMap((c, x) => Array.from({ length: x + 1 }, (_, y) => sq(c, x, y)));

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
    id: 'mirror',
    name: 'Mirror Magic',
    emoji: '🪞',
    color: '#19b8c9',
    stages: [
      {
        id: 'mirror-1',
        title: 'Mirror house',
        emoji: '🏡',
        shapes: ['square', 'rightTriangle'],
        goal: mirror('side', [sq('yellow', -1, 0), rt('red', 0, 1, -1, 0, 0, 1)]),
      },
      {
        id: 'mirror-2',
        title: 'Diamond',
        emoji: '💎',
        shapes: ['rightTriangle'],
        goal: mirror('side', [rt('blue', 0, 0, -1, 0, 0, 1), rt('purple', 0, 0, -1, 0, 0, -1)]),
      },
      {
        id: 'mirror-3',
        title: 'Robot',
        emoji: '🤖',
        shapes: ['square', 'rectangle'],
        goal: mirror('side', [sq('blue', -1, 0), rect('red', -2, -1), sq('orange', -1, -1)], [rect('yellow', -1, 1, false)]),
      },
      {
        id: 'mirror-4',
        title: 'Crown',
        emoji: '👑',
        shapes: ['square', 'triangle'],
        goal: mirror('side', [sq('yellow', -1, 0), sq('orange', -2, 0), tri('red', -2, 1, -1, 1), tri('purple', -1, 1, 0, 1)]),
      },
      {
        id: 'mirror-5',
        title: 'Castle',
        emoji: '🏰',
        shapes: ['square', 'triangle', 'rightTriangle', 'rectangle'],
        goal: mirror('side', [sq('green', -1, 0), rect('purple', -2, 0), rt('orange', -1, 1, 1, 0, 0, 1), tri('red', -2, 2, -1, 2)]),
      },
      {
        id: 'mirror-6',
        title: 'Boat on the lake',
        emoji: '⛵',
        shapes: ['square', 'triangle', 'rightTriangle'],
        goal: mirror('water', [sq('red', -0.5, 0), rt('orange', -0.5, 1, -1, 0, 0, -1), rt('orange', 0.5, 1, 1, 0, 0, -1), tri('yellow', -0.5, 1, 0.5, 1)]),
      },
      {
        id: 'mirror-7',
        title: 'Mountain lake',
        emoji: '🏔️',
        shapes: ['triangle'],
        goal: mirror('water', [tri('green', -1, 0, 0, 0), tri('blue', 0, 0, 1, 0), tri('purple', 0.5, H, -0.5, H), tri('red', -0.5, H, 0.5, H)]),
      },
    ],
  },
  {
    id: 'count',
    name: 'Count & Colour',
    emoji: '🔢',
    color: '#e0459b',
    stages: [
      { id: 'count-1', title: 'Caterpillar', emoji: '🐛', shapes: ['square'], goal: count([sq('green', 0, 0), sq('green', 1, 0), sq('green', 2, 0)]) },
      { id: 'count-2', title: 'Window', emoji: '🪟', shapes: ['square'], goal: count([sq('red', 0, 0), sq('blue', 1, 0), sq('blue', 0, 1), sq('red', 1, 1)]) },
      {
        id: 'count-3',
        title: 'Daisy',
        emoji: '🌼',
        shapes: ['square', 'triangle'],
        goal: count([sq('yellow', 0, 0), tri('red', 0, 1, 1, 1), tri('red', 1, 0, 0, 0), tri('red', 0, 0, 0, 1), tri('red', 1, 1, 1, 0)]),
      },
      {
        id: 'count-4',
        title: 'Snake',
        emoji: '🐍',
        shapes: ['square'],
        goal: count([sq('green', 0, 0), sq('yellow', 1, 0), sq('green', 1, 1), sq('yellow', 2, 1), sq('green', 2, 2), sq('orange', 3, 2)]),
      },
      {
        id: 'count-5',
        title: 'Pizza',
        emoji: '🍕',
        shapes: ['triangle'],
        goal: count(hexagon().map((s, i) => ({ ...s, color: i % 2 ? 'yellow' : 'red' }))),
      },
      {
        id: 'count-6',
        title: 'Birthday cake',
        emoji: '🎂',
        shapes: ['square', 'triangle'],
        goal: count([
          sq('purple', 0, 0),
          sq('purple', 1, 0),
          sq('purple', 2, 0),
          sq('red', 0, 1),
          sq('purple', 1, 1),
          sq('red', 2, 1),
          tri('yellow', 0, 2, 1, 2),
          tri('yellow', 1, 2, 2, 2),
          tri('yellow', 2, 2, 3, 2),
        ]),
      },
      { id: 'count-7', title: 'Count to ten', emoji: '🪜', shapes: ['square'], goal: count(stairs()) },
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
    id: 'vehicles',
    name: 'Vehicle Builders',
    emoji: '🚗',
    color: '#ff5a3c',
    stages: [
      { id: 'vehicle-1', title: 'Car', emoji: '🚗', shapes: ['square', 'wheels'], goal: { kind: 'model', pieces: car() } },
      { id: 'vehicle-2', title: 'Bus', emoji: '🚌', shapes: ['square', 'rectangle', 'wheels'], goal: { kind: 'model', pieces: bus() } },
      { id: 'vehicle-3', title: 'Boat', emoji: '⛵', shapes: ['square', 'triangle', 'rectangle'], goal: { kind: 'model', pieces: boat() } },
      { id: 'vehicle-4', title: 'Plane', emoji: '✈️', shapes: ['square', 'triangle', 'wheels'], goal: { kind: 'model', pieces: plane() } },
      { id: 'vehicle-5', title: 'Big bus', emoji: '🚍', shapes: ['square', 'rectangle', 'wheels'], goal: { kind: 'model', pieces: doubleDecker() } },
      { id: 'vehicle-6', title: 'Train', emoji: '🚂', shapes: ['square', 'rectangle', 'wheels'], goal: { kind: 'model', pieces: train() } },
      { id: 'vehicle-7', title: 'Space rocket', emoji: '🚀', shapes: ['square', 'triangle', 'rightTriangle', 'rectangle'], goal: { kind: 'model', pieces: rocket() } },
    ],
  },
  {
    id: 'bridges',
    name: 'Bridges & Arches',
    emoji: '🌉',
    color: '#b8763a',
    stages: [
      { id: 'bridge-1', title: 'Plank bridge', emoji: '🪵', shapes: ['square'], goal: { kind: 'model', pieces: plankBridge(), crossing: { who: 'cat', way: 'over' } } },
      { id: 'bridge-2', title: 'Hill bridge', emoji: '⛰️', shapes: ['rectangle'], goal: { kind: 'model', pieces: humpBridge(), crossing: { who: 'dog', way: 'over', boat: true } } },
      { id: 'bridge-3', title: 'Arch', emoji: '🐇', shapes: ['square'], goal: { kind: 'model', pieces: arch(), crossing: { who: 'bunny', way: 'under' } } },
      { id: 'bridge-4', title: 'Tunnel', emoji: '🚇', shapes: ['square'], goal: { kind: 'model', pieces: tunnel(), crossing: { who: 'boy', way: 'under' } } },
      { id: 'bridge-5', title: 'Tower bridge', emoji: '🌉', shapes: ['square', 'rectangle'], goal: { kind: 'model', pieces: towerBridge(), crossing: { who: 'girl', way: 'over', boat: true } } },
      { id: 'bridge-6', title: 'Broken bridge', emoji: '🚧', shapes: ['square', 'triangle', 'rectangle'], goal: { kind: 'bridge', given: brokenBridge(), crossing: { who: 'dog', way: 'over', boat: true } } },
      { id: 'bridge-7', title: 'Your own bridge', emoji: '🏞️', goal: { kind: 'bridge', given: [], crossing: { who: 'cat', way: 'over', boat: true } } },
    ],
  },
  {
    id: 'shadow',
    name: 'Shadow Shapes',
    emoji: '🔦',
    color: '#6b5bd2',
    stages: [
      { id: 'shadow-1', title: 'Big square', emoji: '🟦', light: 'evening', shapes: ['square'], goal: { kind: 'shadow', picture: bigSquare() } },
      { id: 'shadow-2', title: 'Mountains', emoji: '⛰️', light: 'evening', shapes: ['triangle'], goal: { kind: 'shadow', picture: mountains() } },
      { id: 'shadow-3', title: 'Kite', emoji: '🪁', light: 'evening', shapes: ['square', 'triangle'], goal: { kind: 'shadow', picture: kite() } },
      { id: 'shadow-4', title: 'House', emoji: '🏠', light: 'evening', shapes: ['square', 'rectangle'], goal: { kind: 'shadow', picture: houseShadow() } },
      { id: 'shadow-5', title: 'Fish', emoji: '🐠', light: 'evening', shapes: ['square', 'triangle'], goal: { kind: 'shadow', picture: fishShadow(), secret: true } },
      { id: 'shadow-6', title: 'Crown', emoji: '👑', light: 'evening', shapes: ['triangle', 'rightTriangle'], goal: { kind: 'shadow', picture: crown(), secret: true } },
      { id: 'shadow-7', title: 'Cat', emoji: '🐱', light: 'evening', shapes: ['square', 'rightTriangle'], goal: { kind: 'shadow', picture: catFace(), secret: true } },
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
