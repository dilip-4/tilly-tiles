import { ACTION_ICONS } from './icons';

/** Trash bin: drop a tile here to delete it. */
export class Bin {
  readonly el: HTMLDivElement;
  constructor(parent: HTMLElement) {
    this.el = document.createElement('div');
    this.el.className = 'bin';
    this.el.innerHTML = ACTION_ICONS.trash;
    this.el.setAttribute('aria-label', 'Bin');
    parent.appendChild(this.el);
  }
  setState(dragging: boolean, hot: boolean): void {
    this.el.classList.toggle('dragging', dragging);
    this.el.classList.toggle('hot', hot);
  }
  rect(): DOMRect {
    // Generous hit area for small fingers.
    const r = this.el.getBoundingClientRect();
    return new DOMRect(r.left - 16, r.top - 16, r.width + 32, r.height + 32);
  }
}
