import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

/**
 * A faint, slightly blurred reflection on the varnished table: a mirror pass
 * (three's Reflector) blended over the wood with Fresnel, so it is barely
 * visible looking down and stronger at grazing angles, like real varnish.
 */
const SHADER = {
  name: 'TableReflection',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uStrength: { value: 0.15 },
    uTexel: { value: new THREE.Vector2(1 / 512, 1 / 512) },
    uRadius: { value: 20 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 w = modelMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform vec2 uTexel;
    uniform float uRadius;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vec2 uv = vUv.xy / vUv.w;
      // Varnish on wood is not a mirror: a small 9-tap blur.
      vec3 c = vec3(0.0);
      for (int x = -1; x <= 1; x++) {
        for (int y = -1; y <= 1; y++) {
          c += texture2D(tDiffuse, uv + vec2(float(x), float(y)) * uTexel * 1.5).rgb;
        }
      }
      c /= 9.0;
      float cosV = abs(normalize(cameraPosition - vWorld).y);
      float fres = 0.25 + 0.75 * pow(1.0 - cosV, 4.0);
      // Fade out towards the table edge.
      float edge = 1.0 - smoothstep(uRadius * 0.85, uRadius, length(vWorld.xz));
      gl_FragColor = vec4(c, uStrength * fres * edge);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

export class TableReflection {
  readonly mesh: Reflector;
  private readonly mat: THREE.ShaderMaterial;
  private scale = 0.5;
  private strength = 0.15;

  constructor(radius: number) {
    const geo = new THREE.CircleGeometry(radius, 96);
    this.mesh = new Reflector(geo, {
      textureWidth: 512,
      textureHeight: 512,
      clipBias: 0.003,
      shader: SHADER,
    });
    this.mesh.rotation.x = -Math.PI / 2;
    // Just above the table top, well below any resting tile.
    this.mesh.position.y = 0.002;
    this.mesh.name = 'tableReflection';
    this.mat = this.mesh.material as THREE.ShaderMaterial;
    this.mat.transparent = true;
    this.mat.depthWrite = false;
    const u = this.mat.uniforms;
    if (u.uRadius) u.uRadius.value = radius;
  }

  /** Reflection resolution as a fraction of the drawing buffer (0 hides it). */
  configure(scale: number, strength: number, width: number, height: number): void {
    this.scale = scale;
    this.strength = strength;
    const u = this.mat.uniforms;
    if (u.uStrength) u.uStrength.value = strength;
    this.mesh.visible = scale > 0 && strength > 0;
    this.resize(width, height);
  }

  resize(width: number, height: number): void {
    if (this.scale <= 0) return;
    const w = Math.max(64, Math.round(width * this.scale));
    const h = Math.max(64, Math.round(height * this.scale));
    const rt = this.mesh.getRenderTarget();
    if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
    const u = this.mat.uniforms;
    if (u.uTexel) (u.uTexel.value as THREE.Vector2).set(1 / w, 1 / h);
  }

  get enabled(): boolean {
    return this.mesh.visible && this.strength > 0;
  }
}
