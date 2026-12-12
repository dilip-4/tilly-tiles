/**
 * All tuning constants live here. World units: 1 unit = one square tile edge
 * (a real tile is ~7.5 cm, so 1 unit ≈ 7.5 cm; gravity is scaled in later phases).
 */

export const WORLD = {
  /** Radius of the round play table, in tile units. */
  tableRadius: 28,
  /** Thickness of the table slab. */
  tableThickness: 0.6,
  /** Soft limit for where the camera target may wander. */
  targetBounds: 22,
} as const;

export const CAMERA = {
  fov: 45,
  near: 0.05,
  far: 400,
  /** Default view: spherical coords around the target. Angles in radians. */
  defaultTheta: Math.PI * 0.25,
  defaultPhi: Math.PI * 0.32,
  defaultRadius: 8.5,
  defaultTargetY: 0.4,
  minRadius: 2.5,
  maxRadius: 45,
  /** Polar angle limits (0 = straight down from above). */
  minPhi: 0.02,
  maxPhi: Math.PI * 0.47,
  /** Camera may never go below this height above the floor. */
  minCameraHeight: 0.35,
  /** Radians per pixel of drag (scaled by 1/viewport height for consistency). */
  orbitSpeed: 2.6,
  /** Exponential damping rate (higher = snappier). */
  damping: 10,
  /** Inertia decay rate after release. */
  inertiaDecay: 4.5,
  /** Pixels a pointer must move before a press becomes a drag. */
  dragThresholdPx: 4,
  /** Wheel zoom sensitivity. */
  wheelZoomSpeed: 0.0015,
  /** Showcase auto-rotate speed (rad/s). */
  autoRotateSpeed: 0.25,
} as const;

export const LOOP = {
  /** Fixed simulation timestep (s). */
  fixedDt: 1 / 60,
  /** Max sub-steps per frame (prevents spiral of death). */
  maxSubSteps: 4,
  /** Clamp of a single frame delta (s), e.g. after a tab switch. */
  maxFrameDt: 0.1,
  /**
   * Physics time allowed per frame (ms). On a slow phone with a big build
   * all moving at once, the world runs a bit slower instead of the screen
   * stuttering.
   */
  physicsBudgetMs: 14,
} as const;

export const LIMITS = {
  maxTiles: 250,
  maxFigures: 20,
  maxTrack: 40,
  /** More marbles than this and the oldest one leaves. */
  maxMarbles: 10,
} as const;

export const QUALITY_AUTO = {
  /** If average fps stays below this for `downgradeAfterSec`, step quality down. */
  downgradeFps: 26,
  downgradeAfterSec: 4,
  /** Ignore the first seconds after start (shader compilation etc.). */
  warmupSec: 3,
} as const;

export const SNAP = {
  /** Show the ghost when the snapped pose is within this distance (tile units, measured on screen). */
  ghostRadius: 0.6,
  /** Inside this distance the dragged tile is fully pulled into place. */
  pullRadius: 0.22,
  /** Score penalty for tilting the tile 90° away from how it is being held. */
  orientPenalty: 0.22,
  /** Segment endpoints closer than this count as joined (multi-edge snapping). */
  coincidentEps: 0.05,
  /** Plates may touch within this margin of their edges without counting as overlap. */
  overlapMargin: 0.06,
  /** Candidates checked for validity per search. */
  maxValidated: 10,
} as const;

/**
 * Physics tuning. World unit = one tile edge (~7.5 cm), so real gravity would be
 * ~130 units/s²; a little less reads as "real" on screen and is more stable.
 */
export const PHYSICS = {
  gravity: 98,
  /** Physics sub-steps per fixed 60 Hz tick. */
  substeps: 2,
  solverIterations: 8,
  density: 1,
  friction: 0.75,
  restitution: 0.05,
  linearDamping: 0.08,
  angularDamping: 0.5,
  /** Collider edge rounding (keeps thin plates from snagging). */
  borderRadius: 0.01,
  /** Colliders are this much smaller than the visible tile, so neighbours that
   * only meet at a corner (e.g. flaps of a net) can fold past each other. */
  colliderInset: 0.03,
  /** Hinge friction: max holding torque as a multiple of (lighter tile's weight × half an edge). */
  hingeHold: 1.3,
  /** Hinge detent: how far (degrees) it gives before slipping, and its damping ratio. */
  hingeSlipDeg: 3,
  hingeDamping: 0.8,
  /** Detent spring stiffness relative to 'full hold torque at the slip angle'. */
  hingeStiffnessScale: 3,
  /** A tile whose centre is lower than this and lies flat counts as resting on the table. */
  flatRestHeight: 0.12,
  /** Every this many ticks, a build that moved less than this (units / radians) is put to sleep. */
  settleTicks: 30,
  settleDistance: 0.006,
  settleAngle: 0.012,
  /** Relative turning speed (rad/s) below which a slipping hinge counts as stopped. */
  hingeSettleSpeed: 0.08,
  /** "Magnet strength": a hinge whose anchors drift apart more than this breaks. */
  breakSeparation: 0.1,
  /** Free (not held) tiles whose edges come this close snap together on their own. */
  attractEps: 0.15,
  /** …or when one corner touches and the other end is within this (they swing together). */
  attractFarEps: 0.35,
  attractMaxSpeed: 3,
  /** Held free tile: follow time constant and speed cap. */
  holdTau: 0.05,
  holdMaxSpeed: 40,
  /** Held tile of a structure: the finger is a spring (natural frequency rad/s, damping ratio) scaled to the build's mass. */
  grabOmega: 14,
  grabDamping: 0.9,
  /** Pull a structure tile this far from the finger (units) and it pops off. */
  tearStretch: 0.55,
  tearTime: 0.08,
  crashBreakChance: 0.8,
  /** Crash launch speeds (units/s): outward and upward (≈ a hop of lift²/2g). */
  crashSpread: 5,
  crashLift: 11,
  /** Seconds after a Crash before loose edges re-attract. */
  crashAttractPause: 2,
  /** Tiles that fall off the table and below this height are removed. */
  fallLimitY: -8,
  /** A tile centre this far below the table top has been squeezed into it and is lifted back out. */
  sunkY: -0.25,
} as const;

