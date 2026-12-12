import * as THREE from 'three';
import { LIGHTING } from '../config';

/**
 * The table only shows shadows drawn into the coloured-shadow map. Solid things
 * add a twin that only the sun sees, in the colour of the light they let
 * through. The darkest one wins, so overlapping parts don't add up to black.
 */
const mats = new Map<string, THREE.MeshBasicMaterial>();
export function sunTwin(geometry: THREE.BufferGeometry, light = '#8d8a86'): THREE.Mesh {
  let m = mats.get(light);
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color: light,
      fog: false,
      toneMapped: false,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.MinEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    });
    mats.set(light, m);
  }
  const mesh = new THREE.Mesh(geometry, m);
  mesh.layers.set(LIGHTING.tintLayer);
  return mesh;
}
