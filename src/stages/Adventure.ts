import * as THREE from 'three';
import { QUAKE, STAGE_PLAY, type LightModeId } from '../config';
import type { AudioEngine } from '../audio/AudioEngine';
import type { Haptics } from '../audio/SoundDirector';
import type { Effects } from '../core/effects';
import type { AppEvents, Emitter } from '../core/events';
import { COLOR_BY_ID, PALETTE, type ColorId } from '../tiles/palette';
import type { ShapeId } from '../tiles/shapes';
import type { Tile } from '../tiles/Tile';
import type { BuildSnapshot, TileManager } from '../tiles/TileManager';
import { toast } from '../ui/toast';
import { t, targetName } from '../text';
import { ADVENTURE_ICONS } from '../ui/icons';
import { loadProgress, recordStars, saveProgress, stageUnlocked, starsFor, totalStars, worldUnlocked, type Progress } from './progress';
import { StageRunner } from './StageRunner';
import { cleanBuild } from '../storage/buildData';
import { WORLDS, findStage, nextStage, type StageDef } from './stages';
import { dailyStage, dayKey, isDaily, loadDaily, recordDaily, type DailyResults } from './daily';

/** What Adventure needs from the app. */
export interface AdventureHost {
  ui: HTMLElement;
  scene: THREE.Scene;
  tiles: TileManager;
  events: Emitter<AppEvents>;
  audio: AudioEngine;
  haptics: Haptics;
  effects: Effects;
  isDragging(): boolean;
  /** Shake the table (the Quake button). */
  quake(): void;
  /** Join a tile to whatever lines up with it (silent = no snap sound/sparkle). */
  connect(t: Tile, silent: boolean): number;
  /** Select a tile (shows its action buttons), or none. */
  select(t: Tile | null): void;
  /** Replace the whole build, forget undo history and selection. */
  loadBuild(s: BuildSnapshot): void;
  snapshot(): BuildSnapshot;
  setTray(shapes: ShapeId[] | null, color: ColorId | null): void;
  flashPiece(shape: ShapeId): void;
  setTrayColor(color: ColorId): void;
  look(theta: number, phi: number, radius: number, target: THREE.Vector3): void;
  lightMode(): LightModeId;
  setLightMode(id: LightModeId): void;
  flashTiles(ids: number[]): void;
  /** Hide the play controls while a full screen (home, map) is up. */
  setScreenOpen(open: boolean): void;
}

export type Mode = 'home' | 'map' | 'free' | 'stage';

const FREE_KEY = 'tilly.free';
const EMPTY: BuildSnapshot = { tiles: [], connections: [] };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

function button(cls: string, html: string, label: string, onPress: () => void): HTMLButtonElement {
  const b = el('button', cls, html);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.addEventListener('pointerdown', (e) => e.stopPropagation());
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    onPress();
  });
  return b;
}

const starsHtml = (n: number, max = 3): string =>
  Array.from({ length: max }, (_, i) => `<span class="${i < n ? 'on' : ''}">★</span>`).join('');

/**
 * Adventure mode: the home screen (Adventure / Free play), the stage map, and
 * playing a stage with its goal pill, hints and the stars card. Free play is
 * the untouched old sandbox; its build is kept while you go on adventures.
 */
export class Adventure {
  mode: Mode = 'home';
  private progress: Progress = loadProgress();
  private runner: StageRunner | null = null;
  private freeBuild: BuildSnapshot | null = null;
  /** The free-play build is what's on the table (not a stage). */
  private tableIsFree = true;
  private lightBefore: LightModeId | null = null;
  private evalTimer = 0;
  private sinceProgress = 0;
  private bestProgress = 0;
  private finishing = false;

  private readonly home: HTMLDivElement;
  private readonly map: HTMLDivElement;
  private readonly hud: HTMLDivElement;
  private readonly hudBar: HTMLDivElement;
  private readonly hudLabel: HTMLSpanElement;
  private readonly hudGoal: HTMLSpanElement;
  private readonly hintBtn: HTMLButtonElement;
  private readonly card: HTMLDivElement;
  private finishTimer = 0;
  private daily: DailyResults = loadDaily();
  private readonly quakeBtn: HTMLButtonElement;
  /** Quake stage: the build was ready when the quake began; judged when it calms. */
  private quakeCheck: { joins: number; timer: number } | null = null;

