/** Screens small enough that the buttons get in the way of building. */
export const COMPACT_QUERY = '(max-width: 760px), (max-height: 480px)';

export interface MoreItem {
  el: HTMLElement | null;
  /** Short word under the icon. */
  label: string;
  /** Stay open after a tap (for buttons you may press a few times). */
  keepOpen?: boolean;
}

/**
 * Small screens: the buttons a child rarely needs move into one panel behind
 * the "more" button, so the table stays clear. On big screens they go back to
 * their usual places. The buttons themselves never change, only where they sit.
 */
export class MorePanel {
  private readonly shade: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly homes: { item: MoreItem; el: HTMLElement; mark: Comment }[] = [];
  private compact = false;
  isOpen = false;

  constructor(
    parent: HTMLElement,
    items: MoreItem[],
    private readonly onState: (open: boolean) => void,
  ) {
    this.shade = document.createElement('div');
    this.shade.className = 'more-shade';
    this.shade.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (e.target === this.shade) this.close();
    });
    this.panel = document.createElement('div');
    this.panel.className = 'more-panel';
    this.shade.appendChild(this.panel);
    parent.appendChild(this.shade);

    for (const item of items) {
      const el = item.el;
      if (!el?.parentNode) continue;
      const mark = document.createComment(item.label);
      el.parentNode.insertBefore(mark, el);
      el.dataset.label = item.label;
      el.addEventListener('click', () => {
        // Press-and-hold buttons close the panel themselves once they have worked.
        if (this.isOpen && !item.keepOpen && !el.classList.contains('hold-btn')) this.close();
      });
      this.homes.push({ item, el, mark });
    }

    const mq = window.matchMedia(COMPACT_QUERY);
    const apply = (): void => {
      this.compact = mq.matches;
      parent.classList.toggle('compact', this.compact);
      this.close();
      for (const h of this.homes) {
        if (this.compact) this.panel.appendChild(h.el);
        else h.mark.after(h.el);
      }
    };
    mq.addEventListener('change', apply);
    apply();
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else if (this.compact) this.set(true);
  }

  close(): void {
    if (this.isOpen) this.set(false);
  }

  private set(open: boolean): void {
    this.isOpen = open;
    this.shade.classList.toggle('open', open);
    this.onState(open);
  }
}
