import { potential, R, SPEED } from '../physics/rosette';
import { css, INK, line, MapCanvas, mix, ticks, type MapEvents } from './MapCanvas';

/** largest distance (Saturn radii) and radial speed (km/s) on the map */
export const R_MAX = 9.4;
export const V_MAX = 11;
/** height of the energy plot and the gap above it, px */
const WELL = 84;
const GAP = 8;
/** outer edge of the rings, in units of R */
const RINGS = 140600 / R;

/**
 * The rosette's map: distance across, radial speed up, with curves of equal energy. Below it, on the
 * same distance axis, the effective potential as a well with the probe as a ball in it.
 */
export class WellMap extends MapCanvas {
  private h = 1.8;
  private j = 0;
  private E0 = -1;

  constructor(on: MapEvents, footer: HTMLElement) {
    super(
      {
        title: 'Distance against radial speed',
        tag: 'Computed in your browser from the same equations as the orbit.',
        region: 'Map of distance and radial speed',
        aria: 'Map of the probe’s distance from Saturn and its radial speed, which is how fast that distance changes. Drag the point, or use the arrow keys, to try another orbit.',
        x: [0.8, R_MAX],
        y: [-V_MAX, V_MAX],
        step: [0.1, 0.4],
        pad: { b: 34 + WELL + GAP },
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
        if (r < RINGS) return INK.block;
        const a = s > 1.01 ? 0 : line(Math.abs(s - 0.125 * Math.round(s / 0.125)) / slope, 0.5 * d);
        return mix(mix(INK.bg, INK.contour, a), INK.edge, line(Math.abs(s - 1) / slope, 0.75 * d));
      },
    );
    const [l, t, W, H] = this.plot;
    const xs = ticks([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    this.axes(g, { x: xs, y: ticks([-10, -5, 0, 5, 10], true), xName: 'distance from Saturn (Saturn radii)', yName: 'radial speed (km/s)', bottom: t + H + GAP + WELL });

    // the energy plot
    const y0 = t + H + GAP;
    g.save();
    g.beginPath();
    g.rect(l, y0, W, WELL);
    g.clip();
    g.fillStyle = css(INK.bg);
    g.fillRect(l, y0, W, WELL);
    g.beginPath();
    g.moveTo(l, y0 + WELL);
    for (let i = 0; i <= W; i++) g.lineTo(l + i, this.wellY(potential(this.unpx(l + i, 0)[0], this.h, this.j)));
    g.lineTo(l + W, y0 + WELL);
    g.closePath();
    g.fillStyle = css(INK.block);
    g.fill();
    g.strokeStyle = css(INK.edge);
    g.lineWidth = 1.4;
    g.stroke();
    g.setLineDash([4, 4]);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(l, this.wellY(0));
    g.lineTo(l + W, this.wellY(0));
    g.stroke();
    g.setLineDash([]);
    g.font = '500 11px "IBM Plex Sans", sans-serif';
    g.textAlign = 'right';
    g.fillStyle = INK.text;
    g.fillText('enough to escape', l + W - 6, this.wellY(0) - 5);
    g.restore();
    // a round number about half way down
    const deep = -this.E0 * SPEED ** 2;
    const step = [10, 20, 25, 50, 100, 200].find((v) => deep / v < 2.2) ?? 200;
    const es = [0, -step, -2 * step].filter((e) => e > -deep * 1.05);
    this.frame(g, [l, y0, W, WELL], xs.map(([v]) => this.px(v, 0)[0]), es.map((e) => this.wellY(e / SPEED ** 2)));
    g.font = '11px "IBM Plex Sans", sans-serif';
    g.textAlign = 'right';
    g.fillStyle = INK.text;
    for (const [e, text] of ticks(es)) g.fillText(text, l - 6, this.wellY(e / SPEED ** 2) + 3.5);
    this.sideways(g, 'energy (km²/s²)', 10, y0 + WELL / 2);
  }

  /** px height of an energy on the well picture */
  private wellY(E: number): number {
    const [, t, , H] = this.plot;
    const top = t + H + GAP;
    return top + 22 + (E / this.E0) * (WELL - 34);
  }

  protected override clamp(r: number, v: number): [number, number] {
    r = Math.max(1.5, Math.min(R_MAX - 0.3, r));
    // keep it bound, turning back before 1.4 times the map's width
    const most = 2 * (potential(1.4 * R_MAX, this.h, this.j) - potential(r, this.h, this.j));
    const m = Math.sqrt(Math.max(0, most)) * SPEED;
    return [r, Math.max(-m, Math.min(m, v))];
  }

  draw(p: { r: number; v: number }, loop: { r: Float64Array; v: Float64Array }, back: (i: number) => { r: number; v: number } | null, held: boolean): void {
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
    this.dot(g);
    const [, t0, , H0] = this.plot;
    this.tag(g, 'escapes', [[...this.px(8.55, 9.7)], [...this.px(8.55, -9.7)]]);
    const mid = this.px((1 + RINGS) / 2, 0)[0];
    this.tag(g, 'rings', [[mid, t0 + H0 - 14], [mid, t0 + 14], [mid, t0 + H0 / 2]], css(INK.block));
    g.restore();
    // the ball in the well, at the height of its energy
    const E = p.v ** 2 / 2 + potential(p.r, this.h, this.j);
    const [x, py] = this.px(p.r, p.v * SPEED);
    const y = this.wellY(E);
    const [l, t, W, H] = this.plot;
    g.save();
    g.beginPath();
    g.rect(l, t, W, H + GAP + WELL);
    g.clip();
    g.strokeStyle = css(INK.contour);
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
    g.strokeStyle = INK.curve;
    g.lineWidth = 1.4;
    g.beginPath();
    g.moveTo(this.px(lo, 0)[0], y);
    g.lineTo(this.px(hi, 0)[0], y);
    g.stroke();
    g.fillStyle = INK.dot;
    g.beginPath();
    g.arc(x, y, 4.5, 0, 7);
    g.fill();
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1.2;
    g.stroke();
    g.restore();
  }
}
