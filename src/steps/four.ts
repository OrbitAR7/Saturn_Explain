import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { DEG } from '../chapters/base';
import { planeAxes, radiusAnomaly, roundTrip } from '../physics/kepler';
import { DAY } from '../physics/saturn';
import { FatLine } from '../scene/lines';
import { marker } from '../scene/markers';
import { Ribbon } from '../scene/ribbon';
import { KM } from '../scene/saturnBody';
import { setText } from '../ui/dom';
import { num } from '../ui/format';
import { segmented, slider, type Binding } from '../ui/widgets';
import { arrow, farKm, GM, para, PATH, PROBE, SATURN_SOURCE, SIZE, SIZE_SOURCE, Step } from './step';

const N = 361;
const TRAIL = 110;
type Key = 'size' | 'shape' | 'tilt' | 'direction';
const NAMES: Record<Key, string> = { size: 'Size', shape: 'Shape', tilt: 'Tilt', direction: 'Direction' };
const KEYS = Object.keys(NAMES) as Key[];
const MARK = '#e8e4da';
/** which way the orbit is tilted: its high side is to the right in the usual view */
const NODE = -65 * DEG;

class Four extends Step {
  id = 'four';
  title = 'Four things describe an orbit';
  body = [
    'You have seen its <b>size</b> and its <b>shape</b>. It also has a <b>tilt</b>, measured against the rings, and a <b>direction</b>, which way its long end points.',
    'If only Saturn pulls on the probe, and Saturn is a perfect ball, none of the four ever changes. The probe flies the same path for ever.',
    'So when an orbit does change, something else must be at work.',
  ];
  action = '<b>Pick one of the four</b> and move its slider. Then let go and watch a few rounds: the orbit stays exactly as you left it.';
  lead = 'To catch an orbit changing, it helps to have a picture that shows it at a glance.';
  pace = 0.3;
  limits = 'Saturn pulls as a single point and nothing else pulls. The real Saturn bulges at its equator, and it is not alone; later steps put those back one at a time. The rings do not stop the probe.';
  sources = [SATURN_SOURCE, SIZE_SOURCE];

