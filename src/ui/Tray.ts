import { SHAPES, SHAPE_ORDER, type ShapeId } from '../tiles/shapes';
import { PALETTE, type ColorId } from '../tiles/palette';
import { polygonBounds } from '../tiles/geometry';
import { t, type Key } from '../text';
import { FIGURES, FIGURE_ORDER, type FigureKind } from '../toys/figureKinds';
import { TRACK_ORDER, type TrackKind } from '../toys/track';
import type { ToyKind } from '../toys/Toys';

export type TrayTab = 'tiles' | 'friends' | 'marbles';
const TABS: { id: TrayTab; icon: string }[] = [
  { id: 'tiles', icon: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><rect x="3" y="10" width="11" height="11" rx="2" fill="#1f8bff" fill-opacity=".75"/><path d="M15.5 3 22 14H9z" fill="#ff3b52" fill-opacity=".8"/></svg>' },
  { id: 'friends', icon: FIGURES.girl.emoji },
  { id: 'marbles', icon: '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M3 11c5 0 6 8 18 8" fill="none" stroke="#25b36a" stroke-width="3.5" stroke-linecap="round"/><circle cx="8" cy="7" r="4" fill="#1f8bff"/><circle cx="6.8" cy="5.6" r="1.1" fill="#fff"/></svg>' },
];

/** A little picture of a marble or a track piece, in a colour. */
function runSvg(kind: TrackKind | 'marble', hex: string): string {
  const wrap = (body: string): string => `<svg viewBox="0 0 48 48" width="100%" height="100%" aria-hidden="true">${body}</svg>`;
  if (kind === 'marble') return wrap(`<circle cx="24" cy="24" r="13" fill="${hex}"/><circle cx="19" cy="18.5" r="4" fill="#fff" fill-opacity="0.8"/>`);
  const d = { straight: 'M7 15 41 33', curve: 'M8 12c16 0 28 8 28 28', loop: 'M6 13c14-5 34-2 34 10 0 9-12 13-21 11-9-2-9-12 2-13 8-1 16 4 21 12' }[kind];
  return wrap(`<path d="${d}" fill="none" stroke="${hex}" stroke-width="12" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="5" stroke-linecap="round"/>`);
}

/** SVG preview of a tile shape in a colour (frame + translucent window). */
function shapeSvg(shape: ShapeId, hex: string): string {
  if (shape === 'wheels') {
    const wheel = (x: number): string => `<circle cx="${x}" cy="31" r="6" fill="#33363d"/><circle cx="${x}" cy="31" r="2.6" fill="#f4f6f8"/>`;
    return `<svg viewBox="0 0 48 48" width="100%" height="100%" aria-hidden="true">
      <rect x="4" y="16" width="40" height="11" rx="2.5" fill="${hex}" fill-opacity="0.45" stroke="${hex}" stroke-width="4"/>${wheel(13)}${wheel(35)}</svg>`;
  }
  const poly = SHAPES[shape].polygon;
  const b = polygonBounds(poly);
  const size = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  const s = 40 / size;
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const pts = poly.map((p) => `${(24 + (p.x - cx) * s).toFixed(1)},${(24 - (p.y - cy) * s).toFixed(1)}`).join(' ');
  return `<svg viewBox="0 0 48 48" width="100%" height="100%" aria-hidden="true">
    <polygon points="${pts}" fill="${hex}" fill-opacity="0.45" stroke="${hex}" stroke-width="4.5" stroke-linejoin="round"/>
    <polygon points="${pts}" fill="none" stroke="#fff" stroke-opacity="0.55" stroke-width="1" stroke-linejoin="round"/>
  </svg>`;
}

/** Bottom tray: colour dots + shape pieces you drag into the world. */
export class Tray {
  readonly el: HTMLDivElement;
  private color: ColorId = 'blue';
  private shapeButtons = new Map<ShapeId, HTMLButtonElement>();
  private colorButtons = new Map<ColorId, HTMLButtonElement>();
  private readonly runButtons = new Map<TrackKind | 'marble', HTMLButtonElement>();
  private readonly friendButtons = new Map<FigureKind, HTMLButtonElement>();
  private readonly rows: Record<TrayTab, HTMLDivElement>;
  private readonly tabs: HTMLDivElement;

  constructor(
    parent: HTMLElement,
    private readonly onPieceDown: (shape: ShapeId, color: ColorId, e: PointerEvent) => void,
    private readonly onToyDown: (kind: ToyKind | TrackKind, color: ColorId, e: PointerEvent) => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'tray';

    const colors = document.createElement('div');
    colors.className = 'tray-colors';
    for (const c of PALETTE) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'color-dot';
      b.style.setProperty('--dot', c.hex);
      b.setAttribute('aria-label', c.id);
      b.dataset.color = c.id;
      b.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        this.setColor(c.id);
      });
      colors.appendChild(b);
      this.colorButtons.set(c.id, b);
    }

    const shapes = document.createElement('div');
    shapes.className = 'tray-shapes';
    for (const id of SHAPE_ORDER) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'piece';
      b.setAttribute('aria-label', id);
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onPieceDown(id, this.color, e);
      });
      shapes.appendChild(b);
      this.shapeButtons.set(id, b);
    }

    const row = (): HTMLDivElement => {
      const d = document.createElement('div');
      d.className = 'tray-shapes';
      return d;
    };
    const piece = (to: HTMLElement, kind: ToyKind | TrackKind): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'piece';
      b.setAttribute('aria-label', t((kind in FIGURES || kind === 'marble' ? `toy.${kind}` : `track.${kind}`) as Key));
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onToyDown(kind, this.color, e);
      });
      to.appendChild(b);
      return b;
    };
    const friends = row();
    for (const k of FIGURE_ORDER) {
      const b = piece(friends, k);
      b.classList.add('emoji');
      b.textContent = FIGURES[k].emoji;
      this.friendButtons.set(k, b);
    }
    const marbles = row();
    for (const k of ['marble', ...TRACK_ORDER] as const) this.runButtons.set(k, piece(marbles, k));
    this.rows = { tiles: shapes, friends, marbles };

    this.tabs = document.createElement('div');
    this.tabs.className = 'tray-tabs';
    for (const { id, icon } of TABS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tray-tab';
      b.dataset.tab = id;
      b.innerHTML = icon;
      b.setAttribute('aria-label', t(`tab.${id}`));
      b.addEventListener('click', () => this.setTab(id));
      this.tabs.appendChild(b);
    }

    this.el.append(this.tabs, colors, shapes, friends, marbles);
    this.setTab('tiles');
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    parent.appendChild(this.el);
    this.setColor(this.color);
  }

  /** Pictures of the real characters instead of emoji. */
  setPictures(pics: Map<FigureKind, string>): void {
    const img = (src: string): HTMLImageElement => {
      const i = new Image();
      i.src = src;
      i.alt = '';
      i.draggable = false;
      return i;
    };
    for (const [k, src] of pics) this.friendButtons.get(k)?.replaceChildren(img(src));
    const girl = pics.get('girl');
    if (girl) this.tabs.querySelector('[data-tab="friends"]')?.replaceChildren(img(girl));
  }

  /** Tiles, friends or marble run pieces. */
  setTab(tab: TrayTab): void {
    for (const [id, r] of Object.entries(this.rows)) r.hidden = id !== tab;
    for (const b of this.tabs.children) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.tab === tab));
    this.el.dataset.tab = tab;
  }

  /** Offer only these shapes (null = free play: all of them, and the other tabs). */
  setShapes(shapes: ShapeId[] | null): void {
    this.tabs.hidden = shapes !== null;
    if (shapes) this.setTab('tiles');
    for (const [id, b] of this.shapeButtons) b.hidden = !!shapes && !shapes.includes(id);
  }

  /** Make a piece wiggle, to show which one to take. */
  flashPiece(shape: ShapeId): void {
    const b = this.shapeButtons.get(shape);
    if (!b) return;
    b.classList.remove('hint');
    void b.offsetWidth;
    b.classList.add('hint');
    window.setTimeout(() => b.classList.remove('hint'), 2600);
  }

  setColor(c: ColorId): void {
    this.color = c;
    const hex = PALETTE.find((p) => p.id === c)?.hex ?? '#888';
    for (const [id, b] of this.colorButtons) b.setAttribute('aria-pressed', String(id === c));
    for (const [id, b] of this.shapeButtons) b.innerHTML = shapeSvg(id, hex);
    for (const [id, b] of this.runButtons) b.innerHTML = runSvg(id, hex);
  }
}
