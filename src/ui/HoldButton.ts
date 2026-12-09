/**
 * Child-lock button: the action fires only after holding for `ms`
 * (a ring fills up). A quick tap shows a hint instead.
 */
export class HoldButton {
  readonly el: HTMLButtonElement;
  private timer = 0;
  private start = 0;

  constructor(parent: HTMLElement, icon: string, label: string, ms: number, onDone: () => void, onTap: () => void) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tool-btn hold-btn';
    b.innerHTML = `${icon}<svg class="ring" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="25"/></svg>`;
    b.setAttribute('aria-label', label);
    b.title = label;
    b.style.setProperty('--hold-ms', `${ms}ms`);
    const cancel = (): void => {
      window.clearTimeout(this.timer);
      b.classList.remove('holding');
    };
    b.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.start = performance.now();
      b.classList.add('holding');
      this.timer = window.setTimeout(() => {
        b.classList.remove('holding');
        navigator.vibrate?.(30);
        onDone();
      }, ms);
    });
    b.addEventListener('pointerup', () => {
      if (performance.now() - this.start < ms * 0.6) onTap();
      cancel();
    });
    b.addEventListener('pointerleave', cancel);
    b.addEventListener('pointercancel', cancel);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    parent.appendChild(b);
    this.el = b;
  }
}
