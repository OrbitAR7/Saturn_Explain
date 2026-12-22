import { h, setText } from '../ui/dom';

export type RGB = [number, number, number];

export function ramp(stops: readonly RGB[], t: number): RGB {
  const x = Math.max(0, Math.min(0.99999, t)) * (stops.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = stops[i]!;
  const b = stops[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

export const CREAM: RGB = [255, 240, 214];

export interface MapSpec {
  title: string;
  /** what the LIVE tag says about this map */
  tag: string;
  /** name of the panel, and what the point does, for screen readers */
  region: string;
  aria: string;
  x: [number, number];
  y: [number, number];
  /** same scale on both axes: the ranges are then the least that must fit */
  square?: boolean;
  /** how far one arrow key press moves the point */
  step: [number, number];
  pad?: Partial<{ l: number; r: number; t: number; b: number }>;
  /** extra room beside the plot that moving marks may use, px */
  bleed?: number;
}

export interface MapEvents {
  drag: (x: number, y: number) => void;
  drop: () => void;
}

export interface Point {
  x: number;
  y: number;
}

/**
 * A map with one point that can be dragged. The background is painted once per size (or when
 * something behind it changes); the point, its trail and its curve are drawn every frame on a
 * second canvas.
 */
export abstract class MapCanvas {
  readonly root: HTMLElement;
  protected readonly caption = h('p', { class: 'map-caption' });
  protected readonly back = h('canvas', { class: 'map-canvas', 'aria-hidden': 'true' });
  protected readonly front: HTMLCanvasElement;
  private readonly box: HTMLElement;
  protected w = 0;
  protected hgt = 0;
  protected dpr = 1;
  protected dragging = false;
  protected hover = false;
  private pulseAt = -1e9;
  protected point: Point = { x: 0, y: 0 };
  protected readonly pad: { l: number; r: number; t: number; b: number };

  constructor(
    protected readonly spec: MapSpec,
    protected readonly on: MapEvents,
    footer: HTMLElement,
  ) {
    this.pad = { l: 44, r: 12, t: 10, b: 34, ...spec.pad };
    this.front = h('canvas', { class: 'map-canvas map-front', tabindex: 0, role: 'application', 'aria-label': spec.aria });
    this.box = h('div', { class: 'map-box' }, this.back, this.front);
    const tag = h('span', { class: 'tag live', title: spec.tag, tabindex: 0 }, 'LIVE');
    this.root = h('section', { class: 'map-panel', 'aria-label': spec.region }, h('header', { class: 'map-head' }, h('span', { class: 'map-title' }, spec.title), tag), this.box, this.caption, footer);
    const c = this.front;
    c.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      c.setPointerCapture(e.pointerId);
      this.fromEvent(e);
      e.preventDefault();
      c.focus({ preventScroll: true });
    });
    c.addEventListener('pointermove', (e) => {
      const [x, y] = this.px(this.point.x, this.point.y);
      const r = c.getBoundingClientRect();
      this.hover = Math.hypot(e.clientX - r.left - x, e.clientY - r.top - y) < 22;
      c.style.cursor = this.dragging ? 'grabbing' : this.hover ? 'grab' : 'crosshair';
      if (this.dragging) this.fromEvent(e);
    });
    const end = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.on.drop();
    };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
    c.addEventListener('pointerleave', () => (this.hover = false));
    c.addEventListener('keydown', (e) => {
      const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (!k) return;
      e.preventDefault();
      e.stopPropagation();
      this.move(this.point.x + k[0]! * spec.step[0], this.point.y + k[1]! * spec.step[1]);
      this.on.drop();
    });
    new ResizeObserver(() => this.resize()).observe(this.box);
    // canvas text needs the web fonts to be in
    void Promise.all(['500 11px "IBM Plex Mono"', '500 11px "IBM Plex Sans"', '11px "IBM Plex Sans"'].map((f) => document.fonts.load(f))).then(() => this.repaint());
  }

  private fromEvent(e: PointerEvent): void {
    const r = this.front.getBoundingClientRect();
    this.move(...this.unpx(e.clientX - r.left, e.clientY - r.top));
  }

  private move(x: number, y: number): void {
    this.on.drag(...this.clamp(x, y));
  }

  /** Keeps a dragged point where the map has an orbit for it. */
  protected clamp(x: number, y: number): [number, number] {
    const [x0, x1] = this.spec.x;
    const [y0, y1] = this.spec.y;
    return [Math.max(x0, Math.min(x1, x)), Math.max(y0, Math.min(y1, y))];
  }

  /** Sends a ring out from the point. */
  pulse(): void {
    this.pulseAt = performance.now();
  }

  setCaption(text: string): void {
    setText(this.caption, text);
  }

  /** Plot area in CSS px: left, top, width, height. */
  protected get plot(): [number, number, number, number] {
    const p = this.pad;
    return [p.l, p.t, this.w - p.l - p.r, this.hgt - p.t - p.b];
  }

  /** px per unit along x and y */
  protected get scale(): [number, number] {
    const [, , W, H] = this.plot;
    const sx = W / (this.spec.x[1] - this.spec.x[0]);
    const sy = H / (this.spec.y[1] - this.spec.y[0]);
    return this.spec.square ? [Math.min(sx, sy), Math.min(sx, sy)] : [sx, sy];
  }

  px(x: number, y: number): [number, number] {
    const [l, t, W, H] = this.plot;
    const [sx, sy] = this.scale;
    const { x: rx, y: ry } = this.spec;
    return [l + W / 2 + (x - (rx[0] + rx[1]) / 2) * sx, t + H / 2 - (y - (ry[0] + ry[1]) / 2) * sy];
  }

  protected unpx(u: number, v: number): [number, number] {
    const [l, t, W, H] = this.plot;
    const [sx, sy] = this.scale;
    const { x: rx, y: ry } = this.spec;
    return [(rx[0] + rx[1]) / 2 + (u - l - W / 2) / sx, (ry[0] + ry[1]) / 2 - (v - t - H / 2) / sy];
  }

  private resize(): void {
    const w = this.box.clientWidth;
    const hgt = this.box.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !hgt || (w === this.w && hgt === this.hgt && dpr === this.dpr)) return;
    this.w = w;
    this.hgt = hgt;
    this.dpr = dpr;
    for (const c of [this.back, this.front]) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(hgt * dpr);
    }
    this.repaint();
  }

  /** Paints the background again. */
  repaint(): void {
    const [, , W, H] = this.plot;
    if (!this.w || W < 8 || H < 8) return;
    const g = this.back.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.back.width, this.back.height);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.paint(g);
  }

  /** Draws the background, in CSS px. */
  protected abstract paint(g: CanvasRenderingContext2D): void;

  /**
   * Fills the plot area pixel by pixel. `value` gives a number at each place; `color` turns it
   * into a colour, with how fast the value changes per pixel so that it can draw level curves
   * of constant width.
   */
  protected raster(g: CanvasRenderingContext2D, value: (x: number, y: number) => number, color: (v: number, slope: number, x: number, y: number) => readonly [number, number, number] | null): void {
    const d = this.dpr;
    const [l, t, wd, ht] = this.plot;
    const x0 = Math.round(l * d);
    const y0 = Math.round(t * d);
    const W = Math.round(wd * d);
    const H = Math.round(ht * d);
    const xs = new Float64Array(W + 1);
    const ys = new Float64Array(H + 1);
    for (let i = 0; i <= W; i++) xs[i] = this.unpx((x0 + i + 0.5) / d, 0)[0];
    for (let j = 0; j <= H; j++) ys[j] = this.unpx(0, (y0 + j + 0.5) / d)[1];
    const field = new Float64Array((W + 1) * (H + 1));
    for (let j = 0; j <= H; j++) for (let i = 0; i <= W; i++) field[j * (W + 1) + i] = value(xs[i]!, ys[j]!);
    const img = g.createImageData(W, H);
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const k = j * (W + 1) + i;
        const v = field[k]!;
        const c = color(v, Math.hypot(field[k + 1]! - v, field[k + W + 1]! - v) + 1e-12, xs[i]!, ys[j]!);
        if (!c) continue;
        const o = 4 * (j * W + i);
        img.data[o] = c[0];
        img.data[o + 1] = c[1];
        img.data[o + 2] = c[2];
        img.data[o + 3] = 255;
      }
    g.putImageData(img, x0, y0);
  }

  /** Axis numbers and names, in CSS px. */
  protected axes(g: CanvasRenderingContext2D, o: { x?: [number, string][]; y?: [number, string][]; xName?: string; yName?: string; bottom?: number }): void {
    const [l, t, W, H] = this.plot;
    const bottom = o.bottom ?? t + H;
    g.font = '500 10.5px "IBM Plex Mono", monospace';
    g.fillStyle = '#a8977f';
    g.textAlign = 'center';
    for (const [v, s] of o.x ?? []) g.fillText(s, Math.max(l + 6, Math.min(l + W + 2, this.px(v, 0)[0])), bottom + 14);
    g.textAlign = 'right';
    for (const [v, s] of o.y ?? []) g.fillText(s, l - 6, this.px(0, v)[1] + 3.5);
    g.font = '11px "IBM Plex Sans", sans-serif';
    g.textAlign = 'center';
    if (o.xName) g.fillText(o.xName, l + W / 2, bottom + 29);
    if (o.yName) {
      g.save();
      g.translate(10, t + H / 2);
      g.rotate(-Math.PI / 2);
      g.fillText(o.yName, 0, 0);
      g.restore();
    }
  }

  /** A name written on the map itself. */
  protected name(g: CanvasRenderingContext2D, text: string, x: number, y: number, color = 'rgba(255,246,228,0.95)', align: CanvasTextAlign = 'center'): void {
    g.font = '500 11px "IBM Plex Sans", sans-serif';
    g.textAlign = align;
    g.fillStyle = color;
    g.fillText(text, x, y + 4);
  }

  /** Clears the front canvas and clips to the plot area; call g.restore() when done. */
  protected begin(): CanvasRenderingContext2D | null {
    if (!this.w) return null;
    const g = this.front.getContext('2d')!;
    const [l, t, W, H] = this.plot;
    const b = this.spec.bleed ?? 0;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.hgt);
    g.save();
    g.beginPath();
    g.rect(l - b, t, W + 2 * b, H);
    g.clip();
    return g;
  }

  /** A polyline through map coordinates. */
  protected curve(g: CanvasRenderingContext2D, n: number, at: (i: number) => readonly [number, number], closed = false): void {
    g.beginPath();
    for (let i = 0; i < n; i++) {
      const [x, y] = this.px(...at(i));
      if (i) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    if (closed) g.closePath();
    g.lineJoin = 'round';
  }

  /** The white curve the point runs along. */
  protected track(g: CanvasRenderingContext2D, n: number, at: (i: number) => readonly [number, number], closed = true): void {
    this.curve(g, n, at, closed);
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 4.5;
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 1.5;
    g.stroke();
  }

  /** A trail behind the point, thinning out; `at` returns null where it ends. */
  protected trail(g: CanvasRenderingContext2D, n: number, at: (i: number) => readonly [number, number] | null, rgb = '255,255,255', width = 4.5): void {
    let prev = this.px(this.point.x, this.point.y);
    g.lineCap = 'round';
    for (let i = 1; i <= n; i++) {
      const q = at(i);
      if (!q) break;
      const p = this.px(...q);
      g.strokeStyle = `rgba(${rgb},${(0.95 * (1 - i / n) ** 1.4).toFixed(3)})`;
      g.lineWidth = width * (1 - i / n) + 0.6;
      g.beginPath();
      g.moveTo(...prev);
      g.lineTo(...p);
      g.stroke();
      prev = p;
    }
  }

  /** The point itself; with two colours it is split down the middle. */
  protected dot(g: CanvasRenderingContext2D, colors: readonly string[]): void {
    const [x, y] = this.px(this.point.x, this.point.y);
    const age = (performance.now() - this.pulseAt) / 1100;
    if (age < 1) {
      g.strokeStyle = `rgba(255,255,255,${1 - age})`;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 9 + 46 * age, 0, 7);
      g.stroke();
    }
    const glow = g.createRadialGradient(x, y, 0, x, y, 24);
    glow.addColorStop(0, 'rgba(255,255,255,0.65)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow;
    g.fillRect(x - 24, y - 24, 48, 48);
    const r = this.dragging || this.hover ? 9 : 7.5;
    colors.forEach((c, i) => {
      g.fillStyle = c;
      g.beginPath();
      if (colors.length === 1) g.arc(x, y, r, 0, 7);
      else g.arc(x, y, r, i * Math.PI - Math.PI / 2, i * Math.PI + Math.PI / 2);
      g.fill();
    });
    g.strokeStyle = 'white';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.stroke();
    if (document.activeElement === this.front && this.front.matches(':focus-visible')) {
      g.strokeStyle = '#ffd9a0';
      g.beginPath();
      g.arc(x, y, r + 5, 0, 7);
      g.stroke();
    }
  }
}

/** Coverage of a line `width` px wide (half-width) at `dist` px from its middle. */
export const line = (dist: number, width: number) => Math.max(0, Math.min(1, width + 0.5 - dist));

/** Mixes b into a by t. */
export const mix = (a: readonly number[], b: readonly number[], t: number): RGB => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];
