// Draws the app icons (four see-through magnetic tiles) as PNGs, with no
// image libraries: a tiny rasteriser plus Node's zlib for the PNG encoding.
// Run: node scripts/make-icons.mjs   (writes public/icons/*.png)
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const BG = hex('#fff6e8');
/** Signed distance to a rounded box centred at (cx, cy). */
function roundBox(px, py, cx, cy, half, r) {
  const qx = Math.abs(px - cx) - (half - r);
  const qy = Math.abs(py - cy) - (half - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Signed distance to a triangle (a, b, c), negative inside. */
function triangle(p, a, b, c) {
  const seg = (p, a, b) => {
    const e = [b[0] - a[0], b[1] - a[1]];
    const w = [p[0] - a[0], p[1] - a[1]];
    const h = Math.max(0, Math.min(1, (w[0] * e[0] + w[1] * e[1]) / (e[0] * e[0] + e[1] * e[1])));
    return Math.hypot(w[0] - e[0] * h, w[1] - e[1] * h);
  };
  const d = Math.min(seg(p, a, b), seg(p, b, c), seg(p, c, a));
  const side = (a, b) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const s1 = side(a, b), s2 = side(b, c), s3 = side(c, a);
  const inside = (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
  return inside ? -d : d;
}

/**
 * A little house built from two tiles: a blue square wall and a red
 * triangle roof, each with a solid frame and a see-through window.
 */
function shade(u, v, pad, rounded) {
  const bgD = rounded ? roundBox(u, v, 0.5, 0.5, 0.5, 0.2) : -1;
  if (bgD > 0) return null;
  let col = [...BG];
  const S = 1 - 2 * pad;
  const P = (x, y) => [pad + S * x, pad + S * y];
  const frame = 0.055 * S;
  const parts = [
    { c: hex('#1f8bff'), d: () => roundBox(u, v, P(0.5, 0.66)[0], P(0.5, 0.66)[1], 0.25 * S, 0.035 * S), rivets: [[0.31, 0.47], [0.69, 0.47], [0.31, 0.85], [0.69, 0.85]] },
    { c: hex('#ff2d4a'), d: () => triangle([u, v], P(0.5, 0.1), P(0.2, 0.39), P(0.8, 0.39)) - 0.012 * S, rivets: [[0.5, 0.2], [0.3, 0.355], [0.7, 0.355]] },
  ];
  for (const t of parts) {
    const d = t.d();
    if (d > 0) continue;
    const a = d > -frame ? 0.96 : 0.42;
    col = col.map((c, i) => c * (1 - a) + (t.c[i] ?? 0) * a);
    for (const [rx, ry] of t.rivets) {
      const [px, py] = P(rx, ry);
      if (Math.hypot(u - px, v - py) < 0.016 * S) col = [0.72, 0.75, 0.8];
    }
  }
  // Glossy streak across the wall window.
  const [wx, wy] = P(0.5, 0.66);
  const k = (u - wx) + (v - wy);
  if (roundBox(u, v, wx, wy, 0.25 * S - frame, 0.01) < 0 && k < -0.1 * S && k > -0.17 * S) col = col.map((c) => c + (1 - c) * 0.45);
  return col;
}

function draw(size, { pad = 0.08, rounded = true } = {}) {
  const ss = 4;
  const out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let j = 0; j < ss; j++) {
        for (let i = 0; i < ss; i++) {
          const c = shade((x + (i + 0.5) / ss) / size, (y + (j + 0.5) / ss) / size, pad, rounded);
          if (!c) continue;
          r += c[0]; g += c[1]; b += c[2]; a += 1;
        }
      }
      const o = (y * size + x) * 4;
      const n = ss * ss;
      out[o] = a ? Math.round((r / a) * 255) : 0;
      out[o + 1] = a ? Math.round((g / a) * 255) : 0;
      out[o + 2] = a ? Math.round((b / a) * 255) : 0;
      out[o + 3] = Math.round((a / n) * 255);
    }
  }
  return png(size, out);
}

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', draw(192));
writeFileSync('public/icons/icon-512.png', draw(512));
// Maskable: full-bleed background, art inside the 80% safe circle.
writeFileSync('public/icons/maskable-512.png', draw(512, { pad: 0.2, rounded: false }));
// iOS adds its own rounded corners.
writeFileSync('public/icons/apple-touch-icon.png', draw(180, { pad: 0.1, rounded: false }));
console.log('icons written to public/icons');
