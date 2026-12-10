import * as THREE from 'three';
import { LIGHTING, LIMITS, QUAKE, QUALITY_AUTO, type LightModeId } from '../config';
import { SunHandle } from '../interaction/SunHandle';
import { AudioEngine } from '../audio/AudioEngine';
import { Haptics, SoundDirector } from '../audio/SoundDirector';
import { DeviceShake, deviceShakeSupported } from '../interaction/DeviceShake';
import { t as tr } from '../text';
import { SettingsScreen } from '../ui/SettingsScreen';
import { BreakTimer, Speech } from '../audio/Speech';
import { Gallery } from '../ui/Gallery';
import { DebugPanel } from '../ui/DebugPanel';
import { Tutorial, tutorialSeen } from '../ui/Tutorial';
import { Effects } from './effects';
import { closedShapeName } from '../snap/closedShape';
import { COLOR_BY_ID, PALETTE } from '../tiles/palette';
import { loadSettings, saveSettings, type Settings } from '../storage/settings';
import { CameraController } from '../interaction/CameraController';
import { InputRouter } from '../interaction/InputRouter';
import { TileDragController } from '../interaction/TileDragController';
import { SnapGhost } from '../interaction/SnapGhost';
import { Snapper, type ScreenProjector } from '../snap/Snapper';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { HoldButton } from '../ui/HoldButton';
import { Emitter, type AppEvents } from './events';
import { History } from './History';
import type { BuildSnapshot } from '../tiles/TileManager';
import { FLAT, TileManager } from '../tiles/TileManager';
import type { Tile } from '../tiles/Tile';
import type { ShapeId } from '../tiles/shapes';
import type { ColorId } from '../tiles/palette';
import { Tray } from '../ui/Tray';
import { TileActions, type TileAction } from '../ui/TileActions';
import { Bin } from '../ui/Bin';
import { hideToast, toast } from '../ui/toast';
import { ICONS, Toolbar } from '../ui/Toolbar';
import { ACTION_ICONS, ADVENTURE_ICONS } from '../ui/icons';
import { Adventure } from '../stages/Adventure';
import { FpsMeter } from './fps';
import { Loop } from './loop';
import {
  QUALITY_PROFILES,
  detectQuality,
  loadQualitySetting,
  lowerQuality,
  saveQualitySetting,
  type QualityLevel,
  type QualitySetting,
} from './quality';
import { Stage } from './stage';

const FLAT_Y = TileManager.restHeightFlat();
const QUALITY_CYCLE: QualitySetting[] = ['auto', 'low', 'medium', 'high'];
const BADGE: Record<QualitySetting, string> = { auto: 'A', low: 'L', medium: 'M', high: 'H' };
const LIGHT_BADGE: Record<LightModeId, string> = { daylight: '☀', evening: '☾', lightTable: '▢' };
const LIGHT_KEY = 'mt.light';

function loadLightMode(): LightModeId {
  try {
    const v = localStorage.getItem(LIGHT_KEY);
    if (v && (LIGHTING.order as string[]).includes(v)) return v as LightModeId;
  } catch {
    /* storage unavailable */
  }
  return 'daylight';
}

export class App {
  readonly stage: Stage;
  readonly camera: CameraController;
  readonly input: InputRouter;
  readonly loop = new Loop();
  private readonly fps = new FpsMeter();
  private readonly views: Toolbar;
  private readonly debug: DebugPanel;
  readonly tiles: TileManager;
  readonly drag: TileDragController;
  private readonly tray: Tray;
  private readonly actions: TileActions;
  private focus = false;
  /** Full screen was entered by the hide-buttons mode (so leaving it ends the mode). */
  private focusFullscreen = false;
  private lockedHintAt = -Infinity;
  private readonly bin: Bin;
  private selected: Tile | null = null;
  private readonly tmpV = new THREE.Vector3();
  readonly events = new Emitter<AppEvents>();
  readonly snapper: Snapper;
  readonly physics: PhysicsWorld;
  private highlighted: number[] = [];
  private readonly ghost: SnapGhost;
  private readonly history = new History<BuildSnapshot>(80);
  private pendingBefore: BuildSnapshot | null = null;
  private historyBar!: Toolbar;
  readonly sunHandle: SunHandle;
  readonly audio = new AudioEngine();
  readonly haptics = new Haptics();
  private readonly sound: SoundDirector;
  private readonly effects: Effects;
  private settings: Settings = loadSettings();
  private settingsScreen!: SettingsScreen;
  private readonly speech = new Speech();
  private readonly breakTimer = new BreakTimer();
  private tutorial!: Tutorial;
  private tutorialChecked = false;
  private gallery!: Gallery;
  private readonly counter: HTMLDivElement;
  private shownCount = -1;
  private cameraMark = new THREE.Vector3();
  private soundBar!: Toolbar;
  /** Closed shapes already cheered for (by sorted tile ids), so each gets one party. */
  private readonly celebrated = new Set<string>();
  private readonly focusBox = new THREE.Box3();
  readonly adventure: Adventure;

