import { potential, R, SPEED } from '../physics/rosette';
import { SATURN } from '../physics/saturn';
import { CREAM, line, MapCanvas, mix, ramp, type MapEvents, type RGB } from './MapCanvas';

/** largest distance (Saturn radii) and in-out speed (km/s) on the map */
export const R_MAX = 9.4;
export const V_MAX = 11;
const WELL = 78;
/** Saturn's radius in units of R */
const BODY = SATURN.rEq / R;
/** outer edge of the rings, in units of R */
const RINGS = 140600 / R;

const BOUND: RGB[] = [
  [214, 200, 172],
  [186, 163, 132],
  [146, 124, 104],
  [104, 91, 83],
  [68, 64, 62],
];
const FREE: RGB[] = [
  [48, 54, 59],
  [36, 39, 42],
];

/**
 * The rosette's map: distance across, in-out speed up, coloured by energy. Below it, on the
 * same distance axis, the effective potential as a well with the probe as a ball in it.
 */
export class WellMap extends MapCanvas {
  private h = 1.8;
  private j = 0;
  private E0 = -1;

  constructor(on: MapEvents, footer: HTMLElement) {
    super(
      {
        title: 'Distance against in-out speed',
        tag: 'Computed in your browser from the same equations as the orbit.',
        region: 'Map of distance and in-out speed',
        aria: 'Map of the probe’s distance from Saturn and its in-out speed. Drag the point, or use the arrow keys, to try another orbit.',
        x: [0.8, R_MAX],
        y: [-V_MAX, V_MAX],
        step: [0.1, 0.4],
        pad: { b: 34 + WELL + 8 },
        bleed: 0,
      },
      on,
      footer,
    );
  }

  /** The angular momentum and flattening this map is for; bottom of the well at r0. */
  setup(h: number, j: number, r0: number): void {
    this.h = h;
    this.j = j;
    this.E0 = potential(r0, h, j);
    this.repaint();
  }

  private energy(r: number, v: number): number {
    return (v / SPEED) ** 2 / 2 + potential(r, this.h, this.j);
  }

  /** 0 at the round orbit, 1 where the probe can escape */
  private depth(E: number): number {
    return Math.sqrt(Math.max(0, 1 - E / this.E0));
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const d = this.dpr;
    this.raster(
      g,
      (r, v) => {
        const E = this.energy(r, v);
        return E > 0 ? 1 + 1.6 * Math.sqrt(-E / this.E0) : this.depth(E);
      },
      (s, slope, r) => {
        const c = s < 1 ? ramp(BOUND, s ** 1.15) : ramp(FREE, (s - 1) / 1.2);
        const a = 0.3 * line(Math.abs(s - 0.125 * Math.round(s / 0.125)) / slope, 0.5 * d) * Math.min(1, 0.03 / slope / 1.5);
        const b = 0.9 * line(Math.abs(s - 1) / slope, 0.8 * d);
        let k = 0.8;
        if (r < BODY) k = 0.42;
        else if (r < RINGS) k = 0.6;
        return mix(mix([c[0] * k, c[1] * k, c[2] * k], [255, 255, 255], a), CREAM, b);
      },
    );
    const [l, t, W, H] = this.plot;
    this.name(g, 'comes back: a loop', ...this.px(4.05, 0));
    this.name(g, 'escapes', ...this.px(7.6, 8.6), 'rgba(190,215,235,0.9)');
    g.save();
    g.translate(this.px((BODY + RINGS) / 2, 0)[0], t + H - 6);
    g.rotate(-Math.PI / 2);
    this.name(g, 'rings in the way', 0, 0, 'rgba(255,236,205,0.75)', 'left');
    g.restore();
    const labels: [number, string][] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((v) => [v, `${v}`]);
    this.axes(g, { x: labels, y: [-10, -5, 0, 5, 10].map((v) => [v, v > 0 ? `+${v}` : `${v}`.replace('-', '−')]), xName: 'distance from Saturn (Saturn radii)', yName: 'moving out (km/s)', bottom: t + H + 8 + WELL });

    // the well
    const y0 = t + H + 8;
    g.fillStyle = '#17191b';
    g.fillRect(l, y0, W, WELL);
    g.save();
    g.beginPath();
    g.rect(l, y0, W, WELL);
    g.clip();
    g.beginPath();
    g.moveTo(l, y0 + WELL);
    for (let i = 0; i <= W; i++) g.lineTo(l + i, this.wellY(potential(this.unpx(l + i, 0)[0], this.h, this.j)));
    g.lineTo(l + W, y0 + WELL);
    g.closePath();
    const fill = g.createLinearGradient(0, y0, 0, y0 + WELL);
    fill.addColorStop(0, 'rgba(150,128,104,0.5)');
    fill.addColorStop(1, 'rgba(84,76,70,0.45)');
    g.fillStyle = fill;
    g.fill();
    g.strokeStyle = 'rgba(214,200,172,0.9)';
    g.lineWidth = 1.5;
    g.stroke();
    // zero energy
    g.strokeStyle = 'rgba(255,240,214,0.55)';
    g.setLineDash([4, 4]);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(l, this.wellY(0));
    g.lineTo(l + W, this.wellY(0));
    g.stroke();
    g.setLineDash([]);
    this.name(g, 'enough energy to escape', l + W - 6, this.wellY(0) - 8, 'rgba(255,240,214,0.7)', 'right');
    g.restore();
  }

