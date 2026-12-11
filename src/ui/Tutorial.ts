import type { AppEvents, Emitter } from '../core/events';
import { t, type Key } from '../text';

const KEY = 'tilly.tutorial';

type StepId = 'drag' | 'snap' | 'orbit' | 'turn';

interface Step {
  id: StepId;
  text: Key;
  /** Where the hand moves: from, to (page pixels), and whether it presses. */
  path: () => { from: [number, number]; to: [number, number]; tap?: boolean };
  /** The hand to show (default one finger). */
  hand?: string;
}

export interface TutorialHost {
  ui: HTMLElement;
  events: Emitter<AppEvents>;
  /** Centre of a tray piece button (page px). */
  trayPoint(): [number, number];
  /** Where the table is on screen (page px). */
  tablePoint(): [number, number];
  /** How far the camera has turned since `mark()`, in radians. */
  cameraTurned(): number;
  markCamera(): void;
}

export function tutorialSeen(): boolean {
  try {
    return localStorage.getItem(KEY) === 'done';
  } catch {
    return true;
  }
}

/**
 * First-time how-to: a cartoon hand shows each move, and the step ends when
 * the child actually does it (or taps Skip). Replayable from settings.
 */
export class Tutorial {
  private readonly el: HTMLDivElement;
  private readonly hand: HTMLDivElement;
  private readonly text: HTMLDivElement;
  private steps: Step[] = [];
  private index = -1;
  private anim: Animation | null = null;
  private readonly offs: (() => void)[] = [];
  private doneTimer = 0;

  constructor(private readonly host: TutorialHost) {
    const el = document.createElement('div');
    el.className = 'tutorial';
    el.innerHTML = `<div class="tut-hand" aria-hidden="true">👆</div><div class="tut-bubble"><div class="tut-text"></div><button type="button" class="tut-skip"></button></div>`;
    this.hand = el.querySelector('.tut-hand') as HTMLDivElement;
    this.text = el.querySelector('.tut-text') as HTMLDivElement;
    const skip = el.querySelector('.tut-skip') as HTMLButtonElement;
    skip.textContent = t('tut.skip');
    skip.addEventListener('pointerdown', (e) => e.stopPropagation());
    skip.addEventListener('click', () => this.finish());
    host.ui.appendChild(el);
    this.el = el;

    const on = <K extends keyof AppEvents>(k: K, step: StepId): void => {
      this.offs.push(host.events.on(k, () => this.done(step)));
    };
    on('spawn', 'drag');
    on('drop', 'drag');
    on('snap', 'snap');
    on('turn', 'turn');
  }

  get active(): boolean {
    return this.index >= 0;
  }

  start(): void {
    window.clearTimeout(this.doneTimer);
    const h = this.host;
    this.steps = [
      { id: 'drag', text: 'tut.drag', path: () => ({ from: h.trayPoint(), to: h.tablePoint() }) },
      { id: 'snap', text: 'tut.snap', path: () => ({ from: h.trayPoint(), to: offset(h.tablePoint(), 50, 0) }) },
      { id: 'orbit', text: 'tut.orbit', hand: '✌️', path: () => ({ from: offset(h.tablePoint(), -110, 70), to: offset(h.tablePoint(), 110, 70) }) },
      { id: 'turn', text: 'tut.turn', path: () => ({ from: h.tablePoint(), to: h.tablePoint(), tap: true }) },
    ];
    this.el.classList.add('open');
    this.show(0);
  }

  /** Call every frame: watches for the look-around step. */
  update(): void {
    const s = this.steps[this.index];
    if (s?.id === 'orbit' && this.host.cameraTurned() > 0.5) this.done('orbit');
  }

  private show(i: number): void {
    this.index = i;
    const s = this.steps[i];
    if (!s) return this.finish();
    if (s.id === 'orbit') this.host.markCamera();
    this.text.textContent = t(s.text);
    this.el.classList.remove('pop');
    void this.el.offsetWidth;
    this.el.classList.add('pop');
    this.animate(s);
  }

  private animate(s: Step): void {
    this.anim?.cancel();
    const p = s.path();
    this.hand.textContent = s.hand ?? '👆';
    const at = (xy: [number, number], scale = 1): string => `translate(${xy[0]}px, ${xy[1]}px) scale(${scale})`;
    const frames: Keyframe[] = p.tap
      ? [
          { transform: at(p.from), offset: 0 },
          { transform: at(p.from, 0.8), offset: 0.3 },
          { transform: at(p.from), offset: 0.45 },
          { transform: at(p.from, 0.8), offset: 0.6 },
          { transform: at(p.from), offset: 1 },
        ]
      : [
          { transform: at(p.from), opacity: 0, offset: 0 },
          { transform: at(p.from, 0.85), opacity: 1, offset: 0.15 },
          { transform: at(p.to, 0.85), opacity: 1, offset: 0.75 },
          { transform: at(p.to), opacity: 0, offset: 1 },
        ];
    this.anim = this.hand.animate(frames, { duration: 1900, iterations: Infinity, easing: 'ease-in-out' });
  }

  private done(id: StepId): void {
    const s = this.steps[this.index];
    if (!s || s.id !== id) return;
    this.show(this.index + 1);
  }

  private finish(): void {
    this.anim?.cancel();
    this.anim = null;
    this.index = -1;
    try {
      localStorage.setItem(KEY, 'done');
    } catch {
      /* storage unavailable */
    }
    this.text.textContent = t('tut.done');
    this.el.classList.add('finished');
    this.doneTimer = window.setTimeout(() => this.el.classList.remove('open', 'finished'), 1600);
  }
}

const offset = (p: [number, number], dx: number, dy: number): [number, number] => [p[0] + dx, p[1] + dy];