  private qualitySetting: QualitySetting;
  private autoLevel: QualityLevel;
  private lowFpsTime = 0;
  private elapsed = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly ui: HTMLElement,
  ) {
    this.qualitySetting = loadQualitySetting();
    const detected = detectQuality();
    this.autoLevel = detected.level;
    console.info(`[quality] auto-detected ${detected.level} (${detected.reason})`);

    this.stage = new Stage(canvas, QUALITY_PROFILES[this.effectiveLevel]);
    this.camera = new CameraController(this.stage.camera, () => ({
      width: canvas.clientWidth,
      height: canvas.clientHeight,
    }));
    this.input = new InputRouter(canvas, this.camera);
    this.input.onUserActivity = () => {
      if (this.camera.autoRotate) this.setAutoRotate(false);
    };

    this.tiles = new TileManager(this.stage.scene, this.stage.scene.environment);
    this.tiles.lib.setAnisotropy(this.stage.qualityProfile.anisotropy);
    this.bin = new Bin(ui);
    this.counter = document.createElement('div');
    this.counter.className = 'tile-count';
    this.counter.setAttribute('aria-live', 'polite');
    ui.appendChild(this.counter);
    this.tray = new Tray(ui, (shape, color, e) => this.spawnFromTray(shape, color, e));
    this.actions = new TileActions(ui, (a) => this.onTileAction(a));
    this.snapper = new Snapper(() => this.tiles.all(), this.tiles.graph);
    this.ghost = new SnapGhost(this.stage.scene, this.tiles.lib);
    this.stage.shadowFocus = () => this.tileBounds();
    this.sunHandle = new SunHandle(this.stage, this.stage.camera, () => ({
      center: this.camera.target,
      distance: this.stage.camera.position.distanceTo(this.camera.target),
    }));
    this.sunHandle.onDragState = () => {
      if (this.camera.autoRotate) this.setAutoRotate(false);
    };
    // The sun is checked before tiles, so it can be grabbed even in front of a build.
    this.input.addClaimant(this.sunHandle);
    this.physics = new PhysicsWorld(this.tiles, this.snapper, this.events);
    this.loop.onFixed(() => this.physics.step());
    this.effects = new Effects(this.stage.scene);
    this.sound = new SoundDirector(this.audio, this.haptics, this.events, this.tiles, this.physics, ui);
    this.applySettings(this.settings);
    this.events.on('snap', ({ tileId }) => this.onSnapped(tileId));
    this.drag = new TileDragController(this.stage.camera, this.tiles, this.physics, this.snapper, this.projector(), this.ghost, this.events, {
      onHighlight: (ids) => this.highlight(ids),
      binRect: () => this.bin.rect(),
      trayRect: () => this.tray.el.getBoundingClientRect(),
      onSelect: (t) => this.select(t),
      onDragState: (active, hot) => this.bin.setState(active, hot),
      dropPointForTap: () => this.freeSpotNear(this.camera.target),
      beginChange: () => this.beginChange(),
      endChange: () => this.endChange(),
      onTapAction: (t, action) => {
        this.select(t);
        this.onTileAction(action);
      },
    });
    this.input.addClaimant(this.drag);
    this.input.onEmptyTap = () => this.select(null);
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.seedDemo();

    this.views = new Toolbar(ui, 'views', [
      { id: 'focus', icon: ICONS.focus, label: 'Hide buttons', toggle: true, onPress: () => this.setFocus(!this.focus) },
      { id: 'lock', icon: ICONS.unlock, label: 'Lock the view', toggle: true, onPress: () => this.toggleViewLock() },
      { id: 'reset', icon: ICONS.home, label: 'Reset view', onPress: () => this.camera.setView('reset') },
      { id: 'top', icon: ICONS.top, label: 'Top view', onPress: () => this.camera.setView('top') },
      { id: 'front', icon: ICONS.front, label: 'Front view', onPress: () => this.camera.setView('front') },
      { id: 'spin', icon: ICONS.spin, label: 'Showcase spin', toggle: true, onPress: () => this.setAutoRotate(!this.camera.autoRotate) },
      { id: 'light', icon: ICONS.light, label: 'Light mode', onPress: () => this.cycleLightMode() },
      { id: 'sun', icon: ICONS.sun, label: 'Move the sun', toggle: true, onPress: () => this.toggleSunHandle() },
      { id: 'quality', icon: ICONS.quality, label: 'Graphics quality', onPress: () => this.cycleQuality() },
    ]);
    this.views.setBadge('quality', BADGE[this.qualitySetting]);
    this.syncLockButton();
    this.input.onLockedDrag = () => {
      const now = performance.now();
      if (now - this.lockedHintAt < 5000) return;
      this.lockedHintAt = now;
      toast(this.ui, tr('toast.lockedDrag'));
    };
    this.input.lockPaused = () => this.tutorial.active;
    document.addEventListener('fullscreenchange', () => {
      // Leaving full screen with the system back gesture or Esc brings the buttons back too.
      if (!document.fullscreenElement && this.focus && this.focusFullscreen) this.setFocus(false);
    });
    this.setLightMode(loadLightMode(), false);
    this.tiles.lib.setFancy(this.stage.qualityProfile.fancyTiles);

    this.historyBar = new Toolbar(ui, 'history', [
      { id: 'menu', icon: ADVENTURE_ICONS.menu, label: 'Menu', onPress: () => this.adventure.back() },
      { id: 'undo', icon: ACTION_ICONS.undo, label: 'Undo', onPress: () => this.undo() },
      { id: 'redo', icon: ACTION_ICONS.redo, label: 'Redo', onPress: () => this.redo() },
      { id: 'crash', icon: ACTION_ICONS.crash, label: 'Crash!', onPress: () => this.crash() },
      { id: 'quake', icon: ACTION_ICONS.quake, label: 'Quake!', onPress: () => this.quake() },
      { id: 'builds', icon: ACTION_ICONS.builds, label: 'My builds', onPress: () => this.gallery.open() },
    ]);
    new HoldButton(this.historyBar.el, ACTION_ICONS.clear, 'Clear all (hold)', 1000, () => this.clearAll(), () => {
      // Without the child lock a tap is enough.
      if (this.settings.childLock) toast(this.ui, tr('toast.holdClear'));
      else this.clearAll();
    });
    this.soundBar = new Toolbar(this.historyBar.el, 'inline', [
      { id: 'sound', icon: this.settings.sound ? ACTION_ICONS.sound : ACTION_ICONS.muted, label: 'Sound', onPress: () => this.changeSettings({ ...this.settings, sound: !this.settings.sound }) },
    ]);
    new HoldButton(this.views.el, ACTION_ICONS.gear, 'Grown-ups (hold)', 1200, () => this.openSettings(), () => {
      if (this.settings.childLock) toast(this.ui, `⚙️ ${tr('settings.gate')}`);
      else this.openSettings();
    });
    this.gallery = new Gallery({
      ui,
      snapshot: () => this.tiles.snapshot(),
      thumbnail: () => this.thumbnail(),
      load: (b) => {
        // Saved builds open in free play.
        if (this.adventure.mode !== 'free') this.adventure.openFree();
        this.loadBuild(b);
      },
      photo: () => this.takePhoto(),
      onSaved: () => this.audio.play('chime', { freq: 880, strength: 0.7 }),
    });
    this.tutorial = new Tutorial({
      ui,
      events: this.events,
      trayPoint: () => {
        const r = this.tray.el.querySelector('.piece:not([hidden])')?.getBoundingClientRect() ?? this.tray.el.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height / 2];
      },
      tablePoint: () => {
        const r = this.canvas.getBoundingClientRect();
        return [r.left + r.width / 2, r.top + r.height * 0.55];
      },
      markCamera: () => this.cameraMark.copy(this.stage.camera.position).sub(this.camera.target),
      cameraTurned: () => {
        const now = this.stage.camera.position.clone().sub(this.camera.target);
        return Math.abs(Math.atan2(now.x, now.z) - Math.atan2(this.cameraMark.x, this.cameraMark.z)) % (Math.PI * 2);
      },
    });
    this.breakTimer.onDue = () => {
      toast(this.ui, tr('toast.timeUp'), 6000);
      this.audio.play('chime', { freq: 523.25, strength: 0.6 });
    };
    this.settingsScreen = new SettingsScreen(ui, this.settings, {
      onChange: (s) => this.changeSettings(s),
      quality: () => this.qualitySetting,
      setQuality: (q) => this.setQuality(q),
      setShake: (on) => this.deviceShake.enable(on),
      replayTutorial: () => this.tutorial.start(),
      resetStars: () => this.adventure.resetProgress(),
      vibrationSupported: typeof navigator.vibrate === 'function',
      shakeSupported: deviceShakeSupported(),
    });
    if (this.settings.shake) {
      // iOS only allows it from a tap: try now, else on the first touch.
      void this.deviceShake.enable(true).then((ok) => {
        if (!ok) window.addEventListener('pointerdown', () => void this.deviceShake.enable(this.settings.shake), { once: true });
      });
    }
    this.events.on('history', ({ canUndo, canRedo }) => {
      this.historyBar.setDisabled('undo', !canUndo);
      this.historyBar.setDisabled('redo', !canRedo);
    });
    this.emitHistory();

    this.debug = new DebugPanel(ui, this.counter, () => this.debugStats());

    this.adventure = new Adventure({
      ui,
      scene: this.stage.scene,
      tiles: this.tiles,
      events: this.events,
      audio: this.audio,
      haptics: this.haptics,
      effects: this.effects,
      isDragging: () => this.drag.dragging,
      quake: () => this.quake(),
      connect: (t, silent) => this.drag.connectCoincident(t, 0.6, silent),
      select: (t) => this.select(t),
      loadBuild: (s) => this.loadBuild(s),
      snapshot: () => this.tiles.snapshot(),
      setTray: (shapes, color) => {
        this.tray.setShapes(shapes);
        if (color) this.tray.setColor(color);
      },
      flashPiece: (shape) => this.tray.flashPiece(shape),
      setTrayColor: (c) => this.tray.setColor(c),
      look: (theta, phi, radius, target) => this.camera.look(theta, phi, radius, target),
      lightMode: () => this.stage.lightMode,
      setLightMode: (id) => this.setLightMode(id, false),
      flashTiles: (ids) => this.flashTiles(ids),
      setScreenOpen: (open) => {
        ui.classList.toggle('screen-open', open);
        if (open) this.select(null);
      },
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.adventure.persist();
    });
    window.addEventListener('pagehide', () => this.adventure.persist());

    this.observeResize();
    this.loop.bindVisibility();
    this.loop.onFrame((dt, alpha) => this.frame(dt, alpha));
  }

  get effectiveLevel(): QualityLevel {
    return this.qualitySetting === 'auto' ? this.autoLevel : this.qualitySetting;
  }

  start(): void {
    this.loop.start();
  }

  // ---------- Tiles ----------

  private spawnFromTray(shape: ShapeId, color: ColorId, e: PointerEvent): void {
    if (!this.tiles.canAdd) {
      toast(this.ui, tr('toast.allTiles', { x: LIMITS.maxTiles }));
      return;
    }
    if (this.input.claimed) return;
    this.beginChange();
    const p = this.floorPointAt(e.clientX, e.clientY) ?? this.camera.target.clone();
    const t = this.tiles.add(shape, color, new THREE.Vector3(p.x, FLAT_Y, p.z), FLAT);
    if (!t) return;
    if (!this.input.beginExternal(this.drag, e.pointerId)) {
      this.tiles.remove(t);
      return;
    }
    this.drag.beginFromTray(t, e);
    this.events.emit('spawn', { tileId: t.id, position: t.targetPos.clone() });
    this.speech.sayTile(color, shape);
  }

  /** A small picture of the table, for My builds. */
  private thumbnail(): string {
    this.select(null);
    this.stage.render();
    const src = this.stage.renderer.domElement;
    const c = document.createElement('canvas');
    const w = 240;
    c.width = w;
    c.height = Math.round((w * 3) / 4);
    const g = c.getContext('2d');
    if (!g) return '';
    // Centre-crop to 4:3.
    const sw = Math.min(src.width, (src.height * 4) / 3);
    const sh = (sw * 3) / 4;
    g.fillStyle = '#f4f6f8';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  }

  /** Save a picture of the build: the share sheet where there is one, else a download. */
  private async takePhoto(): Promise<void> {
    this.select(null);
    this.stage.render();
    // Camera flash.
    const flash = document.createElement('div');
    flash.className = 'photo-flash';
    this.ui.appendChild(flash);
    window.setTimeout(() => flash.remove(), 600);
    const blob = await new Promise<Blob | null>((res) => {
      this.stage.render();
      this.stage.renderer.domElement.toBlob(res, 'image/png');
    });
    if (!blob) return;
    this.audio.play('pop', {});
    const name = `tilly-tiles-${new Date().toISOString().slice(0, 10)}.png`;
    const file = new File([blob], name, { type: 'image/png' });
    try {
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
    } catch {
      /* cancelled: fall back to saving */
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(this.ui, tr('toast.photo'));
  }

  private openSettings(): void {
    this.select(null);
    this.settingsScreen.open(this.settings);
  }

  /** A setting changed (settings screen or the sound button). */
  private toggleViewLock(): void {
    const on = !this.settings.viewLock;
    this.changeSettings({ ...this.settings, viewLock: on });
    this.syncLockButton();
    toast(this.ui, tr(on ? 'toast.viewLocked' : 'toast.viewUnlocked'));
  }

  private syncLockButton(): void {
    this.views.setPressed('lock', this.settings.viewLock);
    this.views.setIcon('lock', this.settings.viewLock ? ICONS.lock : ICONS.unlock);
    this.views.el.querySelector('[data-id="lock"]')?.setAttribute('aria-label', this.settings.viewLock ? 'Unlock the view' : 'Lock the view');
  }

  /** Hide every button except the tray and this one, and go full screen where the browser allows. */
  private setFocus(on: boolean): void {
    if (on === this.focus) return;
    this.focus = on;
    this.ui.classList.toggle('focus', on);
    this.views.setPressed('focus', on);
    this.views.setIcon('focus', on ? ICONS.unfocus : ICONS.focus);
    this.views.el.querySelector('[data-id="focus"]')?.setAttribute('aria-label', on ? 'Show buttons' : 'Hide buttons');
    if (on) {
      toast(this.ui, tr('toast.focus'));
      this.focusFullscreen = false;
      const root = document.documentElement;
      if (document.fullscreenEnabled && !document.fullscreenElement && root.requestFullscreen) {
        root
          .requestFullscreen({ navigationUI: 'hide' })
          .then(() => (this.focusFullscreen = true))
          .catch(() => {
            /* not allowed here: the buttons are hidden anyway */
          });
      }
    } else {
      hideToast();
      if (this.focusFullscreen && document.fullscreenElement) {
        this.focusFullscreen = false;
        void document.exitFullscreen().catch(() => undefined);
      }
    }
  }

  private changeSettings(s: Settings): void {
    this.applySettings(s);
    saveSettings(s);
    const b = this.soundBar.el.querySelector<HTMLButtonElement>('[data-id="sound"]');
    if (b) {
      const badge = b.querySelector('.badge');
      b.innerHTML = s.sound ? ACTION_ICONS.sound : ACTION_ICONS.muted;
      if (badge) b.appendChild(badge);
    }
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    this.input.viewLocked = s.viewLock;
    this.tiles.lib.setSymbols(s.symbols);
    this.ui.classList.toggle('symbols', s.symbols);
    this.speech.enabled = s.speech;
    this.breakTimer.set(s.screenTime);
    this.audio.configure(s.sound, s.volume, s.bedtime);
    this.haptics.enabled = s.vibration;
  }

  /** Sparkles and a little bounce on every snap; a party when a 3D shape is closed. */
  private onSnapped(tileId: number): void {
    const t = this.tiles.get(tileId);
    if (!t) return;
    t.bump();
    this.effects.sparkle(t.targetPos, new THREE.Color(COLOR_BY_ID[t.color].hex));

    const ids = [...this.tiles.graph.component(tileId)].sort((a, b) => a - b);
    const name = closedShapeName(ids, this.tiles.graph, (id) => this.tiles.get(id)?.shape);
    if (!name) return;
    const key = ids.join(',');
    if (this.celebrated.has(key)) return;
    this.celebrated.add(key);
    const center = new THREE.Vector3();
    for (const id of ids) {
      const m = this.tiles.get(id);
      if (m) {
        center.add(m.targetPos);
        m.bump(2.5);
      }
    }
    center.divideScalar(ids.length);
    this.effects.confetti(center.clone().setY(center.y + 0.6), PALETTE.filter((c) => c.id !== 'clear').map((c) => new THREE.Color(c.hex)));
    const banner = document.createElement('div');
    banner.className = 'cheer';
    banner.textContent = name === '3D shape' ? '🎉 You made a 3D shape!' : `🎉 You made a ${name}!`;
    this.ui.appendChild(banner);
    window.setTimeout(() => banner.remove(), 2500);
    this.events.emit('celebrate', { name, tileIds: ids, position: center });
  }

  private floorPointAt(clientX: number, clientY: number): THREE.Vector3 | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.stage.camera);
    return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
  }

  /** A spot near `c` not covered by another tile (spiral search). */
  private freeSpotNear(c: THREE.Vector3): THREE.Vector3 {
    const taken = this.tiles.all().map((t) => t.targetPos);
    for (let i = 0; i < 60; i++) {
      const a = i * 2.4;
      const r = i === 0 ? 0 : 0.9 + Math.sqrt(i) * 0.7;
      const p = new THREE.Vector3(c.x + Math.cos(a) * r, 0, c.z + Math.sin(a) * r);
      if (taken.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > 1.3)) return p;
    }
    return new THREE.Vector3(c.x, 0, c.z);
  }

  // ---------- Undo ----------

  private projector(): ScreenProjector {
    const cam = this.stage.camera;
    const v = new THREE.Vector3();
    return {
      project: (p) => {
        v.copy(p).project(cam);
        return { x: (v.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (-v.y * 0.5 + 0.5) * this.canvas.clientHeight };
      },
      pxPerUnit: (p) => {
        const d = Math.max(0.1, p.distanceTo(cam.position));
        return this.canvas.clientHeight / (2 * d * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)));
      },
    };
  }

  private beginChange(): void {
    this.pendingBefore ??= this.tiles.snapshot();
  }

  private endChange(): void {
    const before = this.pendingBefore;
    this.pendingBefore = null;
    if (before && JSON.stringify(before) !== JSON.stringify(this.tiles.snapshot())) {
      this.history.push(before);
      this.emitHistory();
    }
  }

  private emitHistory(): void {
    this.events.emit('history', { canUndo: this.history.canUndo, canRedo: this.history.canRedo });
  }

  private highlight(ids: number[]): void {
    for (const id of this.highlighted) this.tiles.get(id)?.setSelected(false);
    this.highlighted = ids;
    for (const id of ids) this.tiles.get(id)?.setSelected(true);
  }

  crash(): void {
    if (this.drag.dragging || this.tiles.count === 0) return;
    this.select(null);
    this.beginChange();
    this.events.emit('crash', { position: this.camera.target.clone() });
    this.physics.crash();
    this.endChange();
  }

  /** Swap in a whole build (stages, free play): no undo across it. */
  private loadBuild(s: BuildSnapshot): void {
    this.select(null);
    this.highlight([]);
    this.tiles.restore(s);
    this.history.clear();
    this.pendingBefore = null;
    this.celebrated.clear();
    this.emitHistory();
  }

  /** Light up some tiles for a moment (hints). */
  private flashTiles(ids: number[]): void {
    this.highlight(ids);
    window.setTimeout(() => {
      if (this.highlighted === ids) this.highlight([]);
    }, 2200);
  }

  private readonly deviceShake = new DeviceShake(
    () => this.quake(),
    () => this.drag.dragging || this.adventure.mode === 'home' || this.adventure.mode === 'map',
  );

  /** Shake the table: builds have to ride it out. */
  quake(strength = this.adventure.quakeStrength ?? QUAKE.defaultStrength): void {
    if (this.drag.dragging || this.physics.quaking || this.tiles.count === 0) return;
    this.select(null);
    this.beginChange();
    this.physics.quake(strength, QUAKE.duration);
    this.events.emit('quake', { position: this.camera.target.clone(), strength, duration: QUAKE.duration });
    // The change is recorded once the shaking has stopped.
    window.setTimeout(() => this.endChange(), (QUAKE.duration + QUAKE.calmAfter) * 1000);
  }

  clearAll(): void {
    if (this.drag.dragging || this.tiles.count === 0) return;
    this.select(null);
    this.beginChange();
    for (const t of this.tiles.all()) this.tiles.remove(t);
    this.endChange();
  }

  undo(): void {
    if (this.drag.dragging) return;
    const s = this.history.undo(this.tiles.snapshot());
    if (!s) return;
    this.select(null);
    this.tiles.restore(s);
    this.emitHistory();
  }

  redo(): void {
    if (this.drag.dragging) return;
    const s = this.history.redo(this.tiles.snapshot());
    if (!s) return;
    this.select(null);
    this.tiles.restore(s);
    this.emitHistory();
  }

  private select(t: Tile | null): void {
    if (this.selected && this.selected !== t) this.selected.setSelected(false);
    if (t && t !== this.selected) this.speech.sayTile(t.color, t.shape);
    this.selected = t;
    t?.setSelected(true);
    if (!t) this.actions.hide();
  }

  private onTileAction(a: TileAction): void {
    const t = this.selected;
    if (!t || t.removing) return;
    this.beginChange();
    switch (a) {
      case 'rotate':
      case 'flip':
      case 'stand':
        // Turning a tile pulls it off its neighbours, then it re-joins anything that lines up.
        this.tiles.graph.disconnectTile(t.id);
        this.events.emit('turn', { position: t.targetPos.clone() });
        if (a === 'rotate') this.tiles.rotate90(t);
        else if (a === 'flip') this.tiles.flip(t);
        else this.tiles.toggleStand(t);
        this.drag.connectCoincident(t, 0.4);
        break;
      case 'copy': {
        if (!this.tiles.canAdd) {
          toast(this.ui, `🧲 ${LIMITS.maxTiles} / ${LIMITS.maxTiles}`);
          return;
        }
        // Offset to the camera's right so the copy is visible.
        const right = this.tmpV.setFromMatrixColumn(this.stage.camera.matrixWorld, 0).setY(0).normalize().multiplyScalar(1.25);
        const c = this.tiles.duplicate(t, right);
        if (c) {
          this.events.emit('spawn', { tileId: c.id, position: c.targetPos.clone() });
          this.drag.connectCoincident(c, 0.4);
          this.select(c);
        }
        break;
      }
      case 'trash':
        this.events.emit('trash', { position: t.targetPos.clone() });
        this.tiles.remove(t);
        this.select(null);
        break;
    }
    this.endChange();
  }

  private onKey(e: KeyboardEvent): void {
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (mod && key === 'y') {
      e.preventDefault();
      this.redo();
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 'l' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      this.cycleLightMode();
      return;
    }
    const t = this.selected;
    if (!t) return;
    if (k === 'r') this.onTileAction('rotate');
    else if (k === 'f') this.onTileAction('flip');
    else if (k === 's') this.onTileAction('stand');
    else if (k === 'd' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      this.onTileAction('copy');
    } else if (k === 'delete' || k === 'backspace') this.onTileAction('trash');
    else if (k === 'escape') this.select(null);
  }

  /** A few tiles on first launch so the table isn't empty (and to show colour mixing). */
  private seedDemo(): void {
    const stand = new THREE.Quaternion();
    const add = (shape: ShapeId, color: ColorId, x: number, z: number, q: THREE.Quaternion): void => {
      const t = this.tiles.add(shape, color, new THREE.Vector3(x, 0, z), q);
      if (t) {
        this.tiles.settle(t);
        t.place(t.targetPos, t.targetQuat);
      }
    };
    // A flat cube net to fold, a joined corner, and some loose pieces.
    add('square', 'blue', 0, 0, FLAT);
    add('square', 'red', 1, 0, FLAT);
    add('square', 'yellow', -1, 0, FLAT);
    add('square', 'green', 0, 1, FLAT);
    add('square', 'orange', 0, -1, FLAT);
    add('square', 'purple', 0, -2, FLAT);
    add('square', 'green', 2.6, 1.5, stand);
    add('square', 'blue', 3.6, 1.5, stand);
    add('triangle', 'red', -2.6, 1.8, FLAT);
    add('rectangle', 'orange', -3, -1.2, FLAT);
    add('rightTriangle', 'blue', 2.6, -1.6, FLAT);
    add('square', 'clear', 1.4, 2.8, FLAT);
    for (const t of this.tiles.all()) this.drag.connectCoincident(t, 0);
  }

  private setAutoRotate(on: boolean): void {
    this.camera.autoRotate = on;
    this.views.setPressed('spin', on);
  }

  /** Bounds of all tiles (what can throw coloured shadows), padded by a tile. */
  private tileBounds(): THREE.Box3 | null {
    const b = this.focusBox.makeEmpty();
    for (const t of this.tiles.all()) b.expandByPoint(t.object.position);
    if (b.isEmpty()) return null;
    return b.expandByScalar(1);
  }

  setLightMode(id: LightModeId, announce = true): void {
    this.stage.setLightMode(id);
    const m = this.stage.mode;
    this.tiles.lib.setLook(m.tileGlow, m.rim);
    this.views.setBadge('light', LIGHT_BADGE[id]);
    this.views.setDisabled('sun', !m.movableSun);
    try {
      localStorage.setItem(LIGHT_KEY, id);
    } catch {
      /* ignore */
    }
    if (announce) toast(this.ui, m.label);
  }

  private cycleLightMode(): void {
    const order = LIGHTING.order;
    const next = order[(order.indexOf(this.stage.lightMode) + 1) % order.length] ?? 'daylight';
    this.setLightMode(next);
  }

  private toggleSunHandle(): void {
    const on = !this.sunHandle.isShown;
    this.sunHandle.setShown(on);
    this.views.setPressed('sun', on);
    if (on) toast(this.ui, tr('toast.sun'));
  }

  private cycleQuality(): void {
    const i = QUALITY_CYCLE.indexOf(this.qualitySetting);
    this.setQuality(QUALITY_CYCLE[(i + 1) % QUALITY_CYCLE.length] ?? 'auto');
  }

  private setQuality(q: QualitySetting): void {
    this.qualitySetting = q;
    saveQualitySetting(this.qualitySetting);
    this.views.setBadge('quality', BADGE[this.qualitySetting]);
    this.applyQuality();
  }

  private applyQuality(): void {
    this.stage.applyQuality(QUALITY_PROFILES[this.effectiveLevel]);
    this.tiles.lib.setAnisotropy(this.stage.qualityProfile.anisotropy);
    this.tiles.lib.setFancy(this.stage.qualityProfile.fancyTiles);
    this.resize();
    this.lowFpsTime = 0;
  }

  private observeResize(): void {
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.canvas);
    window.addEventListener('orientationchange', () => this.resize());
    this.resize();
  }

  private resize(): void {
    this.stage.resize(this.canvas.clientWidth, this.canvas.clientHeight);
  }

  private frame(dt: number, alpha: number): void {
    this.elapsed += dt;
    this.fps.update(dt);
    this.camera.update(dt);
    // Quake: the camera rides the shaking table a little.
    const qo = this.physics.quakeOffset;
    if (qo.x || qo.y) {
      this.stage.camera.position.x += qo.x * QUAKE.cameraShake;
      this.stage.camera.position.z += qo.y * QUAKE.cameraShake;
    }
    this.drag.update();
    this.tiles.update(dt, alpha);
    this.ghost.update(dt);
    this.sunHandle.update(dt);
    this.effects.update(dt);
    this.adventure.update(dt);
    this.tutorial.update();
    if (!this.tutorial.active && !this.tutorialChecked && (this.adventure.mode === 'free' || this.adventure.mode === 'stage')) {
      this.tutorialChecked = true;
      if (!tutorialSeen()) this.tutorial.start();
    }
    if (!document.hidden) this.breakTimer.update(dt);
    if (this.tiles.count !== this.shownCount) {
      this.shownCount = this.tiles.count;
      this.counter.textContent = `🧲 ${this.shownCount}`;
      this.counter.hidden = this.shownCount === 0;
    }
    this.sound.update(dt, this.stage.camera);
    this.updateActionsPosition();
    this.stage.render();
    this.monitorPerformance(dt);

    this.debug.update();
  }

  private debugStats(): string {
    const c = this.camera.state;
    const info = this.stage.renderer.info;
    return (
      `fps ${this.fps.fps.toFixed(0)}   quality ${this.effectiveLevel} (${this.qualitySetting})\n` +
      `tiles ${this.tiles.count}   joins ${this.tiles.graph.size}   hinges ${this.physics.hingeCount}   asleep ${this.physics.sleepingCount}\n` +
      `physics ${this.physics.stepMs.toFixed(2)} ms   draw calls ${info.render.calls}   triangles ${info.render.triangles}\n` +
      `camera θ ${c.theta.toFixed(2)}  φ ${c.phi.toFixed(2)}  r ${c.radius.toFixed(1)}`
    );
  }

  private updateActionsPosition(): void {
    const t = this.selected;
    if (!t || t.removing || this.drag.dragging) {
      this.actions.hide();
      return;
    }
    const top = t.object.position.clone();
    top.y += 0.75;
    top.project(this.stage.camera);
    if (top.z > 1) {
      this.actions.hide();
      return;
    }
    const r = this.canvas.getBoundingClientRect();
    this.actions.show(r.left + (top.x * 0.5 + 0.5) * r.width, r.top + (-top.y * 0.5 + 0.5) * r.height);
  }

  /** In auto mode, step quality down if the device can't keep up. */
  private monitorPerformance(dt: number): void {
    if (this.qualitySetting !== 'auto' || this.elapsed < QUALITY_AUTO.warmupSec) return;
    if (this.fps.fps < QUALITY_AUTO.downgradeFps) this.lowFpsTime += dt;
    else this.lowFpsTime = Math.max(0, this.lowFpsTime - dt);
    if (this.lowFpsTime > QUALITY_AUTO.downgradeAfterSec) {
      const next = lowerQuality(this.autoLevel);
      if (next) {
        console.info(`[quality] low fps (${this.fps.fps.toFixed(0)}), stepping down to ${next}`);
        this.autoLevel = next;
        this.applyQuality();
      }
      this.lowFpsTime = 0;
    }
  }
}