/** Wheel bases: how builds on wheels roll. */
export const DRIVE = {
  /** Go button: top speed (units/s), how fast it gets there, and for how long. */
  speed: 3.5,
  accel: 9,
  seconds: 1.2,
  /** Slowing down on its own after a push (units/s²). */
  rollDrag: 5,
  brake: 14,
  /** How firmly wheels refuse to slide sideways (per second). */
  sideGrip: 25,
  /** Cars stop this far from the table's edge. */
  edgeGap: 3,
} as const;

/** The play surface: plain white so attention stays on the tiles. */
export const TABLE = {
  color: '#f4f3f1',
  edgeColor: '#dedcd8',
};

export type LightModeId = 'daylight' | 'evening' | 'lightTable';

export interface LightModeDef {
  label: string;
  /** Background / fog colour of the room. */
  background: string;
  exposure: number;
  envIntensity: number;
  sunColor: string;
  sunIntensity: number;
  /** Default sun direction: azimuth (rad, around +Y from +X) and elevation (rad). */
  sunAzimuth: number;
  sunElevation: number;
  /** Translucent shadow darkness on tiles (0 = none, 1 = black). */
  shadowIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  /** Light shining up through the tiles from below (light-table). */
  underIntensity: number;
  /** Multiplier on the tiles' internal light-piping glow. */
  tileGlow: number;
  /** Brightness of the glowing tile edges. */
  rim: number;
  /** Glossy table reflection strength (0 = off). */
  reflection: number;
  lightPanel: boolean;
  /** Whether the draggable sun makes sense in this mode. */
  movableSun: boolean;
}

export const LIGHTING = {
  /** three.js layer the tint pass lives on, so the coloured-shadow camera sees only it. */
  tintLayer: 2,
  /** Extra margin around the tiles covered by the coloured-shadow map. */
  colorShadowMargin: 1.5,
  /** Draggable sun: radius of the dome it moves on, and elevation limits (rad). */
  sunDomeRadius: 6,
  sunMinElevation: 0.2,
  sunMaxElevation: 1.45,
  /** Light-table panel size (tile units). */
  lightPanel: { width: 14, depth: 10, radius: 0.6 },
  modes: {
    daylight: {
      label: 'Daylight',
      background: '#e9ecf0',
      exposure: 1,
      envIntensity: 0.4,
      sunColor: '#fff3e0',
      sunIntensity: 2.6,
      sunAzimuth: 0.43,
      sunElevation: 0.81,
      shadowIntensity: 0.55,
      hemiSky: '#ffffff',
      hemiGround: '#d9d4cc',
      hemiIntensity: 0.3,
      underIntensity: 0,
      tileGlow: 1,
      rim: 0.35,
      reflection: 0.1,
      lightPanel: false,
      movableSun: true,
    },
    evening: {
      label: 'Evening lamp',
      background: '#3e3530',
      exposure: 1.05,
      envIntensity: 0.16,
      sunColor: '#ffad66',
      sunIntensity: 3.0,
      sunAzimuth: 2.6,
      sunElevation: 0.42,
      shadowIntensity: 0.65,
      hemiSky: '#ffcf9e',
      hemiGround: '#5a4a40',
      hemiIntensity: 0.16,
      underIntensity: 0,
      tileGlow: 1.4,
      rim: 0.55,
      reflection: 0.14,
      lightPanel: false,
      movableSun: true,
    },
    lightTable: {
      label: 'Light table',
      background: '#2c2a33',
      exposure: 1,
      envIntensity: 0.12,
      sunColor: '#e8f0ff',
      sunIntensity: 0.5,
      sunAzimuth: 0.43,
      sunElevation: 1.2,
      shadowIntensity: 0.3,
      hemiSky: '#d8e0ff',
      hemiGround: '#20202a',
      hemiIntensity: 0.12,
      underIntensity: 2.2,
      tileGlow: 2.2,
      rim: 0.9,
      reflection: 0,
      lightPanel: true,
      movableSun: false,
    },
  } satisfies Record<LightModeId, LightModeDef>,
  order: ['daylight', 'evening', 'lightTable'] as LightModeId[],
};

