import { curveThrough, level as levelOf, type Curve } from '../physics/coorbital';
import { CREAM, line, MapCanvas, mix, ramp, type MapEvents, type RGB } from './MapCanvas';

const TAU = 2 * Math.PI;
/** half-height of the map, km */
export const DA_MAX = 90;
/** closest the point may be dragged to a collision, rad */
const PHI_EDGE = (4 * Math.PI) / 180;

const HORSE: RGB[] = [
  [214, 200, 172],
  [186, 163, 132],
  [146, 124, 104],
  [104, 91, 83],
  [68, 64, 62],
  [48, 47, 47],
];
const TADPOLE: RGB[] = [
  [172, 189, 188],
  [122, 146, 152],
  [86, 107, 115],
  [64, 78, 85],
];

/** The co-orbital map: longitude gap across, orbit difference up, coloured by the averaged Hamiltonian. */
export class PhaseMap extends MapCanvas {
  level: Curve | null = null;

  constructor(
    private readonly colors: { janus: string; epimetheus: string },
    on: MapEvents,
    footer: HTMLElement,
  ) {
    super(
      {
        title: 'Every orbit pair, on one map',
        tag: 'The curves are the averaged Hamiltonian. The point and its trail come from the full equations, running in your browser.',
        region: 'Hamiltonian map',
        aria: 'Map of the two moons’ orbits. Drag the point, or use the arrow keys, to try another pair of orbits.',
        x: [0, TAU],
        y: [-DA_MAX, DA_MAX],
        step: [(3 * Math.PI) / 180, 3],
        bleed: 8,
      },
      on,
      footer,
    );
  }

  protected override clamp(phi: number, da: number): [number, number] {
    return [Math.max(PHI_EDGE, Math.min(TAU - PHI_EDGE, phi)), Math.max(-DA_MAX + 4, Math.min(DA_MAX - 4, da))];
  }

  setCurve(phi: number, da: number): void {
    this.level = curveThrough(phi, da);
  }

  protected paint(g: CanvasRenderingContext2D): void {
    const d = this.dpr;
    // s = 0 at the tadpole centres, 1 on the separatrix, about 5.6 at the top
    this.raster(
      g,
      (phi, da) => Math.sqrt(Math.max(0, levelOf(phi, da) - 0.5)),
      (s, slope) => {
        const c = s < 1 ? ramp(TADPOLE, 0.08 + 0.92 * s ** 0.8) : ramp(HORSE, ((s - 1) / 4.9) ** 0.72);
        // level curves: every 0.25 inside the tadpoles, every 0.5 outside
        const gap = s < 1 ? 0.25 : 0.5;
        const a = 0.3 * line(Math.abs(s - gap * Math.round(s / gap)) / slope, 0.5 * d) * Math.min(1, (0.25 * gap) / slope / 1.5);
        const b = s > 2 ? 0 : 0.95 * line(Math.abs(s - 1) / slope, 0.8 * d);
        return mix(mix([c[0] * 0.8, c[1] * 0.8, c[2] * 0.8], [255, 255, 255], a), CREAM, b);
      },
    );
    this.axes(g, {
      x: [0, 60, 120, 180, 240, 300, 360].map((v) => [(v / 360) * TAU, `${v}°`]),
      y: [-60, -30, 0, 30, 60].map((v) => [v, v > 0 ? `+${v}` : `${v}`.replace('-', '−')]),
      xName: 'how far Janus is ahead of Epimetheus',
      yName: 'Janus’s orbit is wider by (km)',
    });
    this.name(g, 'tadpole', ...this.px(TAU / 6, -24));
    this.name(g, 'tadpole', ...this.px((5 * TAU) / 6, -24));
    this.name(g, 'horseshoe: the moons swap', ...this.px(TAU / 2, 35));
  }

  draw(state: { phi: number; da: number }, trail: (back: number) => { phi: number; da: number } | null, held: boolean): void {
    this.point = { x: state.phi, y: state.da };
    const g = this.begin();
    if (!g) return;
    const c = this.level;
    if (c) this.track(g, c.phi.length, (i) => [c.phi[i]!, c.da[i]!]);
    // the full run's own path behind the point
    if (!held)
      this.trail(g, 90, (i) => {
        const q = trail(i * 5);
        return q && [q.phi, q.da];
      });
    this.dot(g, [this.colors.janus, this.colors.epimetheus]);
    g.restore();
  }
}