  constructor(private readonly host: AdventureHost) {
    this.freeBuild = loadFree();
    this.home = this.buildHome();
    this.map = el('div', 'screen map-screen');
    this.map.addEventListener('pointerdown', (e) => e.stopPropagation());
    host.ui.appendChild(this.map);

    this.hud = el('div', 'stage-hud');
    this.hud.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.hudGoal = el('span', 'goal-emoji');
    this.hudLabel = el('span', 'goal-label');
    const bar = el('div', 'goal-bar');
    this.hudBar = el('div', 'goal-fill');
    bar.appendChild(this.hudBar);
    this.hintBtn = button('tool-btn small hint-btn', ADVENTURE_ICONS.hint, 'Hint', () => this.hint());
    this.quakeBtn = button('tool-btn small quake-btn', ADVENTURE_ICONS.quake, 'Quake!', () => host.quake());
    this.hud.append(
      button('tool-btn small', ADVENTURE_ICONS.map, 'Stage map', () => this.leaveStageScreen()),
      this.hudGoal,
      bar,
      this.hudLabel,
      button('tool-btn small', ADVENTURE_ICONS.again, 'Start again', () => this.restart()),
      this.quakeBtn,
      this.hintBtn,
    );
    host.ui.appendChild(this.hud);

    this.card = el('div', 'screen finish-screen');
    this.card.addEventListener('pointerdown', (e) => e.stopPropagation());
    host.ui.appendChild(this.card);

    host.events.on('drop', ({ tileId, tapped }) => this.autoFit(tileId, !!tapped));
    host.events.on('quake', () => this.onQuake());
    host.events.on('unsnap', () => {
      if (this.runner) this.runner.unsnapped = true;
    });

    if (this.freeBuild) host.loadBuild(this.freeBuild);
    this.refreshHomeStars();
    this.show('home');
  }

  // ---------- Screens ----------

  private show(mode: Mode): void {
    this.mode = mode;
    this.home.classList.toggle('open', mode === 'home');
    this.map.classList.toggle('open', mode === 'map');
    this.hud.classList.toggle('open', mode === 'stage');
    this.card.classList.remove('open');
    this.host.setScreenOpen(mode === 'home' || mode === 'map');
    this.host.ui.classList.toggle('in-stage', mode === 'stage');
  }

  private buildHome(): HTMLDivElement {
    const s = el('div', 'screen home-screen');
    s.addEventListener('pointerdown', (e) => e.stopPropagation());
    const title = el('h1', 'home-title');
    const letters = 'Tilly Tiles'.split('');
    const colors = PALETTE.filter((c) => c.id !== 'clear');
    let k = 0;
    title.innerHTML = letters
      .map((ch) => (ch === ' ' ? '<span class="sp"> </span>' : `<span style="--c:${colors[k++ % colors.length]?.hex}">${ch}</span>`))
      .join('');
    const choices = el('div', 'home-choices');
    choices.append(
      button('home-card adventure', `<span class="big">🗺️</span><span class="name">${t('home.adventure')}</span><span class="home-stars"></span>`, t('home.adventure'), () =>
        this.openMap(),
      ),
      button('home-card free', `<span class="big">🧱</span><span class="name">${t('home.free')}</span>`, t('home.free'), () => this.openFree()),
    );
    const daily = button('home-daily', '', t('daily.title'), () => this.openDaily());
    s.append(title, choices, daily);
    this.host.ui.appendChild(s);
    return s;
  }

  private refreshHomeStars(): void {
    const t = totalStars(this.progress);
    const h = this.home.querySelector('.home-stars');
    // Stars for the kids; challenges finished for the grown-ups.
    if (h) h.innerHTML = `<span title="Stars">★ ${t.got} / ${t.max}</span><span class="home-done" title="Challenges finished">🏁 ${t.done} / ${t.stages}</span>`;
    this.refreshDaily();
  }

