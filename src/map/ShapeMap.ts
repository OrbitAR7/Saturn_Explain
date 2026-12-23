import { edge, F } from '../physics/kozai';
import { css, INK, line, MapCanvas, mix, type MapEvents, type MapSpec, type Place, type RGB } from './MapCanvas';

/** A colour bar beside the map; places on it run from 0 (bottom) to 1. */
export interface ColorBar {
  title: string;
  color: (u: number) => RGB;
  ticks: [u: number, text: string][];
}

/**
 * The plane of an orbit's shape: how oval it is (distance from the middle) and which way its
 * long axis points (direction), with level curves of the averaged Hamiltonian F at a fixed
 * (1 - e^2) cos^2 i. Used for the outer moons, and close in for a spacecraft at Enceladus.
 */
export class ShapeMap extends MapCanvas {
  private K = 0.4;
  /** colours from elsewhere (days to impact), or null for the Hamiltonian */
  private paintOver: ((x: number, y: number) => RGB | null) | null = null;
  private J = 0;
  /** eccentricity at the rim, beyond which there is no orbit or no height left */
  private rim = 1;
  private rimText = '';
  private bar: ColorBar | null = null;
  /** what to call the islands, if there are any */
  private island = '';
  private islands = false;

  constructor(spec: Omit<MapSpec, 'x' | 'y' | 'square' | 'step' | 'pad' | 'bleed'> & { bar?: boolean }, on: MapEvents) {
    super({ ...spec, x: [-1, 1], y: [-1, 1], square: true, step: [0.03, 0.03], pad: { l: 24, r: spec.bar ? 74 : 24, t: 20, b: 52 }, bleed: 8 }, on);
  }

  /** Coordinates on this map are in units of the rim. */
  setup(o: { K: number; J: number; rim: number; rimText: string; paintOver?: (x: number, y: number) => RGB | null; bar?: ColorBar; island?: string }): void {
    Object.assign(this, { paintOver: null, bar: null, island: '', ...o });
    this.repaint();
  }

  protected override clamp(x: number, y: number): [number, number] {
    const r = Math.hypot(x, y);
    const k = r > 0.985 ? 0.985 / r : 1;
    return [x * k, y * k];
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const d = this.dpr;
    const { K, J, rim } = this;
    const f0 = F(0, 0, K, J);
    // the highest point of the islands lies on the vertical axis
    let lo = f0;
    let hi = f0;
    for (let i = 1; i < 200; i++) {
      const e = (i / 200) * Math.min(rim, edge(K) * 0.999);
      lo = Math.min(lo, F(0, e, K, J));
      hi = Math.max(hi, F(e, 0, K, J));
    }
    const islands = (this.islands = f0 - lo > 0.002 * (hi - lo));
    this.raster(
      g,
      (x, y) => {
        const e = Math.hypot(x, y);
        if (e > 1) return NaN;
        const v = F(x * rim, y * rim, K, J);
        // -1 at the middle of an island, 0 on the curve through the round orbit, 1 at the far side
        return v < f0 && islands ? -Math.sqrt((f0 - v) / (f0 - lo)) : Math.sqrt(Math.max(0, v - f0) / (hi - f0));
      },
      (s, slope, x, y) => {
        if (Number.isNaN(s)) return null;
        const over = this.paintOver?.(x, y);
        const gap = s < 0 ? 0.25 : 1 / 8;
        const near = Number.isFinite(slope);
        const a = near ? line(Math.abs(s - gap * Math.round(s / gap)) / slope, 0.5 * d) * Math.min(1, (0.25 * gap) / slope / 1.5) : 0;
        if (over) return mix(over, [255, 255, 255], 0.14 * a);
        const b = near && islands && Math.hypot(x, y) > 0.03 ? line(Math.abs(s) / slope, 0.75 * d) : 0;
        return mix(mix(s < 0 ? INK.tint : INK.bg, INK.contour, a), INK.edge, b);
      },
    );
    const [cx, cy] = this.px(0, 0);
    const [s] = this.scale;
    const ring = (r: number, color: string) => {
      g.strokeStyle = color;
      g.lineWidth = 1;
      g.beginPath();
      g.arc(cx, cy, r, 0, 7);
      g.stroke();
    };
    for (const e of this.rings()) ring((e / rim) * s, 'rgba(255,255,255,0.13)');
    ring(s, INK.frame);
    // directions around the rim
    g.font = '11px "IBM Plex Sans", sans-serif';
    g.fillStyle = INK.text;
    g.textAlign = 'center';
    for (let k = 0; k < 360; k += 15) {
      const [c, n] = [Math.cos((k * Math.PI) / 180), Math.sin((k * Math.PI) / 180)];
      const inner = s - (k % 45 ? 3 : 6);
      g.beginPath();
      g.moveTo(cx + s * c, cy - s * n);
      g.lineTo(cx + inner * c, cy - inner * n);
      g.stroke();
      if (k % 45 === 0) g.fillText(`${k}°`, cx + (s + 15) * c + 2, cy - (s + 11) * n + 4);
    }
    const [, t, , H] = this.plot;
    g.fillText('around: direction of the closest point', cx, t + H + 34);
    g.fillText(`outwards: eccentricity (${this.rimText})`, cx, t + H + 49);
    if (this.bar) this.paintBar(g, this.bar);
  }