export const AUDIO = {
  /** Hard ceiling on master volume, plus a limiter: no sudden loud sounds. */
  masterCap: 0.8,
  defaultVolume: 0.7,
  /** Quiet bedtime mode: quieter and softer (high frequencies rolled off). */
  bedtimeGain: 0.35,
  bedtimeLowpassHz: 2200,
  maxVoices: 28,
  /** Positional audio (world units). */
  refDistance: 6,
  rolloff: 0.8,
  /** Collision knocks: velocity change (units/s) that counts as a knock, and the one that is loudest. */
  knockMinDv: 3,
  knockFullDv: 25,
  /** Per tile, and overall, so a big collapse is a clatter rather than noise. */
  knockTileCooldown: 0.09,
  knockGlobalPerSecond: 28,
  /** Sliding scrape: horizontal speed (units/s) at which it starts and is loudest. */
  scrapeMin: 0.4,
  scrapeFull: 6,
  /** Hinge creak: angular speed (rad/s) per tick per second. */
  creakMinSpeed: 0.6,
  creakTicksPerRad: 5,
  /** Musical snaps: each colour plays a note of a pentatonic scale (always sounds nice together). */
  colorNotes: {
    red: 523.25,
    orange: 587.33,
    yellow: 659.25,
    green: 783.99,
    blue: 880.0,
    purple: 1046.5,
    clear: 1318.5,
  } as Record<string, number>,
  /** Optional recorded samples: public/sounds/manifest.json → { "snap": ["snap1.mp3", …], … }. */
  samplesManifest: 'sounds/manifest.json',
};

export const HAPTICS = {
  snap: 12,
  pickup: 8,
  unsnap: [25, 20, 15] as number[],
  crash: [40, 30, 60, 30, 90, 40, 50] as number[],
  celebrate: [20, 50, 20, 50, 70] as number[],
  quake: [70, 40, 90, 40, 110, 40, 90, 40, 70, 40, 50] as number[],
};

/** Adventure mode (stages). */
export const STAGE_PLAY = {
  /** How close (units) a tile's corners must be to an outline's to fill it. */
  slotTolerance: 0.22,
  /** A tile dropped this close to an empty outline of its shape clicks into it. */
  autoFitRadius: 0.8,
  /** The same for 3D models: wider, because a raised wall looks further away than it is. */
  modelFitRadius: 1.8,
  /** The goal must hold this long (s) with nothing held: flat pictures / 3D builds and towers. */
  settlePattern: 0.25,
  settleBuild: 0.8,
  /** "Colourful" bonus for building a shape: at least this many colours (or one per tile). */
  colorfulMin: 4,
  /** Seconds an outline pulses after a hint. */
  hintPulseSec: 3,
  /** Seconds without progress before the hint button starts to wiggle. */
  hintNudgeSec: 25,
  /** Seconds between goal checks. */
  evalInterval: 0.15,
  /** Seconds between finishing and the stars card (time for the cheer). */
  finishDelay: 1.3,
  /** The same for a shadow picture, which dances first. */
  shadowFinishDelay: 2.6,
} as const;

/** Quake: the table shakes and builds have to ride it out. */
export const QUAKE = {
  /** Seconds a quake lasts (button / device shake). */
  duration: 2.2,
  /** Shakes per second. */
  frequency: 4.2,
  /** Peak sideways acceleration of the table (units/s²; gravity is 98) for strength 0 and 1. */
  minAccel: 12,
  maxAccel: 95,
  /** Seconds to ramp the shaking in and out. */
  rampTime: 0.35,
  /** Seconds after a quake before builds may settle / re-attract. */
  calmAfter: 1,
  /** Default strength of the Quake button in free play. */
  defaultStrength: 0.55,
  /** Camera shake (fraction of table travel). */
  cameraShake: 0.35,
} as const;

/** Shaking the device itself (off unless a grown-up turns it on). */
export const DEVICE_SHAKE = {
  /** Linear acceleration (m/s², gravity removed) that counts as a jolt. */
  threshold: 17,
  /** Jolts needed, within `windowMs`. */
  jolts: 3,
  windowMs: 900,
  /** Jolts closer than this are one jolt. */
  minGapMs: 90,
  /** After a shake, ignore the device for this long. */
  cooldownMs: 3500,
  /** Gravity estimate smoothing when only accelerationIncludingGravity exists. */
  gravityAlpha: 0.9,
} as const;