  /** The Daily Puzzle button: today's picture, and a tick once it's done. */
  private refreshDaily(): void {
    const b = this.home.querySelector('.home-daily');
    if (!b) return;
    const now = new Date();
    const today = dailyStage(now);
    const stars = this.daily[dayKey(now)] ?? 0;
    const solved = Object.keys(this.daily).length;
    b.classList.toggle('done', stars > 0);
    b.innerHTML =
      `<span class="daily-emoji">${today.emoji}</span>` +
      `<span class="daily-text"><b>${t('daily.title')}</b><small>${stars ? `${'★'.repeat(stars)} ${t('daily.done')}` : t('daily.new')}</small></span>` +
      (solved ? `<span class="daily-count" title="${t('daily.solved')}">📅 ${solved}</span>` : '');
  }

  openDaily(): void {
    this.startStage(dailyStage(new Date()));
  }

  /** From a stage: back to the map, or home for the Daily Puzzle. */
  private leaveStageScreen(): void {
    if (this.runner && isDaily(this.runner.stage.id)) this.openHome();
    else this.openMap();
  }

  openHome(): void {
    if (this.mode === 'stage') this.leaveStage();
    this.saveFree();
    this.refreshHomeStars();
    this.show('home');
  }

  openFree(): void {
    if (this.mode === 'stage') this.leaveStage();
    if (!this.tableIsFree) {
      this.host.loadBuild(this.freeBuild ?? EMPTY);
      this.tableIsFree = true;
    }
    this.host.setTray(null, null);
    this.show('free');
  }

  openMap(): void {
    if (this.mode === 'stage') this.leaveStage();
    this.saveFree();
    this.renderMap();
    this.show('map');
    // Scroll to the next stage to play.
    const next = this.map.querySelector('.stage-node.next');
    next?.scrollIntoView({ block: 'center' });
  }

  /** Menu button in the toolbar: free play → home, stage → map. */
  back(): void {
    if (this.mode === 'stage') this.leaveStageScreen();
    else this.openHome();
  }

  /** Grown-ups: start the adventure over. */
  resetProgress(): void {
    this.progress = {};
    saveProgress(this.progress);
    this.refreshHomeStars();
    if (this.mode === 'map') this.renderMap();
  }

  private renderMap(): void {
    this.map.innerHTML = '';
    const head = el('div', 'map-head');
    const t = totalStars(this.progress);
    head.append(button('tool-btn', ADVENTURE_ICONS.back, 'Home', () => this.openHome()), el('div', 'map-total', `★ ${t.got} / ${t.max}`));
    const scroll = el('div', 'map-scroll');
    let nextMarked = false;
    WORLDS.forEach((w, wi) => {
      const open = worldUnlocked(this.progress, wi);
      const sec = el('section', `world${open ? '' : ' locked'}`);
      sec.style.setProperty('--w', w.color);
      const got = w.stages.reduce((a, s) => a + (this.progress[s.id] ?? 0), 0);
      sec.appendChild(
        el(
          'div',
          'world-head',
          `<span class="world-emoji">${w.emoji}</span><span class="world-name">${w.name}</span>` +
            (w.soon ? '<span class="world-tag">🔜</span>' : open ? `<span class="world-tag">★ ${got}/${w.stages.length * 3}</span>` : '<span class="world-tag">🔒</span>'),
        ),
      );
      const path = el('div', 'world-path');
      w.stages.forEach((s, si) => {
        const unlocked = stageUnlocked(this.progress, wi, si);
        const stars = this.progress[s.id] ?? 0;
        const isNext = unlocked && stars === 0 && !nextMarked;
        if (isNext) nextMarked = true;
        const node = button(
          `stage-node${unlocked ? '' : ' locked'}${stars ? ' done' : ''}${isNext ? ' next' : ''}`,
          `<span class="node-face">${unlocked ? s.emoji : '🔒'}</span><span class="node-num">${si + 1}</span><span class="node-stars">${unlocked ? starsHtml(stars) : ''}</span>`,
          s.title,
          () => {
            if (unlocked) this.startStage(s);
            else this.host.audio.play('bloop');
          },
        );
        // A winding path.
        node.style.setProperty('--x', `${Math.round(Math.sin(si * 1.15) * 34)}%`);
        path.appendChild(node);
      });
      sec.appendChild(path);
      scroll.appendChild(sec);
    });
    this.map.append(head, scroll);
  }

