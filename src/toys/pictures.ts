import * as THREE from 'three';
import { FIGURE_ORDER, type FigureKind } from './figureKinds';
import { figureGeometry } from './figures';

/** Small pictures of the characters for the tray, taken once from the real models. */
export function figurePictures(size = 144): Map<FigureKind, string> {
  const out = new Map<FigureKind, string>();
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch {
    return out; // the tray keeps its emoji
  }
  renderer.setSize(size, size, false);
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#d9cfc4', 2.4));
  const sun = new THREE.DirectionalLight('#ffffff', 1.6);
  sun.position.set(-1, 2, 2);
  scene.add(sun);
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const mesh = new THREE.Mesh(undefined, mat);
  mesh.rotation.y = -0.35;
  scene.add(mesh);
  for (const k of FIGURE_ORDER) {
    mesh.geometry = figureGeometry(k);
    const s = mesh.geometry.boundingSphere ?? new THREE.Sphere(new THREE.Vector3(), 0.4);
    const r = s.radius * 1.02;
    Object.assign(cam, { left: -r, right: r, top: r, bottom: -r });
    cam.updateProjectionMatrix();
    cam.position.set(0, s.center.y + 0.5, 3);
    cam.lookAt(0, s.center.y, 0);
    renderer.render(scene, cam);
    out.set(k, renderer.domElement.toDataURL('image/png'));
  }
  mat.dispose();
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
