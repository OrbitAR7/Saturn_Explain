import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { DEG } from '../chapters/base';
import { roundTrip } from '../physics/kepler';
import { roundSpeed } from '../physics/launch';
import { ROUND_MOONS } from '../physics/moons';
import { DAY } from '../physics/saturn';
import { FatLine } from '../scene/lines';
import { Ribbon } from '../scene/ribbon';
import { KM, makeMoon } from '../scene/saturnBody';
import { h, setText } from '../ui/dom';
import { num } from '../ui/format';
import { segmented, type Binding } from '../ui/widgets';
import { GM, MOON_SOURCE, para, PATH, PROBE, SATURN_SOURCE, speedText, Step, table } from './step';

type Name = keyof typeof ROUND_MOONS;
const BIGGER = 15;
const N = 181;
const TRAIL = 80;
const COLORS = [PROBE, '#9fc0d3'] as const;
/** the starting line's direction */
const LINE = -35 * DEG;

class Race extends Step {
  id = 'race';
  title = 'Closer in is faster';
  body = [
    'Enceladus and Dione are two of Saturn’s moons, on orbits that are almost circles. Start them side by side and they do not stay together.',
    'Enceladus is closer in. Saturn pulls harder there, so it has to move faster to keep missing, and its way round is shorter too. It goes round twice while Dione goes round once.',
    'It always works like this: <b>the smaller the orbit, the shorter the trip</b>.',
  ];
  action = '<b>Start the race again</b> and count the laps. How many has Enceladus done when Dione finishes its first?';
  lead = 'That is size and shape. What else is there to know about an orbit?';
  pace = 0.27;
  limits = 'The moons start side by side here; on a real day they are somewhere else on their orbits. Both orbits are drawn as circles (their eccentricities are 0.005 and 0.002) and the moons’ pull on each other is left out.';
  sources = [MOON_SOURCE, SATURN_SOURCE];

  private outer: Name = 'Dione';
  private readonly racers = [0, 1].map((i) => ({ i, mesh: makeMoon([1, 1, 1], 17 + 6 * i, COLORS[i]!), label: null as HTMLElement | null }));
  private lines: { ring: FatLine; trail: Ribbon }[] = [];
  private start!: FatLine;
  private from = 0;
  private readonly buf = new Float32Array(3 * N);

