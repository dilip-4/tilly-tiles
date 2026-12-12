import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { FigureKind } from './figureKinds';

/** Little characters, modelled from simple rounded shapes. Feet at y = 0, facing +z. */
class Model {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, color: string, x: number, y: number, z: number, o: { s?: [number, number, number]; r?: [number, number, number] } = {}): this {
    const flat = g.index ? g.toNonIndexed() : g;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.r ?? [0, 0, 0]))),
      new THREE.Vector3(...(o.s ?? [1, 1, 1])),
    );
    flat.applyMatrix4(m);
    const c = new THREE.Color(color);
    const n = flat.getAttribute('position').count;
    const a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    flat.setAttribute('color', new THREE.BufferAttribute(a, 3));
    this.parts.push(flat);
    return this;
  }

  /** A ball, stretched by `s`. */
  ball(color: string, r: number, x: number, y: number, z: number, s: [number, number, number] = [1, 1, 1], rot: [number, number, number] = [0, 0, 0]): this {
    return this.add(new THREE.SphereGeometry(r, 20, 14), color, x, y, z, { s, r: rot });
  }

  face(y: number, z: number, gap: number): this {
    for (const x of [-gap, gap]) this.ball('#22242c', 0.02, x, y, z, [1, 1.25, 0.6]);
    return this;
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false);
    if (!g) throw new Error('figure merge failed');
    return g;
  }
}

function person(o: { skin: string; hair: string; top: string; bottom: string; long: boolean }): THREE.BufferGeometry {
  const m = new Model();
  for (const x of [-0.06, 0.06]) m.ball('#4a3b36', 0.06, x, 0.035, 0.025, [0.9, 0.6, 1.3]);
  m.add(new THREE.CylinderGeometry(0.105, o.long ? 0.165 : 0.125, 0.17, 24), o.bottom, 0, 0.125, 0);
  m.add(new THREE.CylinderGeometry(0.075, 0.112, 0.17, 24), o.top, 0, 0.285, 0);
  for (const x of [-1, 1]) {
    m.add(new THREE.CapsuleGeometry(0.032, 0.11, 6, 12), o.top, x * 0.122, 0.285, 0, { r: [0, 0, x * 0.42] });
    m.ball(o.skin, 0.034, x * 0.152, 0.215, 0);
  }
  // A big round head: most of the character is its face.
  m.ball(o.skin, 0.15, 0, 0.51, 0);
  m.add(new THREE.SphereGeometry(0.16, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.52), o.hair, 0, 0.52, -0.012, { r: [-0.5, 0, 0] });
  if (o.long) for (const x of [-1, 1]) m.ball(o.hair, 0.055, x * 0.165, 0.47, -0.03, [0.9, 1.6, 0.9], [0, 0, x * 0.25]);
  else m.ball(o.hair, 0.05, 0.03, 0.665, 0.02, [1.4, 0.8, 1.2]);
  m.face(0.515, 0.145, 0.055);
  for (const x of [-0.088, 0.088]) m.ball('#ff9d94', 0.022, x, 0.47, 0.118, [1, 0.7, 0.5]);
  m.add(new THREE.TorusGeometry(0.036, 0.008, 8, 14, Math.PI), '#b4453c', 0, 0.472, 0.142, { r: [-0.15, 0, Math.PI] });
  return m.build();
}

function pet(o: { fur: string; light: string; ear: string; kind: 'dog' | 'cat' | 'bunny' }): THREE.BufferGeometry {
  const m = new Model();
  if (o.kind === 'bunny') {
    // Sits up.
    m.ball(o.fur, 0.125, 0, 0.125, -0.02, [1, 1, 1.05]);
    m.ball(o.light, 0.055, 0, 0.12, -0.155);
    for (const x of [-0.065, 0.065]) m.ball(o.fur, 0.045, x, 0.03, 0.08, [0.9, 0.65, 1.6]);
  } else {
    m.add(new THREE.CapsuleGeometry(0.095, 0.13, 8, 18), o.fur, 0, 0.17, -0.02, { r: [Math.PI / 2, 0, 0] });
    for (const x of [-0.06, 0.06]) for (const z of [-0.105, 0.065]) m.add(new THREE.CapsuleGeometry(0.03, 0.06, 6, 10), o.fur, x, 0.06, z);
    if (o.kind === 'dog') m.add(new THREE.CapsuleGeometry(0.02, 0.08, 6, 10), o.ear, 0, 0.27, -0.145, { r: [-0.6, 0, 0] });
    else m.add(new THREE.TorusGeometry(0.075, 0.018, 8, 18, Math.PI * 1.1), o.fur, 0, 0.25, -0.145, { r: [0, Math.PI / 2, -0.9] });
  }
  const y = 0.335;
  const z = o.kind === 'bunny' ? 0.02 : 0.085;
  m.ball(o.fur, 0.118, 0, y, z);
  m.ball(o.light, 0.052, 0, y - 0.035, z + 0.085, [1.15, 0.8, 0.8]);
  m.ball(o.kind === 'dog' ? '#2b2624' : '#f07f8c', 0.019, 0, y - 0.01, z + 0.128, [1.2, 0.8, 0.8]);
  m.face(y + 0.025, z + 0.106, 0.047);
  for (const x of [-1, 1]) {
    if (o.kind === 'dog') m.ball(o.ear, 0.05, x * 0.112, y + 0.01, z - 0.01, [0.5, 1.5, 0.9], [0, 0, x * 0.3]);
    else if (o.kind === 'cat') {
      m.add(new THREE.ConeGeometry(0.048, 0.085, 14), o.fur, x * 0.068, y + 0.115, z, { r: [0, 0, -x * 0.3] });
      m.add(new THREE.ConeGeometry(0.026, 0.05, 12), o.ear, x * 0.068, y + 0.11, z + 0.026, { r: [0, 0, -x * 0.3] });
    } else {
      m.ball(o.fur, 0.036, x * 0.045, y + 0.165, z - 0.01, [0.95, 2.4, 0.7], [0, 0, -x * 0.14]);
      m.ball(o.ear, 0.02, x * 0.045, y + 0.165, z + 0.013, [0.9, 2.9, 0.5], [0, 0, -x * 0.14]);
    }
  }
  return m.build();
}

const BUILDERS: Record<FigureKind, () => THREE.BufferGeometry> = {
  girl: () => person({ skin: '#f2bd94', hair: '#6b3a1e', top: '#ff5f8f', bottom: '#8f4dff', long: true }),
  boy: () => person({ skin: '#b97a50', hair: '#2a1d18', top: '#25b36a', bottom: '#2f6fe0', long: false }),
  dog: () => pet({ fur: '#c98a4b', light: '#f7e3c8', ear: '#7c4a24', kind: 'dog' }),
  cat: () => pet({ fur: '#f59a3c', light: '#fff1dd', ear: '#f7a9a0', kind: 'cat' }),
  bunny: () => pet({ fur: '#f3eee9', light: '#ffffff', ear: '#f5aeb5', kind: 'bunny' }),
};

const cache = new Map<FigureKind, THREE.BufferGeometry>();
export function figureGeometry(k: FigureKind): THREE.BufferGeometry {
  let g = cache.get(k);
  if (!g) {
    g = BUILDERS[k]();
    g.computeBoundingSphere();
    cache.set(k, g);
  }
  return g;
}
