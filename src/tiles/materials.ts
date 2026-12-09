import * as THREE from 'three';
import { SHAPES, type ShapeId } from './shapes';
import { buildTileGeometries, type TileGeometries } from './geometry';
import { createTileTextures, type TileTextures } from './textures';
import { COLOR_BY_ID, type ColorId } from './palette';

/**
 * Translucent tiles are rendered in two passes, both order-independent
 * (so no sorting pops and overlapping colours mix physically):
 *
 *  1. Tint pass  — multiplies what's behind by the plastic's filter colour.
 *     Blue over yellow therefore really turns green. Thicker parts (frame,
 *     ridges) and grazing view angles filter more strongly.
 *  2. Gloss pass — additive PBR layer: environment reflections, clearcoat
 *     highlights on the bevels/ridges (via a normal map), Fresnel, a little
 *     scattered colour and a glow in the frame like real light-piping plastic.
 */

const TINT_VERT = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const TINT_FRAG = /* glsl */ `
  uniform vec3 uFilter;
  uniform sampler2D uThick;
  uniform float uStrength;
  varying vec2 vUv;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    float t = texture2D(uThick, vUv).r;
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float path = mix(1.0, 2.6, t) / max(facing, 0.3);
    vec3 f = pow(clamp(uFilter, 0.001, 1.0), vec3(path * uStrength));
    gl_FragColor = vec4(f, 1.0);
  }
`;

/**
 * Rim glow: real tiles pipe light through the plastic, so their edges (and
 * the faces seen at grazing angles) glow in their own colour.
 */
function addRimGlow(m: THREE.MeshPhysicalMaterial, rim: { value: number }, rimColor: THREE.Color): void {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = rim;
    shader.uniforms.uRimColor = { value: rimColor };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRim;\nuniform vec3 uRimColor;')
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nvec3 rimNormal = normal;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float grazing = 1.0 - abs(dot(rimNormal, normalize(vViewPosition)));
          totalEmissiveRadiance += uRimColor * uRim * pow(grazing, 3.0);
        }`,
      );
  };
  m.customProgramCacheKey = () => 'tileRim';
}

export interface TileParts {
  geometries: TileGeometries;
  tint: THREE.ShaderMaterial;
  gloss: THREE.MeshPhysicalMaterial;
}

export class TileMaterialLibrary {
  private geos = new Map<ShapeId, TileGeometries>();
  private texs = new Map<ShapeId, TileTextures>();
  private parts = new Map<string, TileParts>();
  readonly rivet = new THREE.MeshStandardMaterial({ color: '#aab3bd', metalness: 0.75, roughness: 0.32 });
  readonly outline = new THREE.MeshBasicMaterial({
    color: '#ffffff',
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  /** Shared by every tile's gloss pass, so light modes change all at once. */
  private readonly rim = { value: 0.35 };
  private glow = 1;
  private fancy = true;

  constructor(
    private readonly envMap: THREE.Texture | null,
    private anisotropy = 4,
  ) {}

  /** Light-mode look: internal glow multiplier and edge-glow brightness. */
  setLook(glow: number, rim: number): void {
    this.glow = glow;
    this.rim.value = this.fancy ? rim : 0;
    this.rimTarget = rim;
    for (const p of this.parts.values()) p.gloss.emissiveIntensity = (p.gloss.userData.baseGlow as number) * glow;
  }
  private rimTarget = 0.35;

  /** Quality fallback: without normal-mapped gloss and edge glow tiles are cheaper to draw. */
  setFancy(on: boolean): void {
    if (this.fancy === on) return;
    this.fancy = on;
    this.rim.value = on ? this.rimTarget : 0;
    for (const [key, p] of this.parts) {
      const tex = this.textures(key.split(':')[0] as ShapeId);
      p.gloss.normalMap = on ? tex.normalMap : null;
      p.gloss.clearcoatNormalMap = on ? tex.normalMap : null;
      p.gloss.needsUpdate = true;
    }
  }

  private textures(shape: ShapeId): TileTextures {
    let t = this.texs.get(shape);
    if (!t) {
      t = createTileTextures(SHAPES[shape], 512);
      t.normalMap.anisotropy = this.anisotropy;
      t.thickMap.anisotropy = this.anisotropy;
      this.texs.set(shape, t);
    }
    return t;
  }

  geometry(shape: ShapeId): TileGeometries {
    let g = this.geos.get(shape);
    if (!g) {
      g = buildTileGeometries(SHAPES[shape]);
      this.geos.set(shape, g);
    }
    return g;
  }

  get(shape: ShapeId, color: ColorId): TileParts {
    const key = `${shape}:${color}`;
    const cached = this.parts.get(key);
    if (cached) return cached;
    const tex = this.textures(shape);
    const c = COLOR_BY_ID[color];
    const col = new THREE.Color(c.hex);

    const tint = new THREE.ShaderMaterial({
      uniforms: {
        uFilter: { value: new THREE.Vector3(...c.filter) },
        uThick: { value: tex.thickMap },
        uStrength: { value: 1 },
      },
      vertexShader: TINT_VERT,
      fragmentShader: TINT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor,
      blendDst: THREE.SrcColorFactor,
      side: THREE.FrontSide,
    });

    const isClear = color === 'clear';
    const gloss = new THREE.MeshPhysicalMaterial({
      color: col.clone().multiplyScalar(isClear ? 0.0 : 0.05),
      roughness: 0.2,
      metalness: 0,
      ior: 1.5,
      specularIntensity: 0.5,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      normalMap: this.fancy ? tex.normalMap : null,
      clearcoatNormalMap: this.fancy ? tex.normalMap : null,
      emissive: col,
      emissiveMap: tex.thickMap,
      emissiveIntensity: isClear ? 0.0 : 0.11,
      envMap: this.envMap,
      // Kept low: additive reflections of the bright room would wash colours to white.
      envMapIntensity: 0.4,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    const baseGlow = isClear ? 0.0 : 0.11;
    gloss.userData.baseGlow = baseGlow;
    gloss.emissiveIntensity = baseGlow * this.glow;
    addRimGlow(gloss, this.rim, isClear ? new THREE.Color('#eef6ff') : col.clone());

    const p: TileParts = { geometries: this.geometry(shape), tint, gloss };
    this.parts.set(key, p);
    return p;
  }

  setAnisotropy(a: number): void {
    this.anisotropy = a;
    for (const t of this.texs.values()) {
      t.normalMap.anisotropy = a;
      t.thickMap.anisotropy = a;
      t.normalMap.needsUpdate = true;
      t.thickMap.needsUpdate = true;
    }
  }
}