  private name(i: number): Name {
    return i ? this.outer : 'Enceladus';
  }

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 90, far: 4200 });
    this.start = add(new FatLine(2, { color: '#d8d2c4', width: 1.3, dashed: true, dashSize: 7, gapSize: 6 }));
    this.lines = COLORS.map((c) => ({ ring: add(new FatLine(N, { color: new THREE.Color(PATH).lerp(new THREE.Color(c), 0.3), width: 1.2, opacity: 0.5 })), trail: add(new Ribbon(TRAIL, 1)) }));
    for (const l of this.lines) l.ring.object.renderOrder = l.trail.object.renderOrder = 3;
    for (const r of this.racers) {
      add(r.mesh);
      r.label = app.scene.labels.add('', () => r.mesh.position, r.i ? 'epimetheus' : 'probe', { place: 'above', radius: () => r.mesh.scale.x * KM });
    }
    app.scene.labels.add('starting line', () => lineEnd, 'small', { around: () => ({ middle: ZERO, radius: 0 }) });
    this.note(`Orbits and Saturn are to scale. The two moons are drawn ${BIGGER} times too large.`);
  }

  protected open(): void {
    this.outer = 'Dione';
    this.line();
  }

  private line(): void {
    this.from = this.app!.day;
    this.lines.forEach((l, i) => {
      const m = ROUND_MOONS[this.name(i)];
      for (let k = 0; k < N; k++) put(m.a, (2 * Math.PI * k) / (N - 1), tmp).toArray(this.buf, 3 * k);
      l.ring.set(this.buf, N);
      this.racers[i]!.mesh.scale.setScalar(m.radius * BIGGER);
    });
    put(1.12 * ROUND_MOONS[this.outer].a, LINE, lineEnd);
    put(1.5e5, LINE, tmp).toArray(this.buf, 0);
    lineEnd.toArray(this.buf, 3);
    this.start.set(this.buf, 2);
    this.play();
  }

  protected frameView(duration = 1.8): void {
    const a = ROUND_MOONS[this.outer].a * KM;
    this.flyTo(0, 52 * DEG, this.fitBox(1.2 * a, 1.08 * a), undefined, duration);
  }

  /** Laps done so far. */
  private laps(i: number): number {
    return ((this.app!.day - this.from) * DAY) / roundTrip(GM, ROUND_MOONS[this.name(i)].a);
  }

  protected update(): void {
    for (const r of this.racers) {
      const m = ROUND_MOONS[this.name(r.i)];
      const laps = this.laps(r.i);
      const th = LINE + 2 * Math.PI * laps;
      put(m.a, th, r.mesh.position);
      const whole = Math.floor(laps);
      if (r.label) setText(r.label, `${this.name(r.i)}: ${whole} ${whole === 1 ? 'lap' : 'laps'}`);
      const n = Math.min(TRAIL, 2 + Math.floor((2 * Math.PI * laps) / 0.016));
      for (let k = 0; k < n; k++) put(m.a, th - 0.016 * k, tmp).toArray(this.buf, 3 * k);
      const f = (k: number) => 1 - k / Math.max(1, n - 1);
      this.lines[r.i]!.trail.set(this.buf, n, tint.set(COLORS[r.i]!), (k) => 0.8 + 2.4 * f(k), (k) => 0.9 * f(k) ** 1.2);
    }
  }

  override controls(): HTMLElement[] {
    return [h('button', { type: 'button', class: 'btn do', onclick: () => (this.line(), this.app!.notify()) }, 'Start the race again')];
  }

  override readout(): ReadoutRow[] {
    return [0, 1].flatMap((i) => {
      const m = ROUND_MOONS[this.name(i)];
      return [
        { label: `${this.name(i)}: speed`, value: speedText(roundSpeed(m.a)), color: COLORS[i]! },
        { label: `${this.name(i)}: one trip round`, value: `${num(roundTrip(GM, m.a) / 3600)} hours`, color: COLORS[i]! },
      ];
    });
  }

  protected more(_app: App, b: Binding[]): HTMLElement[] {
    return [
      para('This is Kepler’s third law. For an oval orbit, a is the average of the closest and farthest distance, so all orbits of one size take the same time, whatever their shape.'),
      para('T = 2π √(a³/GM) &nbsp; speed on a circle: √(GM/a)', 'formula'),
      table(
        ['Moon', 'Distance', 'From the law', 'Measured'],
        Object.entries(ROUND_MOONS).map(([name, m]) => [name, `${num(m.a)} km`, `${num(roundTrip(GM, m.a) / DAY, 3)} d`, `${num(m.period, 3)} d`]),
      ),
      para('The law comes out up to 0.5% too long close in. There Saturn’s flattening makes it pull a little harder than a point would, and that quickens the inner moons.'),
      segmented<Name>(
        'Race Enceladus against',
        (['Tethys', 'Dione', 'Rhea'] as const).map((n) => [n, n]),
        () => this.outer,
        (n) => {
          this.outer = n;
          this.line();
          this.frameView();
          this.app!.notify();
        },
        b,
      ),
    ];
  }

  describe(): string {
    return `Two moons racing round Saturn. ${this.name(0)}, closer in, has done ${num(this.laps(0), 1)} laps and ${this.name(1)}, farther out, ${num(this.laps(1), 1)}.`;
  }
}

const put = (a: number, th: number, out: THREE.Vector3) => out.set(a * KM * Math.cos(th), 0, -a * KM * Math.sin(th));
const lineEnd = new THREE.Vector3();
const ZERO = new THREE.Vector3();
const tmp = new THREE.Vector3();
const tint = new THREE.Color();

export const raceStep = () => new Race();
