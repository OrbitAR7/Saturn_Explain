import { curveThrough, level as levelOf, type Curve } from '../physics/coorbital';
import { INK, line, MapCanvas, mix, ticks, type MapEvents } from './MapCanvas';

const TAU = 2 * Math.PI;
/** half-height of the map, km */
export const DA_MAX = 90;
/** closest the point may be dragged to a collision, rad */
const PHI_EDGE = (4 * Math.PI) / 180;

/** The co-orbital map: longitude gap across, orbit difference up, with level curves of the averaged Hamiltonian. */
export class PhaseMap extends MapCanvas {
  level: Curve | null = null;

  constructor(on: MapEvents, footer: HTMLElement) {
    super(
      {
        title: 'Every orbit pair, on one map',
        tag: 'The curves are the averaged Hamiltonian. The point and its trail come from the full equations, running in your browser.',
        region: 'Hamiltonian map',
        aria: 'Map of the two moons’ orbits: how far Janus is ahead across, how much wider its orbit is up. Drag the point, or use the arrow keys, to try another pair of orbits.',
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
        // level curves: every 0.25 inside the tadpoles, every 0.5 outside
        const gap = s < 1 ? 0.25 : 0.5;
        const a = line(Math.abs(s - gap * Math.round(s / gap)) / slope, 0.5 * d) * Math.min(1, (0.25 * gap) / slope / 1.5);
        const b = s > 2 ? 0 : line(Math.abs(s - 1) / slope, 0.75 * d);
        return mix(mix(s < 1 ? INK.tint : INK.bg, INK.contour, a), INK.edge, b);
      },
    );
    this.axes(g, {
      x: [0, 60, 120, 180, 240, 300, 360].map((v) => [(v / 360) * TAU, `${v}`]),
      y: ticks([-60, -30, 0, 30, 60], true),
      xName: 'Janus ahead of Epimetheus (degrees)',
      yName: 'orbit size, Janus − Epimetheus (km)',
    });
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
    this.dot(g);
    const at = (deg: number, da: number) => this.px((deg / 360) * TAU, da);
    for (const deg of [60, 300]) this.tags(g, `tadpole ${deg}`, ['tadpole'], [-26, 26, -44, 44].map((da) => [at(deg, da)]));
    this.tag(g, 'horseshoe: the moons swap', [at(180, 35), at(180, -35), at(180, 62), at(180, -62), at(180, 20)]);
    g.restore();
  }
}
