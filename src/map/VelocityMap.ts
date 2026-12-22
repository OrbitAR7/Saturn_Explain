import { MapCanvas, type MapEvents } from './MapCanvas';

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
  /** longitudes to mark, or none */
  marks: number;
  family: { radius: number; cx: number; cy: number; color: string }[];
  /** escape speed where the probe is now, for the limits shown while dragging */
  escape: number;
  /** speed^2 scale of the ground limit: 2 GM (1/R - 1/r), and (r/R)^2 - 1 */
  ground: { k: number; q: number };
  held: boolean;
}

const COLOR = '#ffc56e';

/** The velocity plane. The probe's velocity is an arrow from the middle; its tip runs round a circle. */
export class VelocityMap extends MapCanvas {
  private limits = 0;
  private lastDraw = 0;

  constructor(on: MapEvents, footer: HTMLElement) {
    super(
      {
        title: 'The same motion, drawn as velocity',
        tag: 'Computed in your browser from the orbit shown.',
        region: 'Velocity map',
        aria: 'Map of the probe’s velocity. Drag the point, or use the arrow keys, to give the probe another velocity.',
        x: [-15, 15],
        y: [-9.5, 21],
        square: true,
        step: [0.5, 0.5],
        pad: { l: 14, r: 14, b: 30 },
      },
      on,
      footer,
    );
  }

  protected override clamp(x: number, y: number): [number, number] {
    return [x, y];
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const [l, t, W, H] = this.plot;
    g.fillStyle = '#0d0a08';
    g.fillRect(l, t, W, H);
    g.save();
    g.beginPath();
    g.rect(l, t, W, H);
    g.clip();
    const [x, y] = this.px(0, 0);
    const [s] = this.scale;
    g.font = '500 10.5px "IBM Plex Mono", monospace';
    g.textAlign = 'left';
    for (let r = 5; r <= 40; r += 5) {
      g.strokeStyle = 'rgba(200,170,130,0.13)';
      g.lineWidth = 1;
      g.beginPath();
      g.arc(x, y, r * s, 0, 7);
      g.stroke();
      if (r > 20) continue;
      g.fillStyle = '#8b7a62';
      g.fillText(r === 5 ? '5 km/s' : `${r}`, x + r * s * Math.cos(0.62) + 3, y + r * s * Math.sin(0.62) + 9);
    }
    g.strokeStyle = 'rgba(200,170,130,0.3)';
    g.beginPath();
    g.moveTo(l, y);
    g.lineTo(l + W, y);
    g.moveTo(x, t);
    g.lineTo(x, t + H);
    g.stroke();
    g.restore();
    this.axes(g, {});
    g.textAlign = 'center';
    g.fillStyle = '#a8977f';
    g.fillText('the arrow is the probe’s velocity: its length is the speed', l + W / 2, t + H + 18);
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
      g.lineWidth = 1.4;
      g.beginPath();
      g.arc(cx, cy, f.radius * s, 0, 7);
      g.stroke();
    }

    const c = o.circle;
    const [cx, cy] = this.px(c.cx, c.cy);
    g.beginPath();
    g.arc(cx, cy, c.radius * s, 0, 7);
    g.fillStyle = 'rgba(255,197,110,0.07)';
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    g.lineWidth = 1.6;
    g.stroke();
    // the centre, and how far it is from zero
    g.strokeStyle = 'rgba(255,236,205,0.8)';
    g.lineWidth = 1.2;
    g.beginPath();
    g.moveTo(cx - 5, cy);
    g.lineTo(cx + 5, cy);
    g.moveTo(cx, cy - 5);
    g.lineTo(cx, cy + 5);
    g.stroke();
    if (Math.hypot(cx - O[0], cy - O[1]) > 26) this.name(g, 'centre', cx + 9, cy, 'rgba(255,236,205,0.8)', 'left');

    if (o.marks) {
      for (let k = 0; k < o.marks; k++) {
        const [x, y] = this.px(...o.at((2 * Math.PI * k) / o.marks));
        g.fillStyle = '#9fdcff';
        g.beginPath();
        g.arc(x, y, 3.2, 0, 7);
        g.fill();
      }
    }
    if (!o.held) this.trail(g, 60, (i) => (i * 0.05 < o.swept ? o.at(o.th - i * 0.05 * o.dir) : null), '255,214,150');

    // the arrow
    const [x, y] = this.px(o.u, o.v);
    const a = Math.atan2(y - O[1], x - O[0]);
    g.strokeStyle = COLOR;
    g.lineWidth = 2.6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(...O);
    g.lineTo(x - 9 * Math.cos(a), y - 9 * Math.sin(a));
    g.stroke();
    g.fillStyle = COLOR;
    g.beginPath();
    g.arc(...O, 3, 0, 7);
    g.fill();
    this.dot(g, [COLOR]);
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
    g.fillStyle = 'rgba(70,110,150,0.3)';
    g.fill('evenodd');
    g.strokeStyle = 'rgba(140,196,240,0.8)';
    g.setLineDash([5, 4]);
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(O[0], O[1], o.escape * s, 0, 7);
    g.stroke();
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
    g.save();
    g.beginPath();
    g.arc(O[0], O[1], o.escape * s, 0, 7);
    g.clip();
    g.beginPath();
    [...up, ...down.reverse()].forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fillStyle = 'rgba(190,70,40,0.32)';
    g.fill();
    g.strokeStyle = 'rgba(255,140,100,0.85)';
    g.stroke();
    g.restore();
    g.setLineDash([]);
    this.name(g, 'hits Saturn', O[0] + 0.55 * o.escape * s * c, O[1] - 0.55 * o.escape * s * n, 'rgba(255,190,160,0.95)');
    this.name(g, 'too fast: escapes', l + 60, t + H - 12, 'rgba(180,215,245,0.95)');
    g.restore();
  }
}
