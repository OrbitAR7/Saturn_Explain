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

/** Colours shared by all the plots. */
export const INK = {
  bg: [17, 19, 21] as RGB,
  /** level curves */
  contour: [84, 90, 96] as RGB,
  /** a region that means something */
  tint: [24, 36, 48] as RGB,
  /** a place an orbit cannot use */
  block: [30, 32, 34] as RGB,
  /** borders between regions */
  edge: [176, 182, 188] as RGB,
  frame: '#8d9298',
  grid: 'rgba(255,255,255,0.075)',
  text: '#c6cacf',
  curve: '#79b0e6',
  dot: '#f0a35e',
  sea: '#7d848b',
};
export const css = (c: RGB, a = 1) => `rgba(${c.join(',')},${a})`;

/** Numbers for an axis, with a proper minus sign. */
export const ticks = (values: readonly number[], sign = false): [number, string][] => values.map((v) => [v, (sign && v > 0 ? '+' : '') + String(v).replace('-', '−')]);

/** A place for a label, CSS px: the middle of its box, or its left or right end. */
export type Place = readonly [x: number, y: number, align?: 'left' | 'right'];
type Box = [x0: number, y0: number, x1: number, y1: number];

export interface MapSpec {
  title: string;
  /** where the map comes from, shown on hover */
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
  /** only shows; there is nothing to drag */
  still?: boolean;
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
  /** what labels must keep clear of in this frame: line pieces (x0 y0 x1 y1) and labels already written */
  private lines: number[] = [];
  private taken: Box[] = [];
  /** where each label was last written */
  private readonly spot = new Map<string, number>();
  protected point: Point = { x: 0, y: 0 };
  protected readonly pad: { l: number; r: number; t: number; b: number };

  constructor(
    protected readonly spec: MapSpec,
    protected readonly on: MapEvents,
  ) {
    this.pad = { l: 44, r: 12, t: 10, b: 34, ...spec.pad };
    this.front = h('canvas', { class: 'map-canvas map-front', tabindex: spec.still ? undefined : 0, role: spec.still ? 'img' : 'application', 'aria-label': spec.aria });
    this.box = h('div', { class: 'map-box' }, this.back, this.front);
    this.root = h('section', { class: 'map-panel', 'aria-label': spec.region }, h('header', { class: 'map-head', title: spec.tag }, h('span', { class: 'map-title' }, spec.title)), this.box, this.caption);
    if (!spec.still) this.listen();
    new ResizeObserver(() => this.resize()).observe(this.box);
    // canvas text needs the web fonts to be in
    void Promise.all(['500 11px "IBM Plex Sans"', '11px "IBM Plex Sans"'].map((f) => document.fonts.load(f))).then(() => this.repaint());
  }

