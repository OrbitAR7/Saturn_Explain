import { section, TAU } from '../physics/hyperion';
import { MapCanvas, type MapEvents } from './MapCanvas';

/** largest spin rate on the map, turns per orbit */
export const P_MAX = 3.75;
const P_MIN = -0.35;

/** Starts for the background: long axis at periapsis, spin rate; islands first, then the sea, which is one long run. */
const SEEDS: [th: number, p: number, color: string, dots: number][] = [
  ...[0.1, 0.25, 0.42, 0.55].map((d): [number, number, string, number] => [0, 0.552 + d * 0.5, '#9dbdb4', 260]),
  ...[2.3, 2.36, 2.42, 2.47].map((p): [number, number, string, number] => [0, p, '#cfa878', 260]),
  ...[1.9, 1.93, 1.96].map((p): [number, number, string, number] => [Math.PI / 2, p, '#b2a1b8', 260]),
  ...[2.72, 2.76, 3.16, 3.2, 3.3, 3.42, 3.5, 3.6, 3.68].map((p): [number, number, string, number] => [0, p, '#93a5ba', 260]),
  ...[2.62, 2.9, 3.05].map((p): [number, number, string, number] => [Math.PI / 2, p, '#93a5ba', 260]),
  [Math.PI / 2, 1, '#97907f', 10000],
];

interface Dots {
  xy: Float32Array;
  n: number;
  color: string;
}

/**
 * Hyperion's map: once per orbit, at the closest point to Saturn, which way the long axis points
 * and how fast it turns. The background fills itself in while the page runs.
 */
export class SpinMap extends MapCanvas {
  private readonly dots: Dots[] = SEEDS.map(([, , color, n]) => ({ xy: new Float32Array(2 * n), n: 0, color }));
  private readonly at: [number, number][] = SEEDS.map(([th, p]) => [th, p]);
  private painted = SEEDS.map(() => 0);
  private seed = 0;
  /** true once the background is complete */
  done = false;

  constructor(on: MapEvents, footer: HTMLElement) {
    super(
      {
        title: 'One dot per orbit',
        tag: 'Every dot is computed in your browser: the spin at one closest pass to Saturn.',
        region: 'Map of Hyperion’s spin',
        aria: 'Map of Hyperion’s spin at each closest pass: direction of the long axis across, spin rate up. Click or drag, or use the arrow keys, to start it another way.',
        x: [-90, 90],
        y: [P_MIN, P_MAX],
        step: [3, 0.05],
        bleed: 0,
      },
      on,
      footer,
    );
  }

  /** Works on the background for a few milliseconds. */
  fill(ms: number): void {
    if (this.done) return;
    const end = performance.now() + ms;
    while (performance.now() < end) {
      // round and round the seeds so the whole picture appears together
      let tries = 0;
      while (this.dots[this.seed]!.n * 2 >= this.dots[this.seed]!.xy.length && tries++ < SEEDS.length) this.seed = (this.seed + 1) % SEEDS.length;
      if (tries >= SEEDS.length) {
        this.done = true;
        break;
      }
      const d = this.dots[this.seed]!;
      const s = this.at[this.seed]!;
      for (let k = 0; k < (d.xy.length > 2000 ? 200 : 6) && d.n * 2 < d.xy.length; k++) {
        d.xy[2 * d.n] = fold(s[0]);
        d.xy[2 * d.n + 1] = s[1];
        d.n++;
        section(s[0], s[1], out);
        s[0] = out[0]! % TAU;
        s[1] = out[1]!;
      }
      this.seed = (this.seed + 1) % SEEDS.length;
    }
    const g = this.back.getContext('2d')!;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.paintDots(g);
  }

  private paintDots(g: CanvasRenderingContext2D): void {
    const [l, t, W, H] = this.plot;
    this.dots.forEach((d, i) => {
      g.fillStyle = d.color;
      g.globalAlpha = d.xy.length > 2000 ? 0.62 : 0.85;
      const s = d.xy.length > 2000 ? 1.05 : 1.25;
      for (let k = this.painted[i]!; k < d.n; k++) {
        const [x, y] = this.px(d.xy[2 * k]!, d.xy[2 * k + 1]!);
        if (y > t && y < t + H && x >= l && x <= l + W) g.fillRect(x - s / 2, y - s / 2, s, s);
      }
      this.painted[i] = d.n;
    });
    g.globalAlpha = 1;
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const [l, t, W, H] = this.plot;
    g.fillStyle = '#17191b';
    g.fillRect(l, t, W, H);
    this.painted = SEEDS.map(() => 0);
    this.paintDots(g);
    this.axes(g, {
      x: [
        [-90, '−90°'],
        [-45, '−45°'],
        [0, 'at Saturn'],
        [45, '45°'],
        [90, '90°'],
      ],
      y: [0, 1, 2, 3].map((v) => [v, `${v}`]),
      xName: 'where the long axis points',
      yName: 'turns per orbit',
    });
  }

  draw(p: { x: number; y: number }, history: { x: number; y: number }[], color: string, twin: { x: number; y: number }[] | null): void {
    this.point = p;
    const g = this.begin();
    if (!g) return;
    const all = (h: { x: number; y: number }[], c: string) => {
      h.forEach((q, k) => {
        const age = h.length - k;
        const [x, y] = this.px(q.x, q.y);
        g.globalAlpha = Math.max(0.55, 1 - age / 30);
        g.fillStyle = 'rgba(0,0,0,0.7)';
        const r = age < 8 ? 3.6 - 0.2 * age : 2;
        g.beginPath();
        g.arc(x, y, r + 1.2, 0, 7);
        g.fill();
        g.fillStyle = c;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
      });
      g.globalAlpha = 1;
    };
    if (twin) all(twin, '#94b3c4');
    all(history, '#ffffff');
    const label = (text: string, th: number, rate: number) => {
      const [x, y] = this.px(th, rate);
      g.font = '500 11px "IBM Plex Sans", sans-serif';
      const w = g.measureText(text).width;
      g.fillStyle = 'rgba(23,25,27,0.75)';
      g.fillRect(x - w / 2 - 4, y - 8, w + 8, 16);
      this.name(g, text, x, y);
    };
    label('once per orbit', 0, 0.3);
    label('twice per orbit', 0, 2.12);
    label('chaotic sea', -58, 1.45);
    this.dot(g, [color]);
    g.restore();
  }
}

/** The long axis has no front or back: fold its angle (rad) into -90 to 90 degrees. */
export const fold = (th: number) => {
  const d = (th * 180) / Math.PI;
  return d - 180 * Math.round(d / 180);
};

const out = new Float64Array(2);
