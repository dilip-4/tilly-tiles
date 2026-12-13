import * as THREE from 'three';
import { LIGHTING, LIMITS, QUAKE, QUALITY_AUTO, type LightModeId } from '../config';
import { SunHandle } from '../interaction/SunHandle';
import { AudioEngine } from '../audio/AudioEngine';
import { Haptics, SoundDirector } from '../audio/SoundDirector';
import { DeviceShake, deviceShakeSupported } from '../interaction/DeviceShake';
import { t as tr, type Key } from '../text';
import { SettingsScreen } from '../ui/SettingsScreen';
import { BreakTimer, Speech } from '../audio/Speech';
import { Gallery } from '../ui/Gallery';
import { DebugPanel } from '../ui/DebugPanel';
import { Tutorial, tutorialSeen } from '../ui/Tutorial';
import { Effects } from './effects';
import { closedShapeName } from '../snap/closedShape';
import { COLOR_BY_ID, PALETTE } from '../tiles/palette';
import { loadSettings, privacySignal, saveSettings, type Settings } from '../storage/settings';
import { CameraController } from '../interaction/CameraController';
import { InputRouter } from '../interaction/InputRouter';
import { TileDragController } from '../interaction/TileDragController';
import { SnapGhost } from '../interaction/SnapGhost';
import { Snapper, type ScreenProjector } from '../snap/Snapper';
import { PhysicsWorld } from '../physics/PhysicsWorld';
import { HoldButton } from '../ui/HoldButton';
import { MorePanel } from '../ui/MorePanel';
import { Emitter, type AppEvents } from './events';
import { History } from './History';
import type { BuildSnapshot } from '../tiles/TileManager';
import { FLAT, TileManager } from '../tiles/TileManager';
import type { Tile } from '../tiles/Tile';
import { SHAPES, restHeight, type ShapeId } from '../tiles/shapes';
import type { ColorId } from '../tiles/palette';
import { Tray } from '../ui/Tray';
import { TileActions, type TileAction } from '../ui/TileActions';
import { Bin } from '../ui/Bin';
import { hideToast, toast } from '../ui/toast';
import { ICONS, Toolbar } from '../ui/Toolbar';
import { ACTION_ICONS, ADVENTURE_ICONS } from '../ui/icons';
import { Adventure } from '../stages/Adventure';
import { FIGURES } from '../toys/figureKinds';
import { MarbleRuns, type TrackPart } from '../toys/MarbleRuns';
import { figurePictures } from '../toys/pictures';
import { ToyDrag } from '../toys/ToyDrag';
import { Toys, type Toy, type ToyKind } from '../toys/Toys';
import { MARBLE_RADIUS, isTrack, middleOf, startFor, type TrackKind } from '../toys/track';
import { FpsMeter } from './fps';
import { STATS_URL, type Stats } from '../stats/Stats';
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
  readonly toys: Toys;
  readonly runs: MarbleRuns;
  readonly toyDrag: ToyDrag;
  private readonly tray: Tray;
  private readonly actions: TileActions;
  private focus = false;
  /** Full screen was entered by the hide-buttons mode (so leaving it ends the mode). */
  private focusFullscreen = false;
  private turnHintAt = -Infinity;
  private readonly bin: Bin;
  private selected: Tile | null = null;
  /** The car the view is following. */
  private car: Tile | null = null;
  private marble: Toy | null = null;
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
  private more!: MorePanel;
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
    private readonly stats: Stats,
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
    this.tray = new Tray(
      ui,
      (shape, color, e) => this.spawnFromTray(shape, color, e),
      (kind, color, e) => this.spawnToy(kind, color, e),
    );
    this.tray.setPictures(figurePictures());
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
    this.toys = new Toys(this.stage.scene, this.physics);
    this.runs = new MarbleRuns(this.stage.scene, this.physics);
    this.loop.onFixed(() => {
      this.physics.step();
      for (const t of this.toys.step()) this.toys.remove(t);
    });
    this.effects = new Effects(this.stage.scene);
    this.sound = new SoundDirector(this.audio, this.haptics, this.events, this.tiles, this.physics, ui);
    this.applySettings(this.settings);
    this.events.on('snap', ({ tileId }) => this.onSnapped(tileId));
    this.drag = new TileDragController(this.stage.camera, this.tiles, this.physics, this.snapper, this.projector(), this.ghost, this.events, {
      onHighlight: (ids) => this.highlight(ids),
      binRect: () => this.bin.rect(),
      trayRect: () => this.tray.el.getBoundingClientRect(),
      // Shadow tiles have no buttons: a tap turns them.
      onSelect: (t) => this.select(this.adventure.puppets ? null : t),
      onDragState: (active, hot) => this.bin.setState(active, hot),
      dropPointForTap: () => this.freeSpotNear(this.camera.target),
      beginChange: () => this.beginChange(),
      endChange: () => this.endChange(),
      onTapAction: (t, action) => {
        if (this.adventure.puppets) {
          this.beginChange();
          for (let i = action === 'flip' ? 2 : 1; i > 0; i--) this.adventure.turnPuppet(t);
          this.endChange();
          return;
        }
        this.select(t);
        this.onTileAction(action);
      },
    });
    this.toyDrag = new ToyDrag(this.stage.camera, canvas, this.toys, this.runs, this.tiles, this.projector(), {
      binRect: () => this.bin.rect(),
      trayRect: () => this.tray.el.getBoundingClientRect(),
      onDragState: (active, hot) => this.bin.setState(active, hot),
      beginChange: () => this.beginChange(),
      endChange: () => this.endChange(),
      onTouch: () => this.select(null),
      onTapToy: (t) => this.tapToy(t),
      onTapTrack: (part) => this.tapTrack(part),
      onTrayTapToy: (t) => this.placeTappedToy(t),
      onTrayTapTrack: (part) => this.placeTappedTrack(part),
      onPickup: (at) => this.audio.play('pickup', { position: at }),
      onDrop: (at) => this.audio.play('drop', { position: at }),
      onJoin: (at) => this.joined(at),
      onTrash: (at) => this.audio.play('trash', { position: at }),
      standAt: (t, feet) => this.standAt(t, feet),
    });
    // Before tiles: a character can be picked up through a see-through wall.
    this.input.addClaimant(this.toyDrag);
    this.input.addClaimant(this.drag);
    this.input.onEmptyTap = () => this.select(null);
    window.addEventListener('keydown', (e) => this.onKey(e));
    this.seedDemo();

    this.views = new Toolbar(ui, 'views', [
      { id: 'focus', icon: ICONS.focus, label: 'Hide buttons', toggle: true, onPress: () => this.setFocus(!this.focus) },
      { id: 'turnLeft', icon: ICONS.turnLeft, label: 'Turn the table left', onPress: () => this.turnTable(1) },
      { id: 'turnRight', icon: ICONS.turnRight, label: 'Turn the table right', onPress: () => this.turnTable(-1) },
      { id: 'reset', icon: ICONS.home, label: 'Reset view', onPress: () => this.camera.setView('reset', this.homeSpot()) },
      { id: 'top', icon: ICONS.top, label: 'Top view', onPress: () => this.camera.setView('top') },
      { id: 'front', icon: ICONS.front, label: 'Front view', onPress: () => this.camera.setView('front') },
      { id: 'spin', icon: ICONS.spin, label: 'Showcase spin', toggle: true, onPress: () => this.setAutoRotate(!this.camera.autoRotate) },
      { id: 'light', icon: ICONS.light, label: 'Light mode', onPress: () => this.cycleLightMode() },
      { id: 'sun', icon: ICONS.sun, label: 'Move the sun', toggle: true, onPress: () => this.toggleSunHandle() },
      { id: 'quality', icon: ICONS.quality, label: 'Graphics quality', onPress: () => this.cycleQuality() },
      { id: 'more', icon: ICONS.more, label: 'More buttons', toggle: true, onPress: () => this.more.toggle() },
    ]);
    this.views.setBadge('quality', BADGE[this.qualitySetting]);
    this.input.onIgnoredDrag = () => {
      // Only when nothing else is going on, and not over and over.
      if (this.dragging) return;
      const now = performance.now();
      if (now - this.turnHintAt < 20000) return;
      this.turnHintAt = now;
      toast(this.ui, tr('toast.twoFingers'));
    };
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
    const clear = (): void => {
      this.more.close();
      this.clearAll();
    };
    const clearBtn = new HoldButton(this.historyBar.el, ACTION_ICONS.clear, 'Clear all (hold)', 1000, clear, () => {
      // Without the child lock a tap is enough.
      if (this.settings.childLock) toast(this.ui, tr('toast.holdClear'));
      else clear();
    });
    this.soundBar = new Toolbar(this.historyBar.el, 'inline', [
      { id: 'sound', icon: this.settings.sound ? ACTION_ICONS.sound : ACTION_ICONS.muted, label: 'Sound', onPress: () => this.changeSettings({ ...this.settings, sound: !this.settings.sound }) },
    ]);
    const gearBtn = new HoldButton(this.views.el, ACTION_ICONS.gear, 'Grown-ups (hold)', 1200, () => this.openSettings(), () => {
      if (this.settings.childLock) toast(this.ui, `⚙️ ${tr('settings.gate')}`);
      else this.openSettings();
    });
    const bar = (b: Toolbar, id: string): HTMLElement | null => b.el.querySelector<HTMLElement>(`[data-id="${id}"]`);
    this.more = new MorePanel(
      ui,
      [
        { el: bar(this.historyBar, 'builds'), label: 'My builds' },
        { el: bar(this.historyBar, 'crash'), label: 'Crash' },
        { el: bar(this.historyBar, 'quake'), label: 'Quake' },
        { el: bar(this.historyBar, 'redo'), label: 'Redo', keepOpen: true },
        { el: bar(this.views, 'top'), label: 'From top' },
        { el: bar(this.views, 'front'), label: 'From front' },
        { el: bar(this.views, 'spin'), label: 'Spin' },
        { el: bar(this.views, 'light'), label: 'Light', keepOpen: true },
        { el: bar(this.views, 'sun'), label: 'Move sun' },
        { el: bar(this.soundBar, 'sound'), label: 'Sound', keepOpen: true },
        { el: bar(this.views, 'quality'), label: 'Graphics', keepOpen: true },
        { el: clearBtn.el, label: 'Clear all' },
        { el: gearBtn.el, label: 'Grown-ups' },
      ],
      (open) => {
        this.views.setPressed('more', open);
        if (open) this.select(null);
      },
    );
    this.gallery = new Gallery({
      ui,
      snapshot: () => this.snapshot(),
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
      replayTutorial: () => {
        this.tray.setTab('tiles');
        this.tutorial.start();
      },
      resetStars: () => this.adventure.resetProgress(),
      statsHere: !!STATS_URL,
      statsBlocked: privacySignal(),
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
      stats: this.stats,
      scene: this.stage.scene,
      tiles: this.tiles,
      events: this.events,
      audio: this.audio,
      haptics: this.haptics,
      effects: this.effects,
      isDragging: () => this.dragging,
      quake: () => this.quake(),
      pin: (ids) => this.physics.pin(ids),
      setPuppets: (on) => {
        this.drag.puppets = on;
        this.physics.magnets = !on;
        // The room light shines the same way as the lamp, so there is only one shadow to look at.
        if (on) this.stage.setSunAngles(Math.PI / 2, 0.45);
      },
      driveAll: () => {
        for (const t of this.tiles.all()) if (t.shape === 'wheels') this.physics.drive(t.id);
      },
      connect: (t, silent) => this.drag.connectCoincident(t, 0.6, silent),
      select: (t) => this.select(t),
      loadBuild: (s) => this.loadBuild(s),
      snapshot: () => this.snapshot(),
      setTray: (shapes, color) => {
        this.tray.setShapes(shapes);
        if (color) this.tray.setColor(color);
      },
      flashPiece: (shape) => this.tray.flashPiece(shape),
      setTrayColor: (c) => this.tray.setColor(c),
      trayTop: () => this.tray.el.offsetTop,
      look: (theta, phi, radius, target) => this.camera.look(theta, phi, radius, target),
      lightMode: () => this.stage.lightMode,
      setLightMode: (id) => this.setLightMode(id, false),
      flashTiles: (ids) => this.flashTiles(ids),
      say: (text) => this.speech.say(text),
      setScreenOpen: (open) => {
        ui.classList.toggle('screen-open', open);
        if (open) this.select(null);
      },
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.adventure.persist();
    });
    window.addEventListener('pagehide', () => this.adventure.persist());

    this.stats.place = () => this.adventure.place;
    this.stats.fps = () => this.fps.fps;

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
    // In a shadow stage tiles are always standing up.
    const up = this.adventure.puppets;
    const y = up ? -Math.min(...SHAPES[shape].polygon.map((q) => q.y)) : restHeight(shape);
    const t = this.tiles.add(shape, color, new THREE.Vector3(p.x, y, p.z), up ? new THREE.Quaternion() : FLAT);
    if (!t) return;
    if (!this.input.beginExternal(this.drag, e.pointerId)) {
      this.tiles.remove(t);
      return;
    }
    this.drag.beginFromTray(t, e);
    this.events.emit('spawn', { tileId: t.id, position: t.targetPos.clone() });
    // In a counting stage the count is said instead.
    if (!this.adventure.counting) this.speech.sayTile(color, shape);
  }

  // ---------- Characters and marble runs ----------

  /** A heading along the screen, left to right (so a new run goes downhill to the right). */
  private rightward(): number {
    const r = this.tmpV.setFromMatrixColumn(this.stage.camera.matrixWorld, 0);
    return Math.atan2(r.z, r.x);
  }

  private facingCamera(p: THREE.Vector3): number {
    return Math.atan2(this.stage.camera.position.x - p.x, this.stage.camera.position.z - p.z);
  }

  private spawnToy(kind: ToyKind | TrackKind, color: ColorId, e: PointerEvent): void {
    if (this.input.claimed) return;
    const track = isTrack(kind);
    if (track && this.runs.count >= LIMITS.maxTrack) {
      toast(this.ui, tr('toast.allTrack', { x: LIMITS.maxTrack }));
      return;
    }
    if (!track && kind !== 'marble' && this.toys.figures().length >= LIMITS.maxFigures) {
      toast(this.ui, tr('toast.allFriends', { x: LIMITS.maxFigures }));
      return;
    }
    if (!this.input.beginExternal(this.toyDrag, e.pointerId)) return;
    this.select(null);
    this.beginChange();
    const at = this.floorPointAt(e.clientX, e.clientY) ?? this.camera.target.clone();
    this.audio.play('pop', { position: at });
    this.speech.say(tr((track ? `track.${kind}` : `toy.${kind}`) as Key));
    if (track) this.toyDrag.beginFromTray({ part: this.runs.make(kind, color) }, this.rightward(), e);
    else {
      const old = this.toys.marbles();
      if (kind === 'marble' && old.length >= LIMITS.maxMarbles && old[0]) this.toys.remove(old[0]);
      this.toyDrag.beginFromTray({ toy: this.toys.add(kind, color, at, this.facingCamera(at)) }, 0, e);
    }
  }

  /** The nearest clear spot to stand: not half inside a wall or on another friend. */
  private standAt(t: Toy, feet: THREE.Vector3): THREE.Vector3 {
    if (t.kind === 'marble') return feet;
    const { radius, height } = FIGURES[t.kind];
    for (const r of [0, 0.1, 0.2, 0.3, 0.42, 0.55, 0.7, 0.9]) {
      for (let k = 0; k < (r ? 12 : 1); k++) {
        const a = (k / 12) * Math.PI * 2;
        const p = feet.clone().add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
        if (this.physics.isClear(p, radius, height, t.body)) return p;
      }
    }
    return feet;
  }

  private placeTappedToy(t: Toy): void {
    if (t.kind === 'marble') {
      this.launch(t);
      return;
    }
    this.toys.place(t, this.standAt(t, this.freeSpotNear(this.camera.target, 0.8)));
    this.toys.hop(t, this.facingCamera(t.pos));
  }

  /** A marble goes to the top of the longest run. */
  private launch(t: Toy): void {
    const run = this.runs.longest();
    if (run) this.toys.place(t, this.runs.top(run));
    else {
      this.toys.place(t, this.freeSpotNear(this.camera.target).setY(1.2));
      toast(this.ui, tr('toast.needTrack'), 3200);
    }
    t.rolling = true;
    this.marble = t;
  }

  /** A tapped piece goes on the end of the longest run, where it has the most room. */
  private placeTappedTrack(part: TrackPart): void {
    const j = this.runs.bestJoin(part);
    if (j) {
      this.runs.join(part, j);
      this.joined(part.object.position.clone());
      this.camera.follow(this.runs.middleOfPart(part), 1);
      return;
    }
    const p = this.freeSpotNear(this.camera.target);
    const mid = middleOf(part.k, part.f);
    this.runs.addRun(part, startFor({ x: p.x, z: p.z, yaw: this.rightward() + mid.yaw }, mid));
  }

  private joined(at: THREE.Vector3): void {
    this.audio.play('snap', { position: at, strength: 0.6 });
    this.effects.sparkle(at.clone().setY(at.y + 0.2), new THREE.Color('#ffd21c'));
    this.haptics.buzz(12, 0);
  }

  private tapToy(t: Toy): void {
    this.audio.play('pop', { position: t.pos.clone() });
    this.speech.say(tr(`toy.${t.kind}`));
    if (t.kind === 'marble') this.launch(t);
    else this.toys.hop(t, this.facingCamera(t.pos));
  }

  /** Tap a bend to turn it the other way, a lone slide to turn it round. */
  private tapTrack(part: TrackPart): void {
    this.beginChange();
    const at = part.object.position.clone();
    const run = this.runs.find(part)?.run;
    if (part.k === 'straight') {
      // A slide on its own turns. In a run nothing moves, or everything would.
      if (run?.parts.length === 1) this.runs.turn(run, Math.PI / 4);
      else {
        this.audio.play('pop', { position: at });
        this.endChange();
        return;
      }
    } else if (!this.runs.bend(part)) {
      this.audio.play('bloop');
      this.endChange();
      return;
    }
    this.events.emit('turn', { position: at });
    this.endChange();
  }

  /** A marble that reaches the end of a run gets a little cheer. */
  private cheerMarbles(): void {
    const rolling = this.toys.marbles().filter((t) => t.rolling && !t.held && t.pos.y < MARBLE_RADIUS + 0.12);
    if (!rolling.length) return;
    const ends = this.runs.exits();
    for (const t of rolling) {
      if (!ends.some((e) => Math.hypot(e.x - t.pos.x, e.z - t.pos.z) < 0.4)) continue;
      t.rolling = false;
      this.audio.play('chime', { freq: 783.99, strength: 0.8, position: t.pos.clone() });
      this.effects.sparkle(t.pos.clone().setY(0.4), new THREE.Color('#ffd21c'), 20);
    }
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
    this.more.close();
    this.select(null);
    this.settingsScreen.open(this.settings);
  }

  /** The turn buttons: an eighth of a turn each press. */
  private turnTable(dir: 1 | -1): void {
    this.setAutoRotate(false);
    this.camera.turnBy((dir * Math.PI) / 4);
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

  /** A setting changed (settings screen or the sound button). */
  private changeSettings(s: Settings): void {
    this.applySettings(s);
    saveSettings(s);
    this.soundBar.setIcon('sound', s.sound ? ACTION_ICONS.sound : ACTION_ICONS.muted);
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    this.tiles.lib.setSymbols(s.symbols);
    this.ui.classList.toggle('symbols', s.symbols);
    this.speech.enabled = s.speech;
    this.breakTimer.set(s.screenTime);
    this.stats.setOn(s.stats);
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
  private freeSpotNear(c: THREE.Vector3, gap = 1.3): THREE.Vector3 {
    const taken = [...this.tiles.all().map((t) => t.targetPos), ...this.toys.all().map((t) => t.pos), ...this.runs.runs.flatMap((r) => r.parts.map((q) => q.object.position))];
    for (let i = 0; i < 60; i++) {
      const a = i * 2.4;
      const r = i === 0 ? 0 : (0.9 + Math.sqrt(i) * 0.7) * (gap / 1.3);
      const p = new THREE.Vector3(c.x + Math.cos(a) * r, 0, c.z + Math.sin(a) * r);
      if (taken.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > gap)) return p;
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

  private get dragging(): boolean {
    return this.drag.dragging || this.toyDrag.dragging;
  }

  private get isEmpty(): boolean {
    return this.tiles.count === 0 && this.runs.count === 0 && this.toys.all().length === 0;
  }

  /** Everything on the table that is kept: tiles, characters and marble runs. */
  private snapshot(): BuildSnapshot {
    const s = this.tiles.snapshot();
    const toys = this.toys.snapshot();
    const runs = this.runs.snapshot();
    return { ...s, ...(toys.length ? { toys } : {}), ...(runs.length ? { runs } : {}) };
  }

  private restore(s: BuildSnapshot): void {
    this.tiles.restore(s);
    this.toys.restore(s.toys ?? []);
    this.runs.restore(s.runs ?? []);
  }

  private beginChange(): void {
    this.pendingBefore ??= this.snapshot();
  }

  /** `force`: record it even though nothing has moved yet (a car that is about to). */
  private endChange(force = false): void {
    const before = this.pendingBefore;
    this.pendingBefore = null;
    if (before && (force || JSON.stringify(before) !== JSON.stringify(this.snapshot()))) {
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
    if (this.dragging || this.isEmpty) return;
    this.select(null);
    this.beginChange();
    this.events.emit('crash', { position: this.camera.target.clone() });
    this.physics.crash();
    // Loose tiles haven't moved yet, but they are about to.
    this.endChange(true);
  }

  /** Swap in a whole build (stages, free play): no undo across it. */
  private loadBuild(s: BuildSnapshot): void {
    this.select(null);
    this.highlight([]);
    this.toys.clearMarbles();
    this.restore(s);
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
    () => this.dragging || this.adventure.mode === 'home' || this.adventure.mode === 'map',
  );

  /** Shake the table: builds have to ride it out. */
  quake(strength = this.adventure.quakeStrength ?? QUAKE.defaultStrength): void {
    if (this.dragging || this.physics.quaking || this.isEmpty) return;
    this.select(null);
    this.beginChange();
    this.physics.quake(strength, QUAKE.duration);
    this.events.emit('quake', { position: this.camera.target.clone(), strength, duration: QUAKE.duration });
    // The change is recorded once the shaking has stopped.
    window.setTimeout(() => this.endChange(), (QUAKE.duration + QUAKE.calmAfter) * 1000);
  }

  clearAll(): void {
    if (this.dragging || this.isEmpty) return;
    this.select(null);
    this.beginChange();
    for (const t of this.tiles.all()) this.tiles.remove(t);
    this.toys.restore([]);
    this.toys.clearMarbles();
    this.runs.restore([]);
    this.endChange();
  }

  undo(): void {
    if (this.dragging) return;
    const s = this.history.undo(this.snapshot());
    if (!s) return;
    this.select(null);
    this.restore(s);
    this.showBuild();
    this.emitHistory();
  }

  redo(): void {
    if (this.dragging) return;
    const s = this.history.redo(this.snapshot());
    if (!s) return;
    this.select(null);
    this.restore(s);
    this.showBuild();
    this.emitHistory();
  }

  private select(t: Tile | null): void {
    if (this.selected && this.selected !== t) this.selected.setSelected(false);
    if (t && t !== this.selected && !this.adventure.counting) this.speech.sayTile(t.color, t.shape);
    this.selected = t;
    t?.setSelected(true);
    // Stages drive off by themselves once they are finished.
    this.actions.setGo(!!t && this.adventure?.mode === 'free' && this.physics.wheelsOf(t.id).length > 0);
    if (!t) this.actions.hide();
  }

  private onTileAction(a: TileAction): void {
    const t = this.selected;
    if (!t || t.removing) return;
    if (a === 'go') {
      this.go(t);
      return;
    }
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

  /** Drive a build on wheels across the table. */
  private go(t: Tile): void {
    this.beginChange();
    if (this.physics.drive(t.id)) {
      this.audio.play('pop', { position: t.targetPos.clone() });
      this.select(null);
    }
    this.endChange(true);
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

  /** Where things are on the table (tiles, characters, marble runs). */
  private spots(): THREE.Vector3[] {
    return [...this.tiles.all().map((t) => t.targetPos), ...this.toys.figures().map((t) => t.pos), ...this.runs.runs.flatMap((r) => r.parts.map((p) => p.object.position))];
  }

  /** Home looks at the middle of the table, unless everything is somewhere else. */
  private homeSpot(): THREE.Vector3 | undefined {
    const all = this.spots();
    if (!all.length || all.some((p) => Math.hypot(p.x, p.z) < 4)) return undefined;
    const mid = all.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(all.length);
    return mid.setY(this.camera.target.y);
  }

  /** After an undo: if nothing on the table is in view any more, glide to the nearest thing. */
  private showBuild(): void {
    const at = this.camera.target;
    const near = this.spots().sort((a, b) => a.distanceToSquared(at) - b.distanceToSquared(at))[0];
    if (near) this.camera.follow(near, 1);
  }

  /** Bounds of everything that can throw a shadow on the table, padded by a tile. */
  private tileBounds(): THREE.Box3 | null {
    const b = this.focusBox.makeEmpty();
    for (const t of this.tiles.all()) b.expandByPoint(t.object.position);
    for (const t of this.toys.all()) b.expandByPoint(t.mesh.position);
    for (const r of this.runs.runs) for (const p of r.parts) b.expandByPoint(p.object.position);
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
    this.adventure?.refit();
  }

  private frame(dt: number, alpha: number): void {
    this.elapsed += dt;
    this.fps.update(dt);
    // Never lose sight of a car that drives off.
    const driving = this.physics.leader;
    if (driving) this.car = driving;
    if (this.car) {
      this.camera.follow(this.car.targetPos, 0.8);
      // It rolls on for a moment after the push.
      if (!driving && (this.car.removing || this.dragging || this.car.targetPos.distanceTo(this.car.prevPos) < 0.003)) this.car = null;
    }
    // …or of a marble on its way down.
    const m = this.marble;
    if (m) {
      if (!m.rolling || this.toyDrag.dragging || !this.toys.all().includes(m)) this.marble = null;
      else this.camera.follow(m.pos, 1.4);
    }
    this.camera.update(dt);
    // Quake: the camera rides the shaking table a little.
    const qo = this.physics.quakeOffset;
    if (qo.x || qo.y) {
      this.stage.camera.position.x += qo.x * QUAKE.cameraShake;
      this.stage.camera.position.z += qo.y * QUAKE.cameraShake;
    }
    this.drag.update();
    this.tiles.update(dt, alpha);
    this.toys.update(dt, alpha);
    this.runs.update(dt);
    this.cheerMarbles();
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
    if (!t || t.removing || this.dragging) {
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
