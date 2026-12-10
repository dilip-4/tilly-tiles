import { ICONS } from './icons';

export interface ToolButton {
  id: string;
  icon: string;
  label: string; // used for aria-label/tooltip only; kids don't need to read it
  onPress: () => void;
  toggle?: boolean;
}

/** A column of large round icon buttons. */
export class Toolbar {
  readonly el: HTMLDivElement;
  private buttons = new Map<string, HTMLButtonElement>();

  constructor(parent: HTMLElement, className: string, defs: ToolButton[]) {
    this.el = document.createElement('div');
    this.el.className = `toolbar ${className}`;
    for (const d of defs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tool-btn';
      b.dataset.id = d.id;
      b.innerHTML = d.icon;
      b.setAttribute('aria-label', d.label);
      b.title = d.label;
      if (d.toggle) b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        d.onPress();
      });
      // Keep UI taps from reaching the 3D canvas.
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.el.appendChild(b);
      this.buttons.set(d.id, b);
    }
    parent.appendChild(this.el);
  }

  setPressed(id: string, pressed: boolean): void {
    this.buttons.get(id)?.setAttribute('aria-pressed', String(pressed));
  }

  setDisabled(id: string, disabled: boolean): void {
    const b = this.buttons.get(id);
    if (b) b.disabled = disabled;
  }

  /** Swap a button's icon, keeping its badge. */
  setIcon(id: string, icon: string): void {
    const b = this.buttons.get(id);
    if (!b) return;
    const badge = b.querySelector('.badge');
    b.innerHTML = icon;
    if (badge) b.appendChild(badge);
  }

  setBadge(id: string, text: string): void {
    const b = this.buttons.get(id);
    if (!b) return;
    let badge = b.querySelector<HTMLSpanElement>('.badge');
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'badge';
      b.appendChild(badge);
    }
    badge.textContent = text;
  }
}

export { ICONS };