  private listen(): void {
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
      this.move(this.point.x + k[0]! * this.spec.step[0], this.point.y + k[1]! * this.spec.step[1]);
      this.on.drop();
    });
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

  /** Grid, frame and tick marks of one plot area; ticks in CSS px. */
  protected frame(g: CanvasRenderingContext2D, [l, t, W, H]: readonly [number, number, number, number], xs: readonly number[], ys: readonly number[]): void {
    const at = (v: number) => Math.round(v) + 0.5;
    const lines = (color: string, len: number | null) => {
      g.strokeStyle = color;
      g.lineWidth = 1;
      g.beginPath();
      for (const x of xs) {
        g.moveTo(at(x), t + H);
        g.lineTo(at(x), len === null ? t : t + H - len);
      }
      for (const y of ys) {
        g.moveTo(l, at(y));
        g.lineTo(len === null ? l + W : l + len, at(y));
      }
      g.stroke();
    };
    lines(INK.grid, null);
    lines(INK.frame, 5);
    g.strokeRect(at(l), at(t), Math.round(W) - 1, Math.round(H) - 1);
  }

  /** The plot's grid, frame, axis numbers and axis names. `bottom` is where the numbers go if not under the plot. */
  protected axes(g: CanvasRenderingContext2D, o: { x: [number, string][]; y: [number, string][]; xName: string; yName: string; bottom?: number }): void {
    const [l, t, W, H] = this.plot;
    const bottom = o.bottom ?? t + H;
    const inside = (v: number, lo: number, hi: number) => v > lo + 1 && v < hi - 1;
    this.frame(
      g,
      this.plot,
      o.x.map(([v]) => this.px(v, 0)[0]).filter((x) => inside(x, l, l + W)),
      o.y.map(([v]) => this.px(0, v)[1]).filter((y) => inside(y, t, t + H)),
    );
    g.font = FONT;
    g.fillStyle = INK.text;
    g.textAlign = 'center';
    for (const [v, s] of o.x) g.fillText(s, this.px(v, 0)[0], bottom + 14);
    g.textAlign = 'right';
    for (const [v, s] of o.y) g.fillText(s, l - 6, this.px(0, v)[1] + 3.5);
    g.textAlign = 'center';
    g.fillText(o.xName, l + W / 2, bottom + 29);
    this.sideways(g, o.yName, 10, t + H / 2);
  }

  /** Text written upwards, centred. */
  protected sideways(g: CanvasRenderingContext2D, text: string, x: number, y: number): void {
    g.save();
    g.font = FONT;
    g.fillStyle = INK.text;
    g.textAlign = 'center';
    g.translate(x, y);
    g.rotate(-Math.PI / 2);
    g.fillText(text, 0, 0);
    g.restore();
  }

  private boxAt(g: CanvasRenderingContext2D, text: string, [x, y, align]: Place): Box {
    g.font = NAME;
    const w = g.measureText(text).width;
    const x0 = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
    return [x0 - 4, y - 8, x0 + w + 4, y + 8];
  }

  /** How many of these labels would touch the curve, the trail, the point, another label or the frame. */
  private touching(boxes: readonly Box[]): number {
    const [l, t, W, H] = this.plot;
    return boxes.filter((b) => {
      if (b[0] < l + 1 || b[1] < t + 1 || b[2] > l + W - 1 || b[3] > t + H - 1) return true;
      if (this.taken.some((q) => overlap(q, b))) return true;
      const c: Box = [b[0] - 2, b[1] - 2, b[2] + 2, b[3] + 2];
      for (let k = 0; k < this.lines.length; k += 4) if (crosses(this.lines, k, c)) return true;
      return false;
    }).length;
  }

  /**
   * Writes a group of names at the first set of places that is clear of everything drawn so far;
   * a name that fits nowhere is left out. A name stays where it is for as long as it can.
   */
  protected tags(g: CanvasRenderingContext2D, key: string, texts: readonly string[], sets: readonly (readonly Place[])[], plate = css(INK.bg)): void {
    const boxes = sets.map((set) => set.map((p, i) => this.boxAt(g, texts[i]!, p)));
    // members of a set may also be in each other's way
    const clash = (set: readonly Box[]) => this.touching(set) + set.filter((b, i) => set.slice(0, i).some((q) => overlap(q, b))).length;
    let best = this.spot.get(key) ?? 0;
    if (!boxes[best] || clash(boxes[best]!)) {
      const hits = boxes.map(clash);
      best = hits.indexOf(Math.min(...hits));
    }
    this.spot.set(key, best);
    boxes[best]!.forEach((b, i) => {
      if (this.touching([b])) return;
      this.taken.push(b);
      g.fillStyle = plate;
      g.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
      g.font = NAME;
      g.textAlign = 'left';
      g.fillStyle = INK.text;
      g.fillText(texts[i]!, b[0] + 4, b[3] - 4);
    });
  }

  /** One name; see `tags`. */
  protected tag(g: CanvasRenderingContext2D, text: string, places: readonly Place[], plate?: string): void {
    this.tags(g, text, [text], places.map((p) => [p]), plate);
  }

  /** Keeps labels off a line piece, CSS px. */
  protected avoid(x0: number, y0: number, x1: number, y1: number): void {
    this.lines.push(x0, y0, x1, y1);
  }

  /** Clears the front canvas and clips to the plot area; call g.restore() when done. */
  protected begin(): CanvasRenderingContext2D | null {
    if (!this.w) return null;
    const g = this.front.getContext('2d')!;
    const [l, t, W, H] = this.plot;
    const b = this.spec.bleed ?? 0;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.hgt);
    this.lines = [];
    this.taken = [];
    g.save();
    g.beginPath();
    g.rect(l - b, t, W + 2 * b, H);
    g.clip();
    return g;
  }

  /** The curve the point runs along. */
  protected track(g: CanvasRenderingContext2D, n: number, at: (i: number) => readonly [number, number], closed = true): void {
    const first = this.px(...at(0));
    let prev = first;
    g.beginPath();
    g.moveTo(...first);
    for (let i = 1; i < n; i++) {
      const p = this.px(...at(i));
      g.lineTo(...p);
      this.avoid(...prev, ...p);
      prev = p;
    }
    if (closed) {
      g.closePath();
      this.avoid(...prev, ...first);
    }
    g.lineJoin = 'round';
    g.strokeStyle = INK.curve;
    g.lineWidth = 1.8;
    g.stroke();
  }

  /** A trail behind the point, thinning out; `at` returns null where it ends. */
  protected trail(g: CanvasRenderingContext2D, n: number, at: (i: number) => readonly [number, number] | null, width = 3.4): void {
    let prev = this.px(this.point.x, this.point.y);
    g.strokeStyle = INK.curve;
    g.lineCap = 'round';
    for (let i = 1; i <= n; i++) {
      const q = at(i);
      if (!q) break;
      const p = this.px(...q);
      this.avoid(...prev, ...p);
      g.globalAlpha = 0.95 * (1 - i / n) ** 1.4;
      g.lineWidth = width * (1 - i / n) + 0.6;
      g.beginPath();
      g.moveTo(...prev);
      g.lineTo(...p);
      g.stroke();
      prev = p;
    }
    g.globalAlpha = 1;
  }

  /** The point itself. */
  protected dot(g: CanvasRenderingContext2D): void {
    const [x, y] = this.px(this.point.x, this.point.y);
    const ring = (r: number, color: string, width: number) => {
      g.strokeStyle = color;
      g.lineWidth = width;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.stroke();
    };
    const age = (performance.now() - this.pulseAt) / 1100;
    if (age < 1) {
      g.globalAlpha = 1 - age;
      ring(8 + 34 * age, INK.dot, 1.5);
      g.globalAlpha = 1;
    }
    const r = this.dragging || this.hover ? 7 : 5.5;
    this.avoid(x - r, y - r, x + r, y + r);
    this.avoid(x - r, y + r, x + r, y - r);
    g.fillStyle = INK.dot;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fill();
    ring(r, '#ffffff', 1.2);
    if (document.activeElement === this.front && this.front.matches(':focus-visible')) ring(r + 5, INK.text, 1.2);
  }
}

const FONT = '11px "IBM Plex Sans", sans-serif';
const NAME = '500 11px "IBM Plex Sans", sans-serif';

const overlap = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/** Whether the line piece at q[k] passes through a box. */
function crosses(q: readonly number[], k: number, b: Box): boolean {
  const [x, y] = [q[k]!, q[k + 1]!];
  const [dx, dy] = [q[k + 2]! - x, q[k + 3]! - y];
  let [lo, hi] = [0, 1];
  for (const [p, d, a, z] of [[x, dx, b[0], b[2]], [y, dy, b[1], b[3]]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p < a || p > z) return false;
      continue;
    }
    const [u, v] = [(a - p) / d, (z - p) / d];
    lo = Math.max(lo, Math.min(u, v));
    hi = Math.min(hi, Math.max(u, v));
  }
  return lo <= hi;
}

/** Coverage of a line of half-width `width` px, at `dist` px from its middle. */
export const line = (dist: number, width: number) => Math.max(0, Math.min(1, width + 0.5 - dist));

/** Mixes b into a by t. */
export const mix = (a: readonly number[], b: readonly number[], t: number): RGB => [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t, a[2]! + (b[2]! - a[2]!) * t];
