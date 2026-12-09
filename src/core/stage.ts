import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CAMERA, LIGHTING, TABLE, WORLD, type LightModeDef, type LightModeId } from '../config';
import type { QualityProfile } from './quality';
import { ColorShadow } from './colorShadow';
import { TableReflection } from './tableReflection';

const SUN_DISTANCE = 22;

function roundedRect(w: number, d: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/**
 * Owns renderer, scene, camera, environment lighting, lights, the table and
 * all lighting effects (light modes, movable sun, coloured shadows, reflection).
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly sun: THREE.DirectionalLight;
  readonly fill: THREE.HemisphereLight;
  /** Shines up through tiles in light-table mode. */
  readonly under: THREE.DirectionalLight;
  readonly floor: THREE.Mesh;
  readonly colorShadow: ColorShadow;
  readonly reflection: TableReflection;
  private readonly floorMaterial: THREE.MeshPhysicalMaterial;
  private readonly panel: THREE.Group;
  private readonly background = new THREE.Color();
  private readonly sunDir = new THREE.Vector3();
  private quality: QualityProfile;
  private modeId: LightModeId = 'daylight';

  /** Box around everything that casts coloured shadows (set by the app). */
  shadowFocus: (() => THREE.Box3 | null) | null = null;

  constructor(canvas: HTMLCanvasElement, quality: QualityProfile) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: quality.antialias,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = quality.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);

    // Background + distance fog so the table edge melts into the room.
    this.scene.background = this.background;
    this.scene.fog = new THREE.Fog(this.background, 45, 120);

    // Image-based lighting: a believable room reflected in glossy surfaces.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = envRT.texture;
    pmrem.dispose();

    // Soft fill so nothing goes pitch black.
    this.fill = new THREE.HemisphereLight('#fff6ea', '#b48a62', 0.3);
    this.scene.add(this.fill);

    // Key "window/sun" light with soft shadows (tiles shadow each other here;
    // the table gets coloured shadows from ColorShadow instead).
    this.sun = new THREE.DirectionalLight('#fff3e0', 3.2);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    const ext = 14;
    s.camera.left = -ext;
    s.camera.right = ext;
    s.camera.top = ext;
    s.camera.bottom = -ext;
    s.camera.near = 1;
    s.camera.far = 60;
    s.bias = -0.0004;
    s.normalBias = 0.02;
    this.scene.add(this.sun, this.sun.target);

    this.under = new THREE.DirectionalLight('#f4f7ff', 0);
    this.under.position.set(0, -10, 0);
    this.scene.add(this.under, this.under.target);

    // Plain white play surface: nothing competes with the tiles, and coloured
    // light patches show up clearly on it.
    this.floorMaterial = new THREE.MeshPhysicalMaterial({
      color: TABLE.color,
      roughness: 0.6,
      metalness: 0,
      clearcoat: 0.25,
      clearcoatRoughness: 0.4,
    });
    this.colorShadow = new ColorShadow(quality.colorShadowSize);
    this.colorShadow.patch(this.floorMaterial);
    const top = new THREE.CircleGeometry(WORLD.tableRadius, 96);
    top.rotateX(-Math.PI / 2);
    this.floor = new THREE.Mesh(top, this.floorMaterial);
    this.floor.receiveShadow = false;
    this.floor.name = 'floor';
    this.scene.add(this.floor);

    const rim = new THREE.CylinderGeometry(WORLD.tableRadius, WORLD.tableRadius * 0.995, WORLD.tableThickness, 96, 1, true);
    const rimMat = new THREE.MeshStandardMaterial({ color: TABLE.edgeColor, roughness: 0.6 });
    const rimMesh = new THREE.Mesh(rim, rimMat);
    rimMesh.position.y = -WORLD.tableThickness / 2;
    this.scene.add(rimMesh);

    this.reflection = new TableReflection(WORLD.tableRadius);
    this.scene.add(this.reflection.mesh);

    this.panel = this.buildLightPanel();
    this.scene.add(this.panel);

    this.applyMode();
    this.applyQuality(quality);
  }

  /** A frosted acrylic light pad set into the table. */
  private buildLightPanel(): THREE.Group {
    const { width, depth, radius } = LIGHTING.lightPanel;
    const g = new THREE.Group();
    g.name = 'lightPanel';
    const glow = new THREE.ShapeGeometry(roundedRect(width, depth, radius), 8);
    glow.rotateX(-Math.PI / 2);
    // Brighter in the middle, like an LED panel behind frosted acrylic.
    const pos = glow.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) / (width / 2);
      const dz = pos.getZ(i) / (depth / 2);
      const k = 1 - 0.12 * Math.min(1, dx * dx + dz * dz);
      colors.set([k, k, k], i * 3);
    }
    glow.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const glowMat = new THREE.MeshBasicMaterial({ color: '#ffffff', vertexColors: true, toneMapped: false, fog: false });
    const glowMesh = new THREE.Mesh(glow, glowMat);
    glowMesh.position.y = 0.001;
    const frame = new THREE.ShapeGeometry(roundedRect(width + 0.5, depth + 0.5, radius + 0.25), 8);
    frame.rotateX(-Math.PI / 2);
    const frameMesh = new THREE.Mesh(frame, new THREE.MeshStandardMaterial({ color: '#dcdde3', roughness: 0.4 }));
    frameMesh.position.y = 0.0005;
    g.add(frameMesh, glowMesh);
    g.visible = false;
    return g;
  }

  get lightMode(): LightModeId {
    return this.modeId;
  }

  get mode(): LightModeDef {
    return LIGHTING.modes[this.modeId];
  }

  /** Switch light mode; resets the sun to that mode's default position. */
  setLightMode(id: LightModeId): void {
    this.modeId = id;
    this.applyMode();
  }

  private applyMode(): void {
    const m = this.mode;
    this.background.set(m.background);
    (this.scene.fog as THREE.Fog).color.set(m.background);
    this.renderer.toneMappingExposure = m.exposure;
    this.scene.environmentIntensity = m.envIntensity;
    this.sun.color.set(m.sunColor);
    this.sun.intensity = m.sunIntensity;
    this.sun.shadow.intensity = m.shadowIntensity;
    this.fill.color.set(m.hemiSky);
    this.fill.groundColor.set(m.hemiGround);
    this.fill.intensity = m.hemiIntensity;
    this.under.intensity = m.underIntensity;
    this.panel.visible = m.lightPanel;
    this.setSunAngles(m.sunAzimuth, m.sunElevation);
    this.configureReflection();
  }

  /** Unit vector pointing towards the sun. */
  get sunDirection(): THREE.Vector3 {
    return this.sunDir;
  }

  setSunAngles(azimuth: number, elevation: number): void {
    const el = THREE.MathUtils.clamp(elevation, LIGHTING.sunMinElevation, LIGHTING.sunMaxElevation);
    this.sunDir.set(Math.cos(el) * Math.cos(azimuth), Math.sin(el), Math.cos(el) * Math.sin(azimuth));
    this.sun.position.copy(this.sunDir).multiplyScalar(SUN_DISTANCE);
    this.sun.target.position.set(0, 0, 0);
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Point the sun along a direction (clamped to sensible elevations). */
  setSunDirection(dir: THREE.Vector3): void {
    const d = dir.clone().normalize();
    this.setSunAngles(Math.atan2(d.z, d.x), Math.asin(THREE.MathUtils.clamp(d.y, -1, 1)));
  }

  private configureReflection(): void {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.reflection.configure(this.quality.reflectionScale, this.mode.reflection, size.x, size.y);
  }

  applyQuality(q: QualityProfile): void {
    this.quality = q;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q.maxPixelRatio));
    this.renderer.shadowMap.enabled = q.shadows;
    this.sun.castShadow = q.shadows;
    const s = this.sun.shadow;
    if (s.mapSize.x !== q.shadowMapSize) {
      s.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      s.map?.dispose();
      s.map = null;
    }
    s.radius = q.shadowRadius;
    this.colorShadow.setSize(q.colorShadowSize);
    this.configureReflection();
    this.renderer.shadowMap.needsUpdate = true;
    // Material programs depend on shadow state; force recompilation.
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (Array.isArray(m)) m.forEach((mm) => (mm.needsUpdate = true));
      else if (m) m.needsUpdate = true;
    });
  }

  get qualityProfile(): QualityProfile {
    return this.quality;
  }

  resize(width: number, height: number): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.reflection.resize(size.x, size.y);
  }

  render(): void {
    // On the light table the light comes from below: no sun shadows on the table.
    const colored = this.quality.shadows && this.mode.sunIntensity > 1;
    this.colorShadow.update(this.renderer, this.scene, this.sunDir, this.shadowFocus?.() ?? null, colored);
    this.renderer.render(this.scene, this.camera);
  }
}