  private key: Key = 'tilt';
  private value: Record<Key, number> = { size: SIZE, shape: 0.55, tilt: 35, direction: 60 };
  /** mean anomaly */
  private M = 0;
  private lastDay = 0;
  private lines!: { path: FatLine; flat: FatLine; aid: FatLine; arc: FatLine; trail: Ribbon };
  private label: HTMLElement | null = null;
  private readonly aidAt = new THREE.Vector3();
  private readonly probe = marker(PROBE, 0.04, 1);
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Vector3();
  private readonly buf = new Float32Array(3 * N);

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 90, far: 6500 });
    this.lines = {
      flat: add(new FatLine(N, { color: '#7c7a75', width: 1, dashed: true, dashSize: 9, gapSize: 9 })),
      path: add(new FatLine(N, { color: PATH, width: 1.8, opacity: 0.85 })),
      aid: add(new FatLine(6, { color: MARK, width: 1.8 })),
      arc: add(new FatLine(61, { color: MARK, width: 1.8 })),
      trail: add(new Ribbon(TRAIL, 1)),
    };
    for (const l of Object.values(this.lines)) l.object.renderOrder = 3;
    add(this.probe);
    app.scene.labels.add('probe', () => this.probe.position, 'probe', { place: 'above', radius: () => 9 });
    this.label = app.scene.labels.add('', () => this.aidAt, '', { around: () => ({ middle: ZERO, radius: 0 }) });
    app.scene.labels.add('level with the rings', () => flatEnd, 'small', { place: 'below' });
    this.note('True sizes and distances. The dashed circle lies level with the rings.');
  }

  protected open(app: App): void {
    this.key = 'tilt';
    this.value = { size: SIZE, shape: 0.55, tilt: 35, direction: 60 };
    this.M = 1;
    this.lastDay = app.day;
    this.shape();
  }

  /** Works out the orbit's plane and draws its path. */
  private shape(): void {
    const { tilt, direction } = this.value;
    const ax = planeAxes(tilt * DEG, direction * DEG, NODE);
    this.p.set(ax.p[0], ax.p[2], -ax.p[1]);
    this.q.set(ax.q[0], ax.q[2], -ax.q[1]);
    for (let i = 0; i < N; i++) this.spot((2 * Math.PI * i) / (N - 1), tmp).toArray(this.buf, 3 * i);
    this.lines.path.set(this.buf, N);
    const flat = 1.165 * SIZE * KM;
    for (let i = 0; i < N; i++) tmp.set(flat * Math.cos((i * 2 * Math.PI) / (N - 1)), 0, flat * Math.sin((i * 2 * Math.PI) / (N - 1))).toArray(this.buf, 3 * i);
    this.lines.flat.set(this.buf, N);
    flatEnd.set(flat * Math.cos(1.9), 0, flat * Math.sin(1.9));
    this.aids();
  }

  private spot(f: number, out: THREE.Vector3): THREE.Vector3 {
    const { size, shape } = this.value;
    const r = ((size * (1 - shape * shape)) / (1 + shape * Math.cos(f))) * KM;
    return out.copy(this.p).multiplyScalar(r * Math.cos(f)).addScaledVector(this.q, r * Math.sin(f));
  }

  /** A line or an arc that shows the chosen one of the four. */
  private aids(): void {
    const { size, shape, tilt, direction } = this.value;
    const { aid, arc } = this.lines;
    const normal = tmp2.crossVectors(this.p, this.q).clone();
    const far = this.spot(Math.PI, new THREE.Vector3());
    const near = this.spot(0, new THREE.Vector3());
    let [n, m] = [0, 0];
    if (this.key === 'size') {
      near.toArray(this.buf, 0);
      far.toArray(this.buf, 3);
      n = 2;
      this.aidAt.copy(far);
    } else if (this.key === 'shape') {
      // its narrowest width across the middle, against its length
      const mid = near.clone().add(far).multiplyScalar(0.5);
      const b = size * Math.sqrt(1 - shape * shape) * KM;
      mid.clone().addScaledVector(this.q, -b).toArray(this.buf, 0);
      mid.clone().addScaledVector(this.q, b).toArray(this.buf, 3);
      n = 2;
      this.aidAt.copy(mid).addScaledVector(this.q, b);
    } else if (this.key === 'direction') {
      n = arrow(ZERO, far, normal, 26, this.buf);
      this.aidAt.copy(far);
    }
    aid.set(this.buf, n);
    if (this.key === 'tilt') {
      // from level up to the orbit's plane, at right angles to where the two cross
      const r = 0.8 * size * KM;
      const up = (a: number, k: number) => tmp.set(r * k * Math.cos(a) * Math.cos(NODE + Math.PI / 2), r * k * Math.sin(a), -r * k * Math.cos(a) * Math.sin(NODE + Math.PI / 2));
      up(0, 1.12).toArray(this.buf, 0);
      ZERO.toArray(this.buf, 3);
      up(tilt * DEG, 1.12).toArray(this.buf, 6);
      aid.set(this.buf, 3);
      m = 61;
      for (let i = 0; i < m; i++) {
        const a = (tilt * DEG * i) / (m - 1);
        up(a, 1).toArray(this.buf, 3 * i);
      }
      this.aidAt.copy(up(tilt * DEG * 0.5, 1));
    }
    arc.set(this.buf, m);
    if (this.label) setText(this.label, { size: 'size: how long it is', shape: 'shape: how wide for its length', tilt: `tilt ${num(tilt)}°`, direction: `direction ${num(direction)}°` }[this.key]);
  }

  protected frameView(duration = 1.8): void {
    // one view for every setting, so that a change of size looks like one
    const reach = 745;
    this.flyTo(0, 27 * DEG, this.fitBox(reach, 0.86 * reach), undefined, duration);
  }

  protected update(app: App): void {
    const rate = (2 * Math.PI * DAY) / roundTrip(GM, this.value.size);
    this.M += (app.day - this.lastDay) * rate;
    this.lastDay = app.day;
    const at = (M: number, out: THREE.Vector3) => this.spot(radiusAnomaly(M, this.value.shape).f, out);
    at(this.M, this.probe.position);
    for (let i = 0; i < TRAIL; i++) at(this.M - (0.9 * i) / (TRAIL - 1), tmp).toArray(this.buf, 3 * i);
    const k = (i: number) => 1 - i / (TRAIL - 1);
    this.lines.trail.set(this.buf, TRAIL, tint.set(PROBE), (i) => 1 + 3 * k(i), (i) => k(i) ** 1.3, { up: tmp2.crossVectors(this.p, this.q) });
  }

  override controls(_app: App, b: Binding[]): HTMLElement[] {
    const pick = segmented<Key>('What to change', KEYS.map((k) => [k, NAMES[k]]), () => this.key, (k) => {
      this.key = k;
      this.aids();
      this.app!.notify();
    }, b);
    const one = (k: Key, label: string, min: number, max: number, step: number, f: (v: number) => string, hint?: string) => {
      const { root } = slider(label, min, max, step, () => this.value[k], (v) => {
        this.value[k] = v;
        this.shape();
        this.app!.notify();
      }, f, b, hint);
      b.push(() => (root.hidden = this.key !== k));
      return root;
    };
    return [
      pick,
      one('size', 'Size: half the orbit’s length', 250000, 480000, 1000, farKm),
      one('shape', 'Shape: eccentricity', 0, 0.7, 0.01, (v) => num(v, 2)),
      one('tilt', 'Tilt against the rings', 0, 90, 1, (v) => `${num(v)}°`),
      one('direction', 'Direction of the long end', 0, 360, 1, (v) => `${num(v)}°`, 'Counted along the orbit, from where it dips below the level of the rings.'),
    ];
  }

  override readout(): ReadoutRow[] {
    const v = this.value;
    return [
      { label: 'Size: half the orbit’s length', value: farKm(v.size) },
      { label: 'Shape (eccentricity)', value: num(v.shape, 2) },
      { label: 'Tilt', value: `${num(v.tilt)}°` },
      { label: 'Direction, from the level of the rings', value: `${num(v.direction)}°` },
    ];
  }

  protected more(): HTMLElement[] {
    return [
      para('The usual names are semi-major axis a, eccentricity e, inclination i and argument of periapsis ω. The direction is measured along the orbit, from where it crosses the ring plane going up to its closest point; the long end is opposite.'),
      para('A full set has six numbers. The fifth, the longitude of the node Ω, says which way the plane is tilted. The sixth says where on the orbit the probe is now, and it is the only one that moves here.'),
      para('One round takes T = 2π √(a³/GM), so only the size changes how long it takes.', 'formula'),
      para('The first five stay fixed because the pull of a point falls exactly with the square of the distance. That fixes the orbit’s energy, its angular momentum and the eccentricity vector, which points at the closest point.'),
    ];
  }

  describe(): string {
    const v = this.value;
    return `A probe on an orbit around Saturn with a size of ${farKm(v.size)}, eccentricity ${num(v.shape, 2)}, a tilt of ${num(v.tilt)} degrees against the rings and a direction of ${num(v.direction)} degrees. It repeats the same path every round.`;
  }
}

const ZERO = new THREE.Vector3();
const flatEnd = new THREE.Vector3();
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tint = new THREE.Color();

export const fourStep = () => new Four();
