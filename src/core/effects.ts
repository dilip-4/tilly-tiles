import * as THREE from 'three';

const MAX = 600;

interface Particle {
  life: number;
  maxLife: number;
  vel: THREE.Vector3;
  gravity: number;
  drag: number;
}

/**
 * Little celebratory particles: sparkles where tiles snap, confetti when a 3D
 * shape is finished. One draw call for all of them.
 */
export class Effects {
  private readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly parts: (Particle | null)[] = new Array<Particle | null>(MAX).fill(null);
  private cursor = 0;
  private alive = 0;

  constructor(scene: THREE.Scene) {
    this.pos = new Float32Array(MAX * 3);
    this.col = new Float32Array(MAX * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.PointsMaterial({
      size: 0.16,
      map: this.starTexture(),
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      sizeAttenuation: true,
      toneMapped: false,
      fog: false,
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    this.points.visible = false;
    scene.add(this.points);
  }

  private starTexture(): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    if (g) {
      g.translate(32, 32);
      g.fillStyle = '#fff';
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 30 : 12;
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  private spawn(p: THREE.Vector3, color: THREE.Color, vel: THREE.Vector3, life: number, gravity: number, drag: number): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX;
    if (!this.parts[i]) this.alive++;
    this.parts[i] = { life, maxLife: life, vel, gravity, drag };
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.col.set([color.r, color.g, color.b, 1], i * 4);
    this.points.visible = true;
  }

  /** A small twinkle of stars where something snapped. */
  sparkle(at: THREE.Vector3, color: THREE.Color, count = 12): void {
    const white = new THREE.Color(1, 1, 1);
    for (let k = 0; k < count; k++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(1.2 + Math.random() * 1.6);
      const c = k % 3 === 0 ? white : color;
      const p = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, Math.random() * 0.2, (Math.random() - 0.5) * 0.4));
      this.spawn(p, c, v, 0.45 + Math.random() * 0.35, 3, 3.5);
    }
  }

  /** A burst of rainbow confetti. */
  confetti(at: THREE.Vector3, colors: THREE.Color[], count = 160): void {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * Math.PI * 2;
      const up = 5 + Math.random() * 6;
      const out = 1 + Math.random() * 3.5;
      const v = new THREE.Vector3(Math.cos(a) * out, up, Math.sin(a) * out);
      const c = colors[k % colors.length] ?? new THREE.Color(1, 1, 1);
      this.spawn(at.clone(), c, v, 1.4 + Math.random() * 0.9, 9, 1.4);
    }
  }

  update(dt: number): void {
    if (this.alive === 0) {
      this.points.visible = false;
      return;
    }
    for (let i = 0; i < MAX; i++) {
      const p = this.parts[i];
      if (!p) continue;
      p.life -= dt;
      if (p.life <= 0) {
        this.parts[i] = null;
        this.alive--;
        this.col[i * 4 + 3] = 0;
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      const j = i * 3;
      this.pos[j] = (this.pos[j] ?? 0) + p.vel.x * dt;
      this.pos[j + 1] = Math.max(0.03, (this.pos[j + 1] ?? 0) + p.vel.y * dt);
      this.pos[j + 2] = (this.pos[j + 2] ?? 0) + p.vel.z * dt;
      const k = p.life / p.maxLife;
      // Twinkle, then fade.
      this.col[i * 4 + 3] = Math.min(1, k * 2.5) * (0.75 + 0.25 * Math.sin(p.life * 30 + i));
    }
    const g = this.points.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
  }
}
