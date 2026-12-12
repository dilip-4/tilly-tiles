import { isEmptyBuild } from '../storage/buildData';
import { t } from '../text';
import { addBuild, loadBuilds, MAX_BUILDS, removeBuild, type SavedBuild } from '../storage/builds';
import type { BuildSnapshot } from '../tiles/TileManager';
import { ACTION_ICONS } from './icons';
import { toast } from './toast';

export interface GalleryHost {
  ui: HTMLElement;
  snapshot(): BuildSnapshot;
  /** A small JPEG of the table right now. */
  thumbnail(): string;
  load(b: BuildSnapshot): void;
  /** Save a picture of the table (share sheet or download). */
  photo(): Promise<void>;
  /** Saving a build sounds/looks like this. */
  onSaved(): void;
}

/**
 * "My builds": save what's on the table with a picture, and bring it back
 * later. Everything stays on this device.
 */
export class Gallery {
  private readonly el: HTMLDivElement;
  private list: SavedBuild[] = loadBuilds();

  constructor(private readonly host: GalleryHost) {
    const el = document.createElement('div');
    el.className = 'screen gallery-screen';
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    host.ui.appendChild(el);
    this.el = el;
  }

  get isOpen(): boolean {
    return this.el.classList.contains('open');
  }

  open(): void {
    this.list = loadBuilds();
    this.render();
    this.el.classList.add('open');
  }

  close(): void {
    this.el.classList.remove('open');
  }

  /** Save the table now. */
  save(): boolean {
    const snap = this.host.snapshot();
    if (isEmptyBuild(snap)) return false;
    const next = addBuild(this.list, snap, this.host.thumbnail());
    if (!next) {
      toast(this.host.ui, `📦 ${t('gallery.full')}`, 3000);
      return false;
    }
    this.list = next;
    this.host.onSaved();
    toast(this.host.ui, t('toast.saved'));
    if (this.isOpen) this.render();
    return true;
  }

  private render(): void {
    const sheet = document.createElement('div');
    sheet.className = 'gallery-sheet';
    const head = document.createElement('div');
    head.className = 'gallery-head';
    const title = document.createElement('h2');
    title.textContent = `🖼️ ${t('gallery.title')}`;
    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'tool-btn primary';
    saveBtn.innerHTML = ACTION_ICONS.save;
    saveBtn.setAttribute('aria-label', t('gallery.save'));
    saveBtn.title = t('gallery.save');
    saveBtn.addEventListener('click', () => this.save());
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'tool-btn';
    close.textContent = '✕';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', () => this.close());
    const photo = document.createElement('button');
    photo.type = 'button';
    photo.className = 'tool-btn';
    photo.innerHTML = ACTION_ICONS.photo;
    photo.setAttribute('aria-label', 'Take a photo');
    photo.title = 'Take a photo';
    photo.addEventListener('click', () => {
      this.close();
      // Let the sheet disappear before the picture is taken.
      window.setTimeout(() => void this.host.photo(), 60);
    });
    head.append(title, saveBtn, photo, close);
    sheet.appendChild(head);

    const grid = document.createElement('div');
    grid.className = 'gallery-grid';
    if (!this.list.length) {
      const empty = document.createElement('p');
      empty.className = 'gallery-empty';
      empty.textContent = t('gallery.empty');
      grid.appendChild(empty);
    }
    for (const b of this.list) {
      const card = document.createElement('div');
      card.className = 'gallery-card';
      const img = document.createElement('img');
      img.src = b.thumb;
      img.alt = '';
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'gallery-open';
      open.setAttribute('aria-label', 'Open');
      open.appendChild(img);
      open.addEventListener('click', () => {
        this.host.load(b.build);
        this.close();
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'gallery-del';
      del.innerHTML = ACTION_ICONS.trash;
      del.setAttribute('aria-label', 'Remove');
      // A little guard against accidental taps: first tap arms, second removes.
      del.addEventListener('click', () => {
        if (!del.classList.contains('armed')) {
          del.classList.add('armed');
          window.setTimeout(() => del.classList.remove('armed'), 2500);
          return;
        }
        this.list = removeBuild(this.list, b.id);
        this.render();
      });
      card.append(open, del);
      grid.appendChild(card);
    }
    sheet.appendChild(grid);
    const count = document.createElement('p');
    count.className = 'gallery-count';
    count.textContent = `${this.list.length} / ${MAX_BUILDS}`;
    sheet.appendChild(count);
    this.el.replaceChildren(sheet);
  }
}
