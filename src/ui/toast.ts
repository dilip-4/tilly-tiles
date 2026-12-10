let el: HTMLDivElement | null = null;
let timer = 0;

/** Friendly, mostly-pictorial message that fades out. */
export function toast(parent: HTMLElement, html: string, ms = 2200): void {
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    parent.appendChild(el);
  }
  el.innerHTML = html;
  el.classList.add('visible');
  window.clearTimeout(timer);
  timer = window.setTimeout(() => el?.classList.remove('visible'), ms);
}

/** Take the message away now. */
export function hideToast(): void {
  window.clearTimeout(timer);
  el?.classList.remove('visible');
}
