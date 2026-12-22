import { h, setText } from '../ui/dom';
import { curveThrough, level, type Curve } from '../physics/coorbital';

const TAU = 2 * Math.PI;
/** half-height of the map, km */
export const DA_MAX = 90;
/** closest the point may be dragged to a collision, rad */
const PHI_EDGE = (4 * Math.PI) / 180;

const PAD = { l: 44, r: 12, t: 10, b: 34 };

type RGB = [number, number, number];
const HORSE: RGB[] = [
  [255, 214, 140],
  [233, 158, 82],
  [170, 86, 58],
  [92, 42, 44],
  [38, 21, 28],
  [16, 11, 15],
];
const TADPOLE: RGB[] = [
  [150, 214, 214],
  [66, 138, 148],
  [28, 74, 88],
  [20, 40, 52],
];

function ramp(stops: RGB[], t: number): RGB {
  const x = Math.max(0, Math.min(0.99999, t)) * (stops.length - 1);
  const i = Math.floor(x);
  const f = x - i;
  const a = stops[i]!;
  const b = stops[i + 1]!;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/**
 * The co-orbital map: longitude gap across, orbit difference up. The background is the
 * averaged Hamiltonian with its level curves, drawn once per size. The moving point, its
 * trail and its curve are drawn every frame on a second canvas.
 */
export class PhaseMap {
  readonly root: HTMLElement;
  readonly caption = h('p', { class: 'map-caption' });
  private readonly back = h('canvas', { class: 'map-canvas', 'aria-hidden': 'true' });
  private readonly front = h('canvas', {
    class: 'map-canvas map-front',
    tabindex: 0,
    role: 'application',
    'aria-label': 'Map of the two moons’ orbits. Drag the point, or use the arrow keys, to try another pair of orbits.',
  });
  private readonly box = h('div', { class: 'map-box' }, this.back, this.front);
  private readonly title = h('span', { class: 'map-title' }, 'Every orbit pair, on one map');
  private w = 0;
  private hgt = 0;
  private dpr = 1;
  private dragging = false;
  private hover = false;
  private pulseAt = -1e9;
  curve: Curve | null = null;
  private point = { phi: Math.PI, da: 0 };

  constructor(
    private readonly colors: { janus: string; epimetheus: string },
    private readonly on: { drag: (phi: number, da: number) => void; drop: () => void },
    footer: HTMLElement,
  ) {
    const tag = h('span', { class: 'tag live', title: 'The curves are the averaged Hamiltonian. The point and its trail come from the full equations, running in your browser.', tabindex: 0 }, 'LIVE');
    this.root = h('section', { class: 'map-panel', 'aria-label': 'Hamiltonian map' }, h('header', { class: 'map-head' }, this.title, tag), this.box, this.caption, footer);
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
      const [x, y] = this.px(this.point.phi, this.point.da);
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
      const k = { ArrowLeft: [-3, 0], ArrowRight: [3, 0], ArrowUp: [0, 3], ArrowDown: [0, -3] }[e.key];
      if (!k) return;
      e.preventDefault();
      e.stopPropagation();
      this.move(this.point.phi + (k[0]! * Math.PI) / 180, this.point.da + k[1]!);
      this.on.drop();
    });
    new ResizeObserver(() => this.resize()).observe(this.box);
    // canvas text needs the web fonts to be in
    void Promise.all(['500 11px "IBM Plex Mono"', '500 11px "IBM Plex Sans"', '11px "IBM Plex Sans"'].map((f) => document.fonts.load(f))).then(() => this.w && this.paintBack());
  }

  private fromEvent(e: PointerEvent): void {
    const r = this.front.getBoundingClientRect();
    const u = (e.clientX - r.left - PAD.l) / (this.w - PAD.l - PAD.r);
    const v = (e.clientY - r.top - PAD.t) / (this.hgt - PAD.t - PAD.b);
    this.move(u * TAU, DA_MAX * (1 - 2 * v));
  }

  private move(phi: number, da: number): void {
    phi = Math.max(PHI_EDGE, Math.min(TAU - PHI_EDGE, phi));
    da = Math.max(-DA_MAX + 4, Math.min(DA_MAX - 4, da));
    this.on.drag(phi, da);
  }

  /** Marks a swap on the map. */
  pulse(): void {
    this.pulseAt = performance.now();
  }

  setCurve(phi: number, da: number): void {
    this.curve = curveThrough(phi, da);
  }

  setCaption(text: string): void {
    setText(this.caption, text);
  }

  private px(phi: number, da: number): [number, number] {
    return [PAD.l + (phi / TAU) * (this.w - PAD.l - PAD.r), PAD.t + (0.5 - da / (2 * DA_MAX)) * (this.hgt - PAD.t - PAD.b)];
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
    this.paintBack();
  }

  private paintBack(): void {
    const g = this.back.getContext('2d')!;
    const d = this.dpr;
    const x0 = Math.round(PAD.l * d);
    const y0 = Math.round(PAD.t * d);
    const W = Math.round((this.w - PAD.l - PAD.r) * d);
    const H = Math.round((this.hgt - PAD.t - PAD.b) * d);
    if (W < 8 || H < 8) return;
    const img = g.createImageData(W, H);
    // s = 0 at the tadpole centres, 1 on the separatrix, about 5.6 at the top
    const field = new Float32Array((W + 1) * (H + 1));
    for (let j = 0; j <= H; j++)
      for (let i = 0; i <= W; i++) field[j * (W + 1) + i] = Math.sqrt(Math.max(0, level(((i + 0.5) / W) * TAU, DA_MAX * (1 - (2 * (j + 0.5)) / H)) - 0.5));
    const line = (dist: number, width: number) => Math.max(0, Math.min(1, width + 0.5 - dist));
    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        const k = j * (W + 1) + i;
        const s = field[k]!;
        const grad = Math.hypot(field[k + 1]! - s, field[k + W + 1]! - s) + 1e-9;
        const c = s < 1 ? ramp(TADPOLE, 0.08 + 0.92 * s ** 0.8) : ramp(HORSE, ((s - 1) / 4.9) ** 0.72);
        // level curves: every 0.25 inside the tadpoles, every 0.5 outside
        const gapS = s < 1 ? 0.25 : 0.5;
        const near = Math.abs(s - gapS * Math.round(s / gapS)) / grad;
        const a = 0.3 * line(near, 0.5 * d) * Math.min(1, (0.25 * gapS) / grad / 1.5);
        const b = s > 2 ? 0 : 0.95 * line(Math.abs(s - 1) / grad, 0.8 * d);
        const o = 4 * (j * W + i);
        const dim = 0.66;
        for (let q = 0; q < 3; q++) {
          let v = c[q]! * dim;
          v += (255 - v) * a;
          v += ([255, 240, 214][q]! - v) * b;
          img.data[o + q] = v;
        }
        img.data[o + 3] = 255;
      }
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.back.width, this.back.height);
    g.putImageData(img, x0, y0);
    g.setTransform(d, 0, 0, d, 0, 0);
    // axes
    g.font = '500 10.5px "IBM Plex Mono", monospace';
    g.fillStyle = '#a8977f';
    g.textAlign = 'center';
    for (const deg of [0, 60, 120, 180, 240, 300, 360]) {
      const [x] = this.px((deg / 360) * TAU, 0);
      g.fillText(`${deg}°`, Math.max(PAD.l + 6, Math.min(this.w - PAD.r - 10, x)), this.hgt - PAD.b + 14);
    }
    g.textAlign = 'right';
    for (const km of [-60, -30, 0, 30, 60]) {
      const [, y] = this.px(0, km);
      g.fillText(km > 0 ? `+${km}` : `${km}`.replace('-', '−'), PAD.l - 6, y + 3.5);
    }
    g.font = '11px "IBM Plex Sans", sans-serif';
    g.textAlign = 'center';
    g.fillText('how far Janus is ahead of Epimetheus', PAD.l + (this.w - PAD.l - PAD.r) / 2, this.hgt - 5);
    g.save();
    g.translate(10, PAD.t + (this.hgt - PAD.t - PAD.b) / 2);
    g.rotate(-Math.PI / 2);
    g.fillText('Janus’s orbit is wider by (km)', 0, 0);
    g.restore();
    // region names
    g.font = '500 11px "IBM Plex Sans", sans-serif';
    const name = (t: string, deg: number, km: number, color: string) => {
      const [x, y] = this.px((deg / 360) * TAU, km);
      g.fillStyle = color;
      g.fillText(t, x, y + 4);
    };
    name('tadpole', 60, -24, 'rgba(255,246,228,0.95)');
    name('tadpole', 300, -24, 'rgba(255,246,228,0.95)');
    name('horseshoe: the moons swap', 180, 35, 'rgba(255,246,228,0.95)');
  }

  draw(state: { phi: number; da: number }, trail: (back: number) => { phi: number; da: number } | null, held: boolean): void {
    this.point = state;
    if (!this.w) return;
    const g = this.front.getContext('2d')!;
    const d = this.dpr;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, this.w, this.hgt);
    g.save();
    g.beginPath();
    g.rect(PAD.l - 8, PAD.t, this.w - PAD.l - PAD.r + 16, this.hgt - PAD.t - PAD.b);
    g.clip();
    const c = this.curve;
    if (c) {
      g.beginPath();
      for (let i = 0; i < c.phi.length; i++) {
        const [x, y] = this.px(c.phi[i]!, c.da[i]!);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.closePath();
      g.lineJoin = 'round';
      g.strokeStyle = 'rgba(0,0,0,0.55)';
      g.lineWidth = 4.5;
      g.stroke();
      g.strokeStyle = 'rgba(255,255,255,0.8)';
      g.lineWidth = 1.5;
      g.stroke();
    }
    if (!held) {
      // the full run's own path behind the point
      let prev = this.px(state.phi, state.da);
      g.lineCap = 'round';
      const N = 90;
      for (let i = 1; i <= N; i++) {
        const q = trail(i * 5);
        if (!q) break;
        const p = this.px(q.phi, q.da);
        g.strokeStyle = `rgba(255,255,255,${(0.95 * (1 - i / N) ** 1.4).toFixed(3)})`;
        g.lineWidth = 4.5 * (1 - i / N) + 0.6;
        g.beginPath();
        g.moveTo(...prev);
        g.lineTo(...p);
        g.stroke();
        prev = p;
      }
    }
    const [x, y] = this.px(state.phi, state.da);
    const age = (performance.now() - this.pulseAt) / 1100;
    if (age < 1) {
      g.strokeStyle = `rgba(255,255,255,${1 - age})`;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y, 9 + 46 * age, 0, 7);
      g.stroke();
    }
    const glow = g.createRadialGradient(x, y, 0, x, y, 24);
    glow.addColorStop(0, 'rgba(255,255,255,0.65)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = glow;
    g.fillRect(x - 24, y - 24, 48, 48);
    // the point: one half for each moon
    const r = this.dragging || this.hover ? 9 : 7.5;
    for (const [a, color] of [[0, this.colors.janus], [Math.PI, this.colors.epimetheus]] as const) {
      g.fillStyle = color;
      g.beginPath();
      g.arc(x, y, r, a - Math.PI / 2, a + Math.PI / 2);
      g.fill();
    }
    g.strokeStyle = 'white';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.stroke();
    if (document.activeElement === this.front && this.front.matches(':focus-visible')) {
      g.strokeStyle = '#ffd9a0';
      g.beginPath();
      g.arc(x, y, r + 5, 0, 7);
      g.stroke();
    }
    g.restore();
  }

  get kind(): string {
    return this.curve ? this.curve.kind : '';
  }
}
