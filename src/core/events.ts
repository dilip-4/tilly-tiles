import type * as THREE from 'three';

export interface AppEvents {
  /** Tile joined `joints` neighbour segments. strength 0..1 (snap speed). */
  snap: { tileId: number; joints: number; strength: number; position: THREE.Vector3 };
  /** A tile's connections were pulled apart. */
  unsnap: { tileId: number; joints: number; position: THREE.Vector3 };
  /** The ghost preview appeared/disappeared (for the attraction "whoosh"). */
  attract: { tileId: number; active: boolean; position: THREE.Vector3 };
  /** Something hit a tile hard enough to hear. strength 0..1. */
  impact: { tileId: number; strength: number; position: THREE.Vector3 };
  /** A tile (or, for group, a whole build) was picked up / put down. */
  pickup: { tileId: number; group: boolean; position: THREE.Vector3 };
  /** A dragged tile clicked onto another one and was let go. */
  placed: { tileId: number };
  /** `tapped` = a tray piece was tapped (placed for the child) rather than dragged. */
  drop: { tileId: number; position: THREE.Vector3; tapped?: boolean };
  /** A new tile came out of the tray. */
  spawn: { tileId: number; position: THREE.Vector3 };
  /** A tile went into the bin. */
  trash: { position: THREE.Vector3 };
  /** Rotate / flip / stand. */
  turn: { position: THREE.Vector3 };
  /** Crash button. */
  crash: { position: THREE.Vector3 };
  /** The table starts shaking (Quake button or a shaken device). */
  quake: { position: THREE.Vector3; strength: number; duration: number };
  /** A closed 3D shape was completed (a cube, a pyramid…). */
  celebrate: { name: string; tileIds: number[]; position: THREE.Vector3 };
  /** Undo history changed. */
  history: { canUndo: boolean; canRedo: boolean };
}

type Handler<T> = (payload: T) => void;

export class Emitter<E extends object> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  on<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(fn as Handler<never>);
    return () => set?.delete(fn as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of set) (fn as Handler<E[K]>)(payload);
  }
}