  /** Eccentricities that get a circle and a number. */
  private rings(): number[] {
    const step = [0.02, 0.05, 0.1, 0.2, 0.25].find((v) => this.rim / v <= 5.01) ?? 0.25;
    const out: number[] = [];
    for (let e = step; e < this.rim * 0.93; e += step) out.push(e);
    return out;
  }

  private paintBar(g: CanvasRenderingContext2D, { title, color, ticks }: ColorBar): void {
    const [, t, , H] = this.plot;
    const x = this.w - 40;
    const wide = 11;
    for (let i = 0; i < H; i++) {
      g.fillStyle = css(color(1 - (i + 0.5) / H));
      g.fillRect(x, t + i, wide, 1.5);
    }
    g.strokeStyle = INK.frame;
    g.strokeRect(Math.round(x) - 0.5, Math.round(t) - 0.5, wide + 1, Math.round(H) + 1);
    g.fillStyle = INK.text;
    g.textAlign = 'right';
    g.fillText(title, this.w - 4, t - 9);
    g.textAlign = 'left';
    for (const [u, text] of ticks) {
      const y = t + (1 - u) * H;
      g.beginPath();
      g.moveTo(x + wide, y);
      g.lineTo(x + wide + 4, y);
      g.stroke();
      g.fillText(text, x + wide + 7, y + 4);
    }
  }

  /** The point and trail in eccentricity-vector coordinates; `curve` is the averaged path, if any. */
  draw(p: { x: number; y: number }, curve: { x: ArrayLike<number>; y: ArrayLike<number> } | null, trail: (i: number) => readonly [number, number] | null, n: number, held: boolean): void {
    const k = 1 / this.rim;
    this.point = { x: p.x * k, y: p.y * k };
    const g = this.begin();
    if (!g) return;
    if (curve) this.track(g, curve.x.length, (i) => [curve.x[i]! * k, curve.y[i]! * k], true);
    if (!held)
      this.trail(g, n, (i) => {
        const q = trail(i);
        return q && [q[0] * k, q[1] * k];
      }, 2.6);
    this.dot(g);
    if (this.island && this.islands)
      for (const up of [1, -1]) {
        const at = (x: number, y: number) => this.px(x, up * y);
        this.tags(g, `island ${up}`, [this.island], [[at(0, 0.62)], [at(0, 0.5)], [at(0, 0.72)], [at(0.2, 0.6)], [at(-0.2, 0.6)]]);
      }
    this.numbers(g);
    g.restore();
  }

  /** The eccentricity of each circle, along whichever direction is free. */
  private numbers(g: CanvasRenderingContext2D): void {
    const [cx, cy] = this.px(0, 0);
    const [s] = this.scale;
    const es = this.rings();
    const along = (deg: number): Place[] => es.map((e) => [cx + (e / this.rim) * s * Math.cos((deg * Math.PI) / 180), cy - (e / this.rim) * s * Math.sin((deg * Math.PI) / 180)]);
    this.tags(g, 'e', es.map((e) => e.toFixed(2)), [-45, 45, -135, 135, -65, 65, -115, 115, -20, 20, 160, -160].map(along), css(INK.bg, this.bar ? 0.6 : 1));
  }

  /** A dragged point in eccentricity-vector coordinates. */
  toShape(x: number, y: number): [number, number] {
    return [x * this.rim, y * this.rim];
  }
}