  // ---------- Playing a stage ----------

  startStage(stage: StageDef): void {
    this.saveFree();
    if (this.runner) this.leaveStage();
    this.tableIsFree = false;
    this.finishing = false;
    this.quakeCheck = null;
    window.clearTimeout(this.finishTimer);
    this.quakeBtn.hidden = stage.goal.kind !== 'quake';
    this.quakeBtn.classList.remove('ready');
    const r = new StageRunner(this.host.scene, stage, this.host.tiles);
    this.runner = r;
    this.host.loadBuild(EMPTY);
    for (const s of r.startTiles()) {
      const t = this.host.tiles.add(s.slot.shape, s.slot.color, s.pos, s.quat);
      if (t) {
        this.host.tiles.settle(t);
        t.place(t.targetPos, t.targetQuat);
      }
    }
    for (const t of this.host.tiles.all()) this.host.connect(t, true);
    const f = r.framing();
    this.host.look(f.theta ?? 0, f.phi, f.radius, f.target);
    this.host.setTray(stage.shapes ?? null, r.firstColor);
    const want = stage.light ?? null;
    if (want && this.host.lightMode() !== want) {
      this.lightBefore = this.host.lightMode();
      this.host.setLightMode(want);
    }
    this.hudGoal.textContent = stage.emoji;
    this.hudLabel.textContent = '';
    this.hudBar.style.width = '0%';
    this.hintBtn.classList.remove('nudge');
    this.sinceProgress = 0;
    this.bestProgress = 0;
    this.evalTimer = 0;
    this.show('stage');
    toast(this.host.ui, `${stage.emoji} ${goalText(stage)}`, 3200);
  }

  restart(): void {
    if (this.runner) this.startStage(this.runner.stage);
  }

  private leaveStage(): void {
    window.clearTimeout(this.finishTimer);
    this.runner?.dispose();
    this.runner = null;
    if (this.lightBefore) {
      this.host.setLightMode(this.lightBefore);
      this.lightBefore = null;
    }
    this.host.loadBuild(EMPTY);
    this.host.setTray(null, null);
  }

  private hint(): void {
    const r = this.runner;
    if (!r || this.finishing) return;
    r.hintUsed = true;
    this.hintBtn.classList.remove('nudge');
    const g = r.stage.goal;
    if (g.kind === 'pattern') {
      const next = r.nextEmptySlot();
      if (!next) return;
      r.flashSlot(next.index);
      this.host.setTrayColor(next.slot.color);
      this.host.flashPiece(next.slot.shape);
      toast(this.host.ui, `👉 <span style="color:${COLOR_BY_ID[next.slot.color].hex}">●</span>`);
    } else if (g.kind === 'fold') {
      this.host.flashTiles(r.openTiles());
      toast(this.host.ui, t('hint.fold'));
    } else if (g.kind === 'shape') {
      r.showNet();
      toast(this.host.ui, t('hint.shape'), 3200);
    } else if (g.kind === 'model') {
      const next = r.nextEmptyPiece();
      if (!next) return;
      r.flashPiece(next.index);
      this.host.setTrayColor(next.piece.color);
      this.host.flashPiece(next.piece.shape);
      toast(this.host.ui, t('hint.model'), 3000);
    } else if (g.kind === 'quake') {
      if (g.net) r.showNet();
      else this.host.flashPiece('square');
      toast(this.host.ui, t(g.net ? 'hint.quakeShape' : 'hint.quakeTower'), 3400);
    } else {
      this.host.flashPiece('square');
      toast(this.host.ui, t('hint.tower'), 3200);
    }
  }

  /** In picture stages a tile dropped near an empty outline of its shape clicks into it. */
  private autoFit(tileId: number, tapped: boolean): void {
    const r = this.runner;
    if (!r || this.mode !== 'stage') return;
    const t = this.host.tiles.get(tileId);
    if (!t) return;
    const fit = r.fitTarget(t, tapped);
    if (!fit) return;
    this.host.tiles.graph.disconnectTile(t.id);
    if (fit.exact) {
      // A wall or roof of a model: straight to its place, then joined to its neighbours.
      this.host.tiles.teleport(t, fit.pos, fit.quat);
    } else {
      t.targetPos.set(fit.pos.x, t.targetPos.y, fit.pos.z);
      t.targetQuat.copy(fit.quat);
      this.host.tiles.settle(t);
    }
    if (this.host.connect(t, false) === 0) {
      this.host.events.emit('snap', { tileId: t.id, joints: 1, strength: 0.6, position: t.targetPos.clone() });
    }
    // It found its place: no action buttons popping up over the build.
    this.host.select(null);
  }

