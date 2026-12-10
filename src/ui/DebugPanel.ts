import { PHYSICS, QUAKE, SNAP } from '../config';

/** A tuning value the panel can change while playing. */
interface Knob {
  label: string;
  obj: Record<string, number>;
  key: string;
  min: number;
  max: number;
  step: number;
}

// The config objects are read-only for the app; only this panel bends them.
const live = (o: object): Record<string, number> => o as Record<string, number>;

/** Values the app reads each time it uses them, so changes apply at once. */
export const KNOBS: Knob[] = [
  { label: 'Magnet reach', obj: live(SNAP), key: 'ghostRadius', min: 0.2, max: 1.2, step: 0.02 },
  { label: 'Pull distance', obj: live(PHYSICS), key: 'attractFarEps', min: 0.05, max: 0.8, step: 0.01 },
  { label: 'Pull max speed', obj: live(PHYSICS), key: 'attractMaxSpeed', min: 0.5, max: 8, step: 0.1 },
  { label: 'Joint break gap', obj: live(PHYSICS), key: 'breakSeparation', min: 0.03, max: 0.3, step: 0.005 },
  { label: 'Fold stiffness (new joins)', obj: live(PHYSICS), key: 'hingeHold', min: 0.2, max: 3, step: 0.05 },
  { label: 'Quake strength (max)', obj: live(QUAKE), key: 'maxAccel', min: 20, max: 200, step: 1 },
];

const HOLD_MS = 3000;

/**
 * Hidden panel for grown-ups and developers: frame rate, counts, and live
 * sliders for magnet and physics tuning. Opens with the ` key, or by holding
 * the tile counter for three seconds. Nothing here is saved.
 */
export class DebugPanel {
  private readonly el: HTMLDivElement;
  private readonly stats: HTMLPreElement;
  private readonly defaults = KNOBS.map((k) => k.obj[k.key] ?? 0);

  constructor(
    parent: HTMLElement,
    holdTarget: HTMLElement,
    private readonly readStats: () => string,
  ) {
    const el = document.createElement('div');
    el.className = 'debug-panel';
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.stats = document.createElement('pre');
    el.appendChild(this.stats);
    const inputs: HTMLInputElement[] = [];
    KNOBS.forEach((k) => {
      const row = document.createElement('label');
      const name = document.createElement('span');
      const value = document.createElement('b');
      const input = document.createElement('input');
      input.type = 'range';
      input.min = String(k.min);
      input.max = String(k.max);
      input.step = String(k.step);
      input.value = String(k.obj[k.key]);
      value.textContent = String(k.obj[k.key]);
      name.textContent = k.label;
      input.addEventListener('input', () => {
        k.obj[k.key] = Number(input.value);
        value.textContent = input.value;
      });
      inputs.push(input);
      row.append(name, input, value);
      el.appendChild(row);
    });
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.textContent = 'Reset values';
    reset.addEventListener('click', () => {
      KNOBS.forEach((k, i) => {
        const v = this.defaults[i] ?? 0;
        k.obj[k.key] = v;
        const input = inputs[i];
        if (input) {
          input.value = String(v);
          input.dispatchEvent(new Event('input'));
        }
      });
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'Close';
    close.addEventListener('click', () => this.toggle(false));
    const buttons = document.createElement('div');
    buttons.append(reset, close);
    el.appendChild(buttons);
    parent.appendChild(el);
    this.el = el;

    window.addEventListener('keydown', (e) => {
      if (e.key === '`') this.toggle();
    });
    let timer = 0;
    holdTarget.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      timer = window.setTimeout(() => this.toggle(true), HOLD_MS);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) holdTarget.addEventListener(ev, () => window.clearTimeout(timer));
  }

  get isOpen(): boolean {
    return this.el.classList.contains('open');
  }

  toggle(on = !this.isOpen): void {
    this.el.classList.toggle('open', on);
  }

  /** Call every frame; cheap when closed. */
  update(): void {
    if (this.isOpen) this.stats.textContent = this.readStats();
  }
}
