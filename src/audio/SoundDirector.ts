import type * as THREE from 'three';
import { AUDIO, HAPTICS } from '../config';
import type { AppEvents, Emitter } from '../core/events';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { TileManager } from '../tiles/TileManager';
import type { AudioEngine } from './AudioEngine';

/** navigator.vibrate wrapper with an on/off switch and a little throttling. */
export class Haptics {
  enabled = true;
  private last = 0;

  buzz(pattern: number | number[], minGapMs = 60): void {
    if (!this.enabled || typeof navigator.vibrate !== 'function') return;
    // Browsers refuse (and complain) until the child has touched the screen.
    if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    const now = performance.now();
    if (now - this.last < minGapMs) return;
    this.last = now;
    try {
      navigator.vibrate(pattern);
    } catch {
      /* not allowed (e.g. no user gesture yet) */
    }
  }
}

/**
 * Turns what happens in the world into sound and vibration: snaps, pulls,
 * knocks, slides, creaks, crashes and celebrations.
 */
export class SoundDirector {
  private lastWhoosh = 0;
  private lastPop = 0;
  private creakAcc = 0;

  constructor(
    private readonly audio: AudioEngine,
    private readonly haptics: Haptics,
    events: Emitter<AppEvents>,
    private readonly tiles: TileManager,
    private readonly physics: PhysicsWorld,
    uiRoot: HTMLElement,
  ) {
    events.on('snap', ({ tileId, joints, strength, position }) => {
      // Several edges joining at once: quick layered click-click.
      const n = Math.min(joints, 4);
      for (let i = 0; i < n; i++) {
        this.audio.play('snap', { position, strength: strength * (i === 0 ? 1 : 0.75), delay: i * (0.035 + Math.random() * 0.015) });
      }
      const color = this.tiles.get(tileId)?.color;
      const note = color ? AUDIO.colorNotes[color] : undefined;
      if (note) this.audio.play('chime', { position, freq: note, strength: 0.6 + 0.4 * strength, delay: 0.02 });
      this.haptics.buzz(HAPTICS.snap);
    });
    events.on('attract', ({ active, position }) => {
      const now = performance.now();
      if (!active || now - this.lastWhoosh < 250) return;
      this.lastWhoosh = now;
      this.audio.play('whoosh', { position });
    });
    events.on('unsnap', ({ position }) => {
      const now = performance.now();
      if (now - this.lastPop < 70) return;
      this.lastPop = now;
      this.audio.play('pop', { position });
      this.haptics.buzz(HAPTICS.unsnap, 150);
    });
    events.on('impact', ({ strength, position }) => {
      this.audio.play('knock', { position, strength });
    });
    events.on('pickup', ({ group, position }) => {
      this.audio.play('pickup', { position });
      this.haptics.buzz(group ? HAPTICS.pickup * 2 : HAPTICS.pickup);
    });
    events.on('drop', ({ position }) => this.audio.play('drop', { position }));
    events.on('spawn', ({ tileId, position }) => {
      this.audio.play('bloop', { position });
      const color = this.tiles.get(tileId)?.color;
      const note = color ? AUDIO.colorNotes[color] : undefined;
      if (note) this.audio.play('chime', { position, freq: note, strength: 0.35, delay: 0.05 });
    });
    events.on('trash', ({ position }) => this.audio.play('trash', { position }));
    events.on('turn', ({ position }) => this.audio.play('turn', { position }));
    events.on('crash', ({ position }) => {
      this.audio.play('crash', { position });
      this.haptics.buzz(HAPTICS.crash, 0);
    });
    events.on('quake', ({ strength, duration }) => {
      this.audio.play('rumble', { strength, duration });
      this.haptics.buzz(HAPTICS.quake, 0);
    });
    events.on('celebrate', ({ position }) => {
      this.audio.play('fanfare', { position, delay: 0.15 });
      this.haptics.buzz(HAPTICS.celebrate, 0);
    });

    // A soft tick for every on-screen button.
    uiRoot.addEventListener('pointerdown', (e) => {
      const el = e.target instanceof Element ? e.target.closest('button') : null;
      if (el && !el.classList.contains('piece')) this.audio.play('ui');
    }, true);
  }

  /** Per frame: follow the camera, and drive the continuous scrape and hinge creaks. */
  update(dt: number, camera: THREE.Camera): void {
    this.audio.updateListener(camera);
    const c = this.physics.cues;
    const slide = c.slide > AUDIO.scrapeMin ? (c.slide - AUDIO.scrapeMin) / (AUDIO.scrapeFull - AUDIO.scrapeMin) : 0;
    this.audio.setScrape(slide, slide > 0 ? c.slidePos : null);

    if (c.fold > AUDIO.creakMinSpeed) {
      this.creakAcc += c.fold * dt * AUDIO.creakTicksPerRad;
      while (this.creakAcc >= 1) {
        this.creakAcc -= 1;
        this.audio.play('creak', { position: c.foldPos, delay: Math.random() * 0.02 });
      }
    } else this.creakAcc = 0;
  }
}
