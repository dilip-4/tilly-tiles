import { ACTION_ICONS } from './icons';

export type TileAction = 'go' | 'rotate' | 'flip' | 'stand' | 'copy' | 'trash';

/** Small floating row of buttons above the selected tile. */
export class TileActions {
  readonly el: HTMLDivElement;
  private go: HTMLButtonElement | null = null;

  constructor(parent: HTMLElement, onAction: (a: TileAction) => void) {
    this.el = document.createElement('div');
    this.el.className = 'tile-actions';
    const defs: [TileAction, string][] = [
      // Only for builds on wheels.
      ['go', 'Go!'],
      // Standing a tile up like a wall is the move kids look for most: first and coloured.
      ['stand', 'Stand up / lay down'],
      ['rotate', 'Rotate'],
      ['flip', 'Flip'],
      ['copy', 'Duplicate'],
      ['trash', 'Delete'],
    ];
    for (const [id, label] of defs) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `tool-btn small${id === 'trash' ? ' danger' : ''}${id === 'stand' ? ' stand' : ''}${id === 'go' ? ' go' : ''}`;
      b.innerHTML = ACTION_ICONS[id];
      b.setAttribute('aria-label', label);
      b.title = label;
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        onAction(id);
      });
      if (id === 'go') {
        b.hidden = true;
        this.go = b;
      }
      this.el.appendChild(b);
    }
    parent.appendChild(this.el);
  }

  /** Offer the Go button (the build has wheels). */
  setGo(on: boolean): void {
    if (this.go) this.go.hidden = !on;
  }

  show(x: number, y: number): void {
    const w = this.el.offsetWidth || 260;
    const h = this.el.offsetHeight || 52;
    const vw = window.innerWidth;
    const left = Math.min(Math.max(8, x - w / 2), vw - w - 8);
    const top = Math.max(8, y - h - 12);
    this.el.style.transform = `translate(${left.toFixed(0)}px, ${top.toFixed(0)}px)`;
    this.el.classList.add('visible');
  }

  hide(): void {
    this.el.classList.remove('visible');
  }
}
