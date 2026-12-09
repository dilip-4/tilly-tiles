import { SHAPES, SHAPE_ORDER, type ShapeId } from '../tiles/shapes';
import { PALETTE, type ColorId } from '../tiles/palette';
import { polygonBounds } from '../tiles/geometry';

/** SVG preview of a tile shape in a colour (frame + translucent window). */
function shapeSvg(shape: ShapeId, hex: string): string {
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

  constructor(
    parent: HTMLElement,
    private readonly onPieceDown: (shape: ShapeId, color: ColorId, e: PointerEvent) => void,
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

    this.el.append(colors, shapes);
    this.el.addEventListener('pointerdown', (e) => e.stopPropagation());
    parent.appendChild(this.el);
    this.setColor(this.color);
  }

  /** Offer only these shapes (null = all). */
  setShapes(shapes: ShapeId[] | null): void {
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
  }
}
