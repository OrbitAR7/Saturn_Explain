import { section, TAU } from '../physics/hyperion';
import { css, INK, MapCanvas, ticks, type MapEvents, type Place } from './MapCanvas';
import { REGULAR, SEA } from './spinSeeds';

/** largest spin rate on the map, turns per orbit */
export const P_MAX = 3.75;
const P_MIN = -0.35;

/** Starts for the background and how many dots each gets. */
const SEEDS: [th: number, p: number, color: string, dots: number][] = [...REGULAR.map(([th, p]): [number, number, string, number] => [th, p, INK.curve, 260]), [...SEA, INK.sea, 10000]];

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
        bleed: 6,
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
      g.globalAlpha = d.xy.length > 2000 ? 0.55 : 1;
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
    g.fillStyle = css(INK.bg);
    g.fillRect(l, t, W, H);
    this.painted = SEEDS.map(() => 0);
    this.paintDots(g);
    this.axes(g, {
      x: ticks([-90, -45, 0, 45, 90]),
      y: ticks([0, 1, 2, 3]),
      xName: 'long axis from the Saturn direction (degrees)',
      yName: 'spin rate (turns per orbit)',
    });
  }

  draw(p: { x: number; y: number }, history: { x: number; y: number }[], twin: { x: number; y: number }[] | null, twinColor: string): void {
    this.point = p;
    const g = this.begin();
    if (!g) return;
    const all = (h: { x: number; y: number }[], color: string) => {
      h.forEach((q, k) => {
        const age = h.length - k;
        const [x, y] = this.px(q.x, q.y);
        const r = age < 8 ? 3.4 - 0.2 * age : 1.8;
        g.globalAlpha = Math.max(0.6, 1 - age / 30);
        g.fillStyle = css(INK.bg);
        g.beginPath();
        g.arc(x, y, r + 1, 0, 7);
        g.fill();
        g.fillStyle = color;
        g.beginPath();
        g.arc(x, y, r, 0, 7);
        g.fill();
        // names may cover old dots, but not the latest ones
        if (age < 8) this.avoid(x - r, y, x + r, y);
      });
      g.globalAlpha = 1;
    };
    if (twin) all(twin, twinColor);
    all(history, INK.dot);
    this.dot(g);
    const at = (...q: [number, number][]): Place[] => q.map(([th, rate]) => this.px(th, rate));
    this.tag(g, 'once per orbit', at([0, 0.2], [0, 1.08], [40, 0.6], [-40, 0.6]));
    this.tag(g, 'twice per orbit', at([0, 1.98], [42, 2.0], [-42, 2.0]));
    this.tag(g, 'chaotic sea', at([-58, 1.45], [58, 1.45], [-30, 1.4], [30, 1.4], [0, 1.5]));
    g.restore();
  }
}

/** The long axis has no front or back: fold its angle (rad) into -90 to 90 degrees. */
export const fold = (th: number) => {
  const d = (th * 180) / Math.PI;
  return d - 180 * Math.round(d / 180);
};

const out = new Float64Array(2);
