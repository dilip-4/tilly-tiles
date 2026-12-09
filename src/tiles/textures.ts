import * as THREE from 'three';
import { FRAME_WIDTH, offsetPolygon, type TileShapeDef } from './shapes';
import { polygonBounds, traceRoundedPolygon } from './geometry';
import { CORNER_RADIUS } from './shapes';

export interface TileTextures {
  /** Tangent-space normal map of frame bevel, ridges and rings. */
  normalMap: THREE.DataTexture;
  /** Grey "plastic thickness": window ≈ 0.27, ridges ≈ 0.6, frame = 1. */
  thickMap: THREE.DataTexture;
}

/** Slope multiplier: ~35° tilt on the frame bevel at 512 px/unit. */
const NORMAL_STRENGTH = 8;
const LEVEL_WINDOW = 70;
const LEVEL_RIDGE = 165;
const LEVEL_LIP = 215;

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const norm = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += src[y * w + Math.min(w - 1, Math.max(0, x + k))] ?? 0;
      tmp[y * w + x] = s * norm;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x] ?? 0;
      out[y * w + x] = s * norm;
    }
  }
  return out;
}

/**
 * Paint a height field of the moulded plastic (frame, inner lip, ridges, rings)
 * and derive normal + thickness maps. Zero external assets.
 */
export function createTileTextures(def: TileShapeDef, pxPerUnit = 512): TileTextures {
  const b = polygonBounds(def.polygon);
  const W = Math.round((b.maxX - b.minX) * pxPerUnit);
  const H = Math.round((b.maxY - b.minY) * pxPerUnit);
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('2D canvas not available');
  const map = (p: { x: number; y: number }): { x: number; y: number } => ({
    x: ((p.x - b.minX) / (b.maxX - b.minX)) * W,
    y: ((b.maxY - p.y) / (b.maxY - b.minY)) * H,
  });
  const grey = (l: number): string => `rgb(${l},${l},${l})`;

  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);

  // Tile body (window level), clipped for everything else.
  g.save();
  g.beginPath();
  traceRoundedPolygon(g, def.polygon, CORNER_RADIUS, map);
  g.fillStyle = grey(LEVEL_WINDOW);
  g.fill();
  g.clip();

  // Frame: thick band along the outline (half of the stroke is clipped away).
  g.beginPath();
  traceRoundedPolygon(g, def.polygon, CORNER_RADIUS, map);
  g.lineWidth = 2 * FRAME_WIDTH * pxPerUnit;
  g.strokeStyle = grey(255);
  g.stroke();

  // Inner lip where frame steps down to the window.
  const win = offsetPolygon(def.polygon, -FRAME_WIDTH);
  g.beginPath();
  traceRoundedPolygon(g, win, CORNER_RADIUS * 0.6, map);
  g.lineWidth = 0.016 * pxPerUnit;
  g.strokeStyle = grey(LEVEL_LIP);
  g.stroke();

  // Clip pattern to the window.
  g.beginPath();
  traceRoundedPolygon(g, win, CORNER_RADIUS * 0.6, map);
  g.clip();
  g.lineCap = 'round';
  g.strokeStyle = grey(LEVEL_RIDGE);
  g.lineWidth = 0.016 * pxPerUnit;
  for (const [p, q] of def.pattern.lines) {
    const a = map(p);
    const c = map(q);
    g.beginPath();
    g.moveTo(a.x, a.y);
    g.lineTo(c.x, c.y);
    g.stroke();
  }
  for (const ring of def.pattern.rings) {
    const c = map(ring.c);
    g.beginPath();
    g.arc(c.x, c.y, ring.r * pxPerUnit, 0, Math.PI * 2);
    g.lineWidth = 0.014 * pxPerUnit;
    g.stroke();
  }
  // Raised bosses around rivets.
  for (const r of def.pattern.rivets) {
    const c = map(r);
    g.beginPath();
    g.arc(c.x, c.y, 0.04 * pxPerUnit, 0, Math.PI * 2);
    g.fillStyle = grey(LEVEL_LIP);
    g.fill();
  }
  g.restore();

  const img = g.getImageData(0, 0, W, H).data;
  let hgt: Float32Array = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) hgt[i] = (img[i * 4] ?? 0) / 255;
  const blurR = Math.max(1, Math.round(pxPerUnit / 220));
  hgt = boxBlur(boxBlur(hgt, W, H, blurR), W, H, blurR);

  const nData = new Uint8Array(W * H * 4);
  const tData = new Uint8Array(W * H * 4);
  const at = (x: number, y: number): number => hgt[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))] ?? 0;
  const s = NORMAL_STRENGTH * (pxPerUnit / 512);
  for (let y = 0; y < H; y++) {
    // DataTexture row 0 is v=0 (bottom); canvas row 0 is the top.
    const row = H - 1 - y;
    for (let x = 0; x < W; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 0.5;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 0.5; // canvas-down
      let nx = -dx * s;
      let ny = dy * s;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const o = (row * W + x) * 4;
      nData[o] = Math.round((nx * 0.5 + 0.5) * 255);
      nData[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nData[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nData[o + 3] = 255;
      const t = Math.round(at(x, y) * 255);
      tData[o] = tData[o + 1] = tData[o + 2] = t;
      tData[o + 3] = 255;
    }
  }

  const make = (data: Uint8Array): THREE.DataTexture => {
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.needsUpdate = true;
    return t;
  };
  return { normalMap: make(nData), thickMap: make(tData) };
}