  private finish(bonus: boolean): void {
    const r = this.runner;
    if (!r) return;
    this.finishing = true;
    const stars = starsFor(r.hintUsed, bonus);
    if (isDaily(r.stage.id)) {
      this.daily = recordDaily(this.daily, r.stage.id.slice('daily-'.length), stars);
    } else {
      recordStars(this.progress, r.stage.id, stars);
      saveProgress(this.progress);
    }
    const kind = r.stage.goal.kind;
    // 3D shapes already got their cheer when they closed.
    if (kind === 'pattern' || kind === 'tower' || kind === 'quake' || kind === 'model') {
      const center = new THREE.Vector3(0, kind === 'pattern' ? 0.5 : kind === 'model' ? 1 : 1.5, 0);
      this.host.effects.confetti(center, PALETTE.filter((c) => c.id !== 'clear').map((c) => new THREE.Color(c.hex)));
      this.host.events.emit('celebrate', { name: r.stage.title, tileIds: [], position: center });
    }
    const hintUsed = r.hintUsed;
    this.finishTimer = window.setTimeout(() => this.showCard(r.stage, stars, hintUsed, bonus), STAGE_PLAY.finishDelay * 1000);
  }

  private showCard(stage: StageDef, stars: number, hintUsed: boolean, bonus: boolean): void {
    if (!this.runner || this.runner.stage !== stage) return;
    const next = nextStage(stage.id);
    const nextOpen = (() => {
      if (!next) return false;
      const f = findStage(next.id);
      if (!f) return false;
      return stageUnlocked(this.progress, WORLDS.indexOf(f.world), f.index);
    })();
    const words = ['', t('finish.1'), t('finish.2'), t('finish.3')];
    this.card.innerHTML = '';
    const box = el('div', 'finish-card');
    const starRow = el('div', 'finish-stars');
    for (let i = 0; i < 3; i++) {
      const s = el('span', `big-star${i < stars ? ' on' : ''}`, '★');
      s.style.animationDelay = `${0.25 + i * 0.35}s`;
      starRow.appendChild(s);
    }
    const why = el(
      'div',
      'finish-why',
      `<span class="on" title="Finished">✅</span><span class="${hintUsed ? '' : 'on'}" title="No hint">🧠</span><span class="${bonus ? 'on' : ''}" title="Bonus">${bonusEmoji(stage)}</span>`,
    );
    const buttons = el('div', 'finish-buttons');
    buttons.append(
      isDaily(stage.id)
        ? button('tool-btn', ADVENTURE_ICONS.menu, 'Home', () => this.openHome())
        : button('tool-btn', ADVENTURE_ICONS.map, 'Stage map', () => this.openMap()),
      button('tool-btn', ADVENTURE_ICONS.again, 'Play again', () => this.restart()),
    );
    if (next && nextOpen) buttons.appendChild(button('tool-btn primary', ADVENTURE_ICONS.next, 'Next stage', () => this.startStage(next)));
    box.append(el('div', 'finish-emoji', stage.emoji), el('div', 'finish-title', words[stars] ?? ''), starRow, why, buttons);
    if (!bonus) box.appendChild(el('div', 'finish-tip', bonusTip(stage)));
    else if (hintUsed) box.appendChild(el('div', 'finish-tip', t('tip.hint')));
    this.card.appendChild(box);
    this.card.classList.add('open');
    for (let i = 0; i < stars; i++) {
      window.setTimeout(() => {
        this.host.audio.play('chime', { freq: [523.25, 659.25, 783.99][i] ?? 523.25, strength: 0.8 });
        this.host.haptics.buzz(12, 0);
      }, 250 + i * 350);
    }
  }

  // ---------- Free play ----------

