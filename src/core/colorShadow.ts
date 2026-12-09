import * as THREE from 'three';
import { LIGHTING } from '../config';

/**
 * Coloured shadows (real tiles throw coloured light patches, not grey shadows).
 *
 * Each frame the tiles' tint pass (multiply blending) is rendered from the
 * sun's point of view onto a white target. Where sunlight passes through blue
 * plastic the target turns blue; through blue and yellow it turns green; the
 * thick frame filters more, so it leaves a darker outline. The table then
 * multiplies its direct sunlight by this "transmittance map".
 *
 * Valid for the table only (everything the sun sees above it is between the
 * sun and the table); tiles shadow each other with the regular shadow map.
 */
export class ColorShadow {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.5, 120);
  private rt: THREE.WebGLRenderTarget;
  private readonly white = new THREE.Color(1, 1, 1);
  private readonly prevClear = new THREE.Color();
  private readonly center = new THREE.Vector3();
  private readonly size = new THREE.Vector3();

  /** Shared with the table shader. */
  readonly uniforms = {
    uCS: { value: null as THREE.Texture | null },
    uCSMatrix: { value: new THREE.Matrix4() },
    uCSOn: { value: 0 },
  };

  constructor(size: number) {
    this.rt = this.makeTarget(size);
    this.uniforms.uCS.value = this.rt.texture;
    this.camera.layers.set(LIGHTING.tintLayer);
  }

  private makeTarget(size: number): THREE.WebGLRenderTarget {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    rt.texture.name = 'colorShadow';
    return rt;
  }

  setSize(size: number): void {
    if (this.rt.width === size) return;
    this.rt.dispose();
    this.rt = this.makeTarget(size);
    this.uniforms.uCS.value = this.rt.texture;
  }

  /**
   * @param sunDir unit vector pointing *towards* the sun
   * @param focus  world box around all tiles (null/empty: nothing to shadow)
   */
  update(renderer: THREE.WebGLRenderer, scene: THREE.Scene, sunDir: THREE.Vector3, focus: THREE.Box3 | null, enabled: boolean): void {
    if (!enabled || !focus || focus.isEmpty()) {
      this.uniforms.uCSOn.value = 0;
      return;
    }
    focus.getCenter(this.center);
    focus.getSize(this.size);
    // Quantised so the map doesn't shimmer while a tile is dragged around.
    const r = Math.ceil((this.size.length() / 2 + LIGHTING.colorShadowMargin) * 2) / 2;
    const cam = this.camera;
    cam.left = -r;
    cam.right = r;
    cam.top = r;
    cam.bottom = -r;
    cam.near = 0.5;
    cam.far = 60 + r * 2;
    cam.position.copy(this.center).addScaledVector(sunDir, 30 + r);
    cam.up.set(0, 1, 0);
    if (Math.abs(sunDir.y) > 0.999) cam.up.set(0, 0, 1);
    cam.lookAt(this.center);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.uniforms.uCSMatrix.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);

    const bg = scene.background;
    const fog = scene.fog;
    const prevTarget = renderer.getRenderTarget();
    const prevAlpha = renderer.getClearAlpha();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    renderer.getClearColor(this.prevClear);
    scene.background = null;
    scene.fog = null;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.rt);
    renderer.setClearColor(this.white, 1);
    renderer.clear(true, false, false);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(this.prevClear, prevAlpha);
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    scene.background = bg;
    scene.fog = fog;
    this.uniforms.uCSOn.value = 1;
  }

  /** Patch a lit material (the table) to multiply its direct sunlight by the map. */
  patch(material: THREE.Material): void {
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 uCSMatrix;\nvarying vec3 vCsCoord;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vec4 csClip = uCSMatrix * modelMatrix * vec4(transformed, 1.0);
          vCsCoord = csClip.xyz * 0.5 + 0.5;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uCS;\nuniform float uCSOn;\nvarying vec3 vCsCoord;')
        .replace(
          '#include <lights_fragment_end>',
          `#include <lights_fragment_end>
          {
            vec3 csT = vec3(1.0);
            if (uCSOn > 0.5 && all(greaterThan(vCsCoord.xy, vec2(0.0))) && all(lessThan(vCsCoord.xy, vec2(1.0)))) {
              csT = texture2D(uCS, vCsCoord.xy).rgb;
            }
            reflectedLight.directDiffuse *= csT;
            reflectedLight.directSpecular *= csT;
            #ifdef USE_CLEARCOAT
              clearcoatSpecularDirect *= csT;
            #endif
          }`,
        );
    };
    material.customProgramCacheKey = () => 'colorShadow';
    material.needsUpdate = true;
  }
}
