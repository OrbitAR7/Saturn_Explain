import { radial } from '../physics/kepler';
import { SATURN } from '../physics/saturn';
import { css, INK, MapCanvas, ticks, type MapEvents } from './MapCanvas';

/** largest eccentricity on the map */
export const E_MAX = 0.7;
const FAMILY = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7];
const N = 240;

/**
 * The first graph of the tour: how far the probe is from Saturn, against how fast that
 * distance grows or shrinks, for orbits of one size. One orbit is one closed loop.
 */
export class LoopMap extends MapCanvas {
  constructor(
    private readonly gm: number,
    private readonly a: number,
    /** with the loops of other orbits behind it */
    private readonly family: boolean,
    on: MapEvents,
  ) {
    super(
      {
        title: 'The orbit as a loop',
        tag: 'Computed in your browser from the orbit shown.',
        region: 'Graph of distance against moving in or out',
        aria: `Graph of the probe’s distance from Saturn, and how fast it moves away or comes closer.${family ? ' Drag the point, or use the arrow keys, to try another orbit.' : ''}`,
        x: [0, 720],
        y: [-10.5, 10.5],
        step: [10, 0.4],
        still: !family,
        pad: { l: 40 },
      },
      on,
    );
  }

  private at(e: number, f: number): [number, number] {
    const { r, vr } = radial(this.gm, this.a, e, f);
    return [r / 1000, vr];
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const [l, t, W, H] = this.plot;
    g.fillStyle = css(INK.bg);
    g.fillRect(l, t, W, H);
    g.fillStyle = css(INK.block);
    g.fillRect(l, t, this.px(SATURN.rEq / 1000, 0)[0] - l, H);
    if (this.family) {
      g.strokeStyle = css(INK.contour);
      g.lineWidth = 1;
      for (const e of FAMILY) {
        g.beginPath();
        for (let i = 0; i <= N; i++) g.lineTo(...this.px(...this.at(e, (2 * Math.PI * i) / N)));
        g.stroke();
      }
      g.fillStyle = css(INK.edge);
      g.beginPath();
      g.arc(...this.px(this.a / 1000, 0), 2.2, 0, 7);
      g.fill();
    }
    // the line between moving away and coming closer
    g.strokeStyle = css(INK.edge, 0.6);
    g.beginPath();
    g.moveTo(...this.px(0, 0));
    g.lineTo(...this.px(720, 0));
    g.stroke();
    this.axes(g, { x: ticks([0, 100, 200, 300, 400, 500, 600, 700]), y: ticks([-10, -5, 0, 5, 10], true), xName: 'distance from Saturn (thousand km)', yName: 'moving out or in (km/s)' });
  }

  protected override clamp(x: number, y: number): [number, number] {
    // onto the map's largest loop if the point is outside it
    const [a, k] = [this.a / 1000, E_MAX];
    x = Math.max(a * (1 - k), Math.min(a * (1 + k), x));
    const p = this.a * (1 - k * k);
    const c = Math.max(-1, Math.min(1, (p / (x * 1000) - 1) / k));
    const most = Math.sqrt(this.gm / p) * k * Math.sqrt(1 - c * c);
    return [x, Math.max(-most, Math.min(most, y))];
  }

  /**
   * The point at angle f on the orbit of eccentricity e. `drawn` is how much of the loop is there
   * already, as an angle behind the point.
   */
  draw(e: number, f: number, drawn: number): void {
    const [x, y] = this.at(e, f);
    this.point = { x, y };
    const g = this.begin();
    if (!g) return;
    const whole = drawn >= 2 * Math.PI;
    const span = Math.min(2 * Math.PI, drawn);
    if (span > 0.01) this.track(g, N, (i) => this.at(e, f - (span * i) / (whole ? N : N - 1)), whole);
    if (span > 0.01) this.trail(g, 40, (i) => (i * 0.03 < drawn ? this.at(e, f - 0.03 * i) : null));
    this.dot(g);
    const [l, t, W, H] = this.plot;
    const sat = this.px(SATURN.rEq / 2000, 0)[0];
    g.save();
    g.translate(sat + 4, t + 0.75 * H);
    g.rotate(-Math.PI / 2);
    g.textAlign = 'center';
    g.font = '500 11px "IBM Plex Sans", sans-serif';
    g.fillStyle = INK.text;
    g.fillText('Saturn', 0, 0);
    g.restore();
    const right = l + W - 10;
    this.tag(g, 'moving away', [[right, t + 16, 'right'], [l + W / 2, t + 16], [l + 60, t + 16, 'left']]);
    this.tag(g, 'coming closer', [[right, t + H - 16, 'right'], [l + W / 2, t + H - 16], [l + 60, t + H - 16, 'left']]);
    if (this.family) {
      const [cx, cy] = this.px(this.a / 1000, 0);
      this.tag(g, 'a circle', [[cx, cy - 14], [cx, cy + 14], [cx + 12, cy - 14, 'left']]);
    } else if (e > 0.1) {
      const [x0, y0] = this.px(...this.at(e, 0));
      const [x1, y1] = this.px(...this.at(e, Math.PI));
      this.tag(g, 'closest', [[x0 + 10, y0 - 12, 'left'], [x0 + 10, y0 + 12, 'left']]);
      // once the curve has got there
      if (drawn >= Math.PI) this.tag(g, 'farthest', [[x1 - 26, y1 - 12, 'right'], [x1 - 40, y1 - 12, 'right'], [x1 - 40, y1 + 12, 'right']]);
    }
    g.restore();
  }
}
