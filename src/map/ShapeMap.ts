import { edge, F } from '../physics/kozai';
import { CREAM, line, MapCanvas, mix, ramp, type MapEvents, type MapSpec, type RGB } from './MapCanvas';

const WARM: RGB[] = [
  [214, 200, 172],
  [186, 163, 132],
  [146, 124, 104],
  [104, 91, 83],
  [68, 64, 62],
];
const COOL: RGB[] = [
  [66, 80, 87],
  [92, 113, 121],
  [128, 151, 156],
  [172, 189, 188],
];

export interface Legend {
  title: string;
  stops: [text: string, color: RGB][];
}

/**
 * The plane of an orbit's shape: how oval it is (distance from the middle) and which way its
 * long axis points (direction). Coloured by the averaged Hamiltonian F at a fixed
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
  private legend: Legend | null = null;

  constructor(spec: Omit<MapSpec, 'x' | 'y' | 'square' | 'step' | 'pad'>, on: MapEvents, footer: HTMLElement) {
    super({ ...spec, x: [-1.06, 1.06], y: [-1.06, 1.06], square: true, step: [0.03, 0.03], pad: { l: 12, r: 12, t: 6, b: 6 } }, on, footer);
  }

  /** Coordinates on this map are in units of the rim. */
  setup(o: { K: number; J: number; rim: number; rimText: string; paintOver?: (x: number, y: number) => RGB | null; legend?: Legend }): void {
    Object.assign(this, { paintOver: null, legend: null, ...o });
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
    const islands = f0 - lo > 0.002 * (hi - lo);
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
        let c: readonly number[] = over ?? (s < 0 ? ramp(COOL, -s) : ramp(WARM, s ** 0.8));
        const dim = over ? 1 : 0.82;
        c = [c[0]! * dim, c[1]! * dim, c[2]! * dim];
        const gap = s < 0 ? 0.25 : 1 / 8;
        const ok = Number.isFinite(slope);
        const a = ok ? (over ? 0.2 : 0.3) * line(Math.abs(s - gap * Math.round(s / gap)) / slope, 0.5 * d) * Math.min(1, (0.25 * gap) / slope / 1.5) : 0;
        const b = ok && islands && !over ? 0.95 * line(Math.abs(s) / slope, 0.7 * d) * (Math.hypot(x, y) > 0.03 ? 1 : 0) : 0;
        return mix(mix(c, [255, 255, 255], a), CREAM, b);
      },
    );
    const [cx, cy] = this.px(0, 0);
    const [s] = this.scale;
    g.strokeStyle = 'rgba(255,240,214,0.75)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.arc(cx, cy, s, 0, 7);
    g.stroke();
    // rings of equal eccentricity
    g.font = '11px "IBM Plex Sans", sans-serif';
    const step = [0.02, 0.05, 0.1, 0.2, 0.25].find((v) => rim / v <= 5.01) ?? 0.25;
    for (let e = step; e < rim * 0.93; e += step) {
      g.strokeStyle = 'rgba(255,240,214,0.16)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(cx, cy, (e / rim) * s, 0, 7);
      g.stroke();
      const a = -0.72;
      this.name(g, e.toFixed(2), cx + (e / rim) * s * Math.cos(a) + 2, cy - (e / rim) * s * Math.sin(a), 'rgba(255,240,214,0.75)', 'left');
    }
    const [l, t, W] = this.plot;
    this.name(g, 'round', cx, cy + 14, 'rgba(255,246,228,0.85)');
    // the corners beside the disc
    g.font = '11px "IBM Plex Sans", sans-serif';
    g.fillStyle = '#9a9893';
    g.textAlign = 'left';
    this.corner(g, this.rimText, l, t + 10, s);
    if (this.legend) {
      const { title, stops } = this.legend;
      const x = l + W - 11;
      g.textAlign = 'right';
      g.fillText(title, l + W, t + 10);
      stops.forEach(([text, c], i) => {
        const y = t + 20 + i * 15;
        g.fillStyle = `rgb(${c.join(',')})`;
        g.fillRect(x, y, 11, 11);
        g.fillStyle = '#9a9893';
        g.fillText(text, x - 5, y + 9.5);
      });
    } else {
      g.textAlign = 'right';
      g.fillText('up: 90°', l + W, t + 10);
      g.fillText('right: 0°', l + W, t + 24);
    }
  }

  /** Text in the top left corner, each row as long as the disc allows. */
  private corner(g: CanvasRenderingContext2D, text: string, x: number, y: number, s: number): void {
    const [, t, W, H] = this.plot;
    const room = (py: number) => {
      const up = t + H / 2 - py;
      return W / 2 - (up < s ? Math.sqrt(s * s - up * up) : 0) - 8;
    };
    let row = '';
    for (const word of text.split(' ')) {
      if (row && g.measureText(`${row} ${word}`).width > room(y + 4)) {
        g.fillText(row, x, y);
        y += 14;
        row = word;
      } else row = row ? `${row} ${word}` : word;
    }
    g.fillText(row, x, y);
  }

  /** The point and trail in eccentricity-vector coordinates; `curve` is the averaged path, if any. */
  draw(p: { x: number; y: number }, curve: { x: ArrayLike<number>; y: ArrayLike<number> } | null, trail: (i: number) => readonly [number, number] | null, n: number, color: string, held: boolean): void {
    const k = 1 / this.rim;
    this.point = { x: p.x * k, y: p.y * k };
    const g = this.begin();
    if (!g) return;
    if (curve) this.track(g, curve.x.length, (i) => [curve.x[i]! * k, curve.y[i]! * k], true);
    if (!held)
      this.trail(g, n, (i) => {
        const q = trail(i);
        return q && [q[0] * k, q[1] * k];
      }, '255,255,255', 2.4);
    this.dot(g, [color]);
    g.restore();
  }

  /** A dragged point in eccentricity-vector coordinates. */
  toShape(x: number, y: number): [number, number] {
    return [x * this.rim, y * this.rim];
  }
}
