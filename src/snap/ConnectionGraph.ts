/** A magnetic connection between segment `segA` of tile `a` and `segB` of tile `b`. */
export interface Connection {
  a: number;
  segA: string;
  b: number;
  segB: string;
}

/**
 * Which tile segments are joined. Pure data; Phase 4 mirrors each connection
 * with a physics hinge joint.
 */
export class ConnectionGraph {
  private list: Connection[] = [];
  private occupied = new Set<string>();

  private static slot(tile: number, seg: string): string {
    return `${tile}/${seg}`;
  }

  get size(): number {
    return this.list.length;
  }

  isFree(tile: number, seg: string): boolean {
    return !this.occupied.has(ConnectionGraph.slot(tile, seg));
  }

  /** Returns false (and changes nothing) if either segment is taken or a === b. */
  connect(c: Connection): boolean {
    if (c.a === c.b) return false;
    const sa = ConnectionGraph.slot(c.a, c.segA);
    const sb = ConnectionGraph.slot(c.b, c.segB);
    if (this.occupied.has(sa) || this.occupied.has(sb)) return false;
    this.list.push({ ...c });
    this.occupied.add(sa);
    this.occupied.add(sb);
    return true;
  }

  /** Remove every connection of a tile; returns the removed ones. */
  disconnectTile(tile: number): Connection[] {
    const removed = this.list.filter((c) => c.a === tile || c.b === tile);
    if (removed.length === 0) return removed;
    this.list = this.list.filter((c) => c.a !== tile && c.b !== tile);
    for (const c of removed) {
      this.occupied.delete(ConnectionGraph.slot(c.a, c.segA));
      this.occupied.delete(ConnectionGraph.slot(c.b, c.segB));
    }
    return removed;
  }

  /** Remove one connection (matched by its two slots). */
  remove(c: Connection): boolean {
    const i = this.list.findIndex((x) => x.a === c.a && x.segA === c.segA && x.b === c.b && x.segB === c.segB);
    if (i < 0) return false;
    this.list.splice(i, 1);
    this.occupied.delete(ConnectionGraph.slot(c.a, c.segA));
    this.occupied.delete(ConnectionGraph.slot(c.b, c.segB));
    return true;
  }

  static key(c: Connection): string {
    return `${c.a}/${c.segA}|${c.b}/${c.segB}`;
  }

  /** Iterate without copying. */
  forEach(fn: (c: Connection) => void): void {
    for (const c of this.list) fn(c);
  }

  connectionsOf(tile: number): Connection[] {
    return this.list.filter((c) => c.a === tile || c.b === tile);
  }

  neighbors(tile: number): Set<number> {
    const s = new Set<number>();
    for (const c of this.list) {
      if (c.a === tile) s.add(c.b);
      else if (c.b === tile) s.add(c.a);
    }
    return s;
  }

  /** All tiles connected to `tile` (including itself). */
  component(tile: number): Set<number> {
    const seen = new Set<number>([tile]);
    const stack = [tile];
    while (stack.length) {
      const t = stack.pop() as number;
      for (const n of this.neighbors(t)) {
        if (!seen.has(n)) {
          seen.add(n);
          stack.push(n);
        }
      }
    }
    return seen;
  }

  all(): Connection[] {
    return this.list.map((c) => ({ ...c }));
  }

  load(list: Connection[]): void {
    this.list = [];
    this.occupied.clear();
    for (const c of list) this.connect(c);
  }

  clear(): void {
    this.load([]);
  }
}
