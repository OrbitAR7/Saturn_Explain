import { css, INK, MapCanvas, ticks, type MapEvents, type Place } from './MapCanvas';

export interface VelocityView {
  /** velocity now, km/s */
  u: number;
  v: number;
  circle: { radius: number; cx: number; cy: number };
  /** velocity on the circle at longitude th */
  at: (th: number) => readonly [number, number];
  th: number;
  /** which way round, 1 or -1 */
  dir: number;
  /** angle already covered, for the trail */
  swept: number;
  /** how much of the circle has been drawn, as an angle behind the point */
  drawn: number;
  /** longitudes to mark, or none */
  marks: number;
  family: { radius: number; cx: number; cy: number; color: string }[];
  /** escape speed where the probe is now, for the limits shown while dragging */
  escape: number;
  /** speed^2 scale of the ground limit: 2 GM (1/R - 1/r), and (r/R)^2 - 1 */
  ground: { k: number; q: number };
  held: boolean;
}

/** The velocity plane. The probe's velocity is an arrow from the middle; its tip runs round a circle. */
export class VelocityMap extends MapCanvas {
  private limits = 0;
  private lastDraw = 0;

  constructor(on: MapEvents) {
    super(
      {
        title: 'The arrow on its own',
        tag: 'Computed in your browser from the orbit shown.',
        region: 'Velocity map',
        aria: 'Map of the probe’s velocity. Drag the point, or use the arrow keys, to give the probe another velocity.',
        x: [-8, 21],
        y: [-13.5, 13.5],
        square: true,
        step: [0.5, 0.5],
      },
      on,
    );
  }