  /** px height of an energy on the well picture */
  private wellY(E: number): number {
    const [, t, , H] = this.plot;
    const top = t + H + 8;
    return top + 22 + (E / this.E0) * (WELL - 34);
  }

  protected override clamp(r: number, v: number): [number, number] {
    r = Math.max(1.5, Math.min(R_MAX - 0.3, r));
    // keep it bound, turning back before 1.4 times the map's width
    const most = 2 * (potential(1.4 * R_MAX, this.h, this.j) - potential(r, this.h, this.j));
    const m = Math.sqrt(Math.max(0, most)) * SPEED;
    return [r, Math.max(-m, Math.min(m, v))];
  }

  draw(p: { r: number; v: number }, loop: { r: Float64Array; v: Float64Array }, back: (i: number) => { r: number; v: number } | null, color: string, held: boolean): void {
    this.point = { x: p.r, y: p.v * SPEED };
    const g = this.begin();
    if (!g) return;
    const n = loop.r.length;
    const step = 4;
    this.track(g, Math.floor((n - 1) / step), (i) => [loop.r[i * step]!, loop.v[i * step]! * SPEED]);
    if (!held)
      this.trail(g, 50, (i) => {
        const q = back(i);
        return q && [q.r, q.v * SPEED];
      });
    this.dot(g, [color]);
    g.restore();
    // the ball in the well, at the height of its energy
    const E = p.v ** 2 / 2 + potential(p.r, this.h, this.j);
    const [x, py] = this.px(p.r, p.v * SPEED);
    const y = this.wellY(E);
    const [l, t, W, H] = this.plot;
    g.save();
    g.beginPath();
    g.rect(l, t, W, H + 8 + WELL);
    g.clip();
    g.strokeStyle = 'rgba(255,255,255,0.28)';
    g.setLineDash([2, 4]);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, py + 10);
    g.lineTo(x, y);
    g.stroke();
    g.setLineDash([]);
    let lo = Infinity;
    let hi = 0;
    for (let i = 0; i < n; i += 8) {
      lo = Math.min(lo, loop.r[i]!);
      hi = Math.max(hi, loop.r[i]!);
    }
    g.strokeStyle = 'rgba(255,255,255,0.75)';
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(this.px(lo, 0)[0], y);
    g.lineTo(this.px(hi, 0)[0], y);
    g.stroke();
    g.fillStyle = color;
    g.beginPath();
    g.arc(x, y, 5, 0, 7);
    g.fill();
    g.strokeStyle = 'white';
    g.stroke();
    g.restore();
  }
}