  private saveFree(): void {
    if (!this.tableIsFree) return;
    this.freeBuild = this.host.snapshot();
    try {
      localStorage.setItem(FREE_KEY, JSON.stringify(this.freeBuild));
    } catch {
      /* storage unavailable */
    }
  }

  /** Called when the page is hidden, so a free-play build survives closing the app. */
  persist(): void {
    this.saveFree();
  }

  // ---------- Frame ----------

  update(dt: number): void {
    const r = this.runner;
    if (!r || this.mode !== 'stage') return;
    r.update(dt);
    if (this.finishing) return;
    this.sinceProgress += dt;
    if (this.sinceProgress > STAGE_PLAY.hintNudgeSec) this.hintBtn.classList.add('nudge');
    this.evalTimer += dt;
    if (this.evalTimer < STAGE_PLAY.evalInterval) return;
    const step = this.evalTimer;
    this.evalTimer = 0;
    if (this.quakeCheck) {
      // Wait for the shaking to calm, then see what is still standing.
      this.quakeCheck.timer -= step;
      if (this.quakeCheck.timer > 0) return;
      const s = r.evaluate(1, false);
      const joins = this.quakeCheck.joins;
      this.quakeCheck = null;
      if (s.ready) this.finish(this.host.tiles.graph.size >= joins);
      else toast(this.host.ui, t('quake.fell'), 3400);
      return;
    }
    const s = r.evaluate(step, this.host.isDragging());
    if (r.stage.goal.kind === 'quake') {
      const was = this.quakeBtn.classList.contains('ready');
      this.quakeBtn.classList.toggle('ready', s.ready);
      if (s.ready && !was) {
        toast(this.host.ui, t('quake.ready'), 2600);
        this.sinceProgress = 0;
      }
    }
    this.hudBar.style.width = `${Math.round(s.progress * 100)}%`;
    this.hudLabel.textContent = s.label;
    if (s.progress > this.bestProgress + 1e-3) {
      this.bestProgress = s.progress;
      this.sinceProgress = 0;
      this.hintBtn.classList.remove('nudge');
    }
    if (s.complete) this.finish(s.bonus);
  }

  /** How hard the Quake button shakes: the stage's strength, or free-play default. */
  get quakeStrength(): number | undefined {
    const g = this.mode === 'stage' ? this.runner?.stage.goal : undefined;
    return g?.kind === 'quake' ? g.strength : undefined;
  }

  private onQuake(): void {
    const r = this.runner;
    if (!r || this.mode !== 'stage' || this.finishing || r.stage.goal.kind !== 'quake') return;
    this.quakeBtn.classList.remove('ready');
    // Only a build that was ready gets judged; shaking early is just for fun.
    if (r.evaluate(1, false).ready) this.quakeCheck = { joins: this.host.tiles.graph.size, timer: QUAKE.duration + QUAKE.calmAfter };
  }

  get stageRunner(): StageRunner | null {
    return this.runner;
  }
}

function goalText(stage: StageDef): string {
  const g = stage.goal;
  switch (g.kind) {
    case 'pattern':
      return t('goal.pattern');
    case 'fold':
      return t('goal.fold', { x: targetName(g.target) });
    case 'shape':
      return t('goal.shape', { x: targetName(g.target) });
    case 'tower':
      return t('goal.tower');
    case 'quake':
      return g.shape ? t('goal.quakeShape', { x: targetName(g.shape) }) : t('goal.quakeTower');
    case 'model':
      return t('goal.model', { x: stage.title.toLowerCase() });
  }
}

function bonusEmoji(stage: StageDef): string {
  switch (stage.goal.kind) {
    case 'pattern':
      return '🎨';
    case 'fold':
      return '🤲';
    case 'shape':
      return '🌈';
    case 'tower':
      return '🌟';
    case 'quake':
      return '🧲';
    case 'model':
      return '🎨';
  }
}

/** One short line on how to get the last star (read aloud by a grown-up). */
function bonusTip(stage: StageDef): string {
  return t(`tip.${stage.goal.kind}`);
}

function loadFree(): BuildSnapshot | null {
  try {
    const raw = localStorage.getItem(FREE_KEY);
    if (!raw) return null;
    return cleanBuild(JSON.parse(raw));
  } catch {
    return null;
  }
}