  protected override clamp(x: number, y: number): [number, number] {
    return [x, y];
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const [l, t, W, H] = this.plot;
    g.fillStyle = css(INK.bg);
    g.fillRect(l, t, W, H);
    // the plane shows more than the ranges asked for, so number what is there
    const step = 5 * this.scale[0] > 26 ? 5 : 10;
    const from = this.unpx(l, t + H);
    const to = this.unpx(l + W, t);
    const all = (lo: number, hi: number) => {
      const out: number[] = [];
      for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) out.push(v);
      return ticks(out, true);
    };
    this.axes(g, { x: all(from[0], to[0]), y: all(from[1], to[1]), xName: 'moving left or right (km/s)', yName: 'moving down or up (km/s)' });
    // zero
    const [x, y] = this.px(0, 0).map((v) => Math.round(v) + 0.5) as [number, number];
    g.strokeStyle = css(INK.contour);
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(l, y);
    g.lineTo(l + W, y);
    g.moveTo(x, t);
    g.lineTo(x, t + H);
    g.stroke();
  }

  /** Keeps labels off a circle, CSS px. */
  private avoidCircle(x: number, y: number, r: number): void {
    const n = 90;
    const at = (k: number) => [x + r * Math.cos((2 * Math.PI * k) / n), y + r * Math.sin((2 * Math.PI * k) / n)] as const;
    for (let k = 0; k < n; k++) this.avoid(...at(k), ...at(k + 1));
  }

  draw(o: VelocityView): void {
    this.point = { x: o.u, y: o.v };
    const g = this.begin();
    if (!g) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastDraw) / 1000);
    this.lastDraw = now;
    this.limits = Math.max(0, Math.min(1, this.limits + (o.held ? dt * 6 : -dt * 1.6)));
    const [s] = this.scale;
    const O = this.px(0, 0);
    if (this.limits > 0.01) this.drawLimits(g, o, O, s);

    for (const f of o.family) {
      const [cx, cy] = this.px(f.cx, f.cy);
      g.strokeStyle = f.color;
      g.lineWidth = 1.2;
      g.beginPath();
      g.arc(cx, cy, f.radius * s, 0, 7);
      g.stroke();
      this.avoidCircle(cx, cy, f.radius * s);
    }

    const c = o.circle;
    const [cx, cy] = this.px(c.cx, c.cy);
    const whole = o.drawn >= 2 * Math.PI;
    if (whole) {
      g.beginPath();
      g.arc(cx, cy, c.radius * s, 0, 7);
      g.strokeStyle = INK.curve;
      g.lineWidth = 1.8;
      g.stroke();
      this.avoidCircle(cx, cy, c.radius * s);
      // the centre
      g.strokeStyle = INK.text;
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(cx - 5, cy);
      g.lineTo(cx + 5, cy);
      g.moveTo(cx, cy - 5);
      g.lineTo(cx, cy + 5);
      g.stroke();
      this.avoid(cx - 5, cy, cx + 5, cy);
    } else if (o.drawn > 0.02) this.track(g, 120, (i) => o.at(o.th - (o.dir * o.drawn * i) / 119), false);
    for (let k = 0; k < o.marks; k++) {
      const [x, y] = this.px(...o.at((2 * Math.PI * k) / o.marks));
      g.fillStyle = INK.curve;
      g.beginPath();
      g.arc(x, y, 3, 0, 7);
      g.fill();
    }
    if (!o.held) this.trail(g, 60, (i) => (i * 0.05 < o.swept ? o.at(o.th - i * 0.05 * o.dir) : null));

    // the arrow
    const [x, y] = this.px(o.u, o.v);
    const a = Math.atan2(y - O[1], x - O[0]);
    g.strokeStyle = g.fillStyle = INK.dot;
    g.lineWidth = 2;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(...O);
    g.lineTo(x - 6 * Math.cos(a), y - 6 * Math.sin(a));
    g.stroke();
    this.avoid(...O, x, y);
    g.beginPath();
    g.arc(...O, 2.5, 0, 7);
    g.fill();
    this.dot(g);
    if (whole && Math.hypot(cx - O[0], cy - O[1]) > 26) this.tag(g, 'centre of the circle', [[cx + 10, cy, 'left'], [cx - 10, cy, 'right'], [cx, cy - 17], [cx, cy + 17]]);
    if (this.limits > 0.5) {
      const [l, t, W, H] = this.plot;
      const along: Place[] = [0.55, -0.55, 0.8, -0.8, 0.3, -0.3].map((k) => [O[0] + k * o.escape * s * Math.cos(o.th), O[1] - k * o.escape * s * Math.sin(o.th)]);
      this.tag(g, 'hits Saturn', along, 'rgba(0,0,0,0)');
      this.tag(g, 'too fast: escapes', [[l + 10, t + H - 14, 'left'], [l + W - 10, t + H - 14, 'right'], [l + 10, t + 14, 'left'], [l + W - 10, t + 14, 'right']], 'rgba(0,0,0,0)');
    }
    g.restore();
  }

  /** Which velocities at this place would escape, and which would fall into Saturn. */
  private drawLimits(g: CanvasRenderingContext2D, o: VelocityView, O: [number, number], s: number): void {
    const [l, t, W, H] = this.plot;
    g.save();
    g.globalAlpha = this.limits;
    // too fast: outside this circle
    g.beginPath();
    g.rect(l, t, W, H);
    g.arc(O[0], O[1], o.escape * s, 0, 2 * Math.PI, true);
    g.fillStyle = 'rgba(58,104,146,0.2)';
    g.fill('evenodd');
    g.strokeStyle = INK.frame;
    g.setLineDash([5, 4]);
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(O[0], O[1], o.escape * s, 0, 7);
    g.stroke();
    this.avoidCircle(O[0], O[1], o.escape * s);
    // too little sideways speed: vt^2 q - vr^2 < k, between two branches of a hyperbola
    const { k, q } = o.ground;
    const [c, n] = [Math.cos(o.th), Math.sin(o.th)];
    const branch = (sign: number) => {
      const pts: [number, number][] = [];
      for (let i = -30; i <= 30; i++) {
        const vr = i * 1.6;
        const vt = sign * Math.sqrt((k + vr * vr) / q);
        pts.push([O[0] + (vr * c - vt * n) * s, O[1] - (vr * n + vt * c) * s]);
      }
      return pts;
    };
    const up = branch(1);
    const down = branch(-1);
    for (const b of [up, down]) for (let i = 1; i < b.length; i++) this.avoid(...b[i - 1]!, ...b[i]!);
    g.save();
    g.beginPath();
    g.arc(O[0], O[1], o.escape * s, 0, 7);
    g.clip();
    g.beginPath();
    [...up, ...down.reverse()].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fillStyle = 'rgba(150,86,66,0.28)';
    g.fill();
    g.strokeStyle = 'rgba(201,143,120,0.8)';
    g.stroke();
    g.restore();
    g.setLineDash([]);
    g.restore();
  }
}
