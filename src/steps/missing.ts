import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { DEG } from '../chapters/base';
import { cloudTop, coast, distanceAt, escapeSpeed, fate, impact, missSpeed, roundSpeed, rounds, type Fate } from '../physics/launch';
import { DAY, SATURN } from '../physics/saturn';
import { FatLine } from '../scene/lines';
import { marker } from '../scene/markers';
import { Ribbon } from '../scene/ribbon';
import { KM } from '../scene/saturnBody';
import { num } from '../ui/format';
import { slider, type Binding } from '../ui/widgets';
import { arrow, farKm, para, PATH, PROBE, SATURN_SOURCE, SIZE_SOURCE, speedText, Step, table } from './step';

const START = 3 * SATURN.rEq;
/** the push of the first try, and of the second one if the visitor has not touched the slider */
const FIRST = 8;
const SECOND = 14.5;
const N = 400;
const TRAIL = 140;
/** the drawing ends this far out, km */
const EDGE = 1.5e6;
const LONDON_PARIS = 344;

const SAYS: Record<Fate, string> = { hits: 'it falls into Saturn', oval: 'an oval orbit', circle: 'a round orbit', leaves: 'it leaves for good' };

class Missing extends Step {
  id = 'missing';
  title = 'An orbit is falling and missing';
  body = [
    'Hold a <b>probe</b>, a small spacecraft, high above Saturn and let go: it drops straight in. Now push it sideways as you let go. It still falls, but it also moves along.',
    'With a big enough push, by the time it has fallen as far as Saturn it has already moved past. It misses, swings round and comes back to where it started. That is an orbit.',
  ];
  action = '<b>Push harder:</b> move the slider until the probe misses Saturn. Then look for the push that gives a circle, and the one from which it never comes back.';
  lead = 'Most pushes give an oval. What is it like to ride one?';
  pace = 0.15;
  limits = 'Saturn pulls as a single point, so its flattening counts only for where the cloud tops are. The probe flies over the poles; the rings do not stop it. There is no air to slow it down before it reaches the cloud tops.';
  sources = [SATURN_SOURCE, SIZE_SOURCE];

  private r0 = START;
  private v = FIRST;
  /** still showing the two tries by itself */
  private demo = true;
  private end: { th: number } | null = null;
  /** the clock at the release, and the moment (real time, ms) the flight ended */
  private from = 0;
  private endedAt = 0;
  private framed = 0;
  private changed = 0;
  private lines!: { path: FatLine; push: FatLine; trail: Ribbon };
  private readonly probe = marker(PROBE, 0.04, 1);
  private readonly start = new THREE.Vector3();
  private readonly crash = new THREE.Vector3();
  private readonly buf = new Float32Array(3 * N);

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 90, far: 6500 });
    this.lines = {
      path: add(new FatLine(N, { color: PATH, width: 1.5, opacity: 0.6 })),
      push: add(new FatLine(6, { color: '#e8e4da', width: 2.6 })),
      trail: add(new Ribbon(TRAIL, 1)),
    };
    for (const l of [this.lines.path, this.lines.push, this.lines.trail]) l.object.renderOrder = 3;
    add(this.probe);
    app.scene.labels.add('let go here', () => this.start, '', { place: 'above', radius: () => 4 });
    app.scene.labels.add('push', () => this.tip(tmp2), '', { around: () => ({ middle: this.start, radius: 0 }) });
    app.scene.labels.add('probe', () => (this.time() > 0.02 * DAY && !this.endedAt ? this.probe.position : null), 'probe', { around: () => ({ middle: ZERO, radius: 0 }) });
    app.scene.labels.add('hits Saturn', () => (this.end && this.v > 1 ? this.crash : null), '', { around: () => ({ middle: ZERO, radius: 0 }) });
    this.note('True sizes and distances. The probe is a point of light.');
  }

  protected open(): void {
    this.r0 = START;
    this.demo = true;
    this.release(FIRST);
  }

  private release(v: number): void {
    this.v = v;
    this.from = this.app!.day;
    this.endedAt = 0;
    this.changed = performance.now();
    const th = impact(this.r0, v);
    this.end = th === null ? null : { th };
    this.start.set(0, this.r0 * KM, 0);
    if (this.end) this.place(distanceAt(this.r0, v, this.end.th), this.end.th, this.crash);
    // the way ahead, up to the hit, once round, or out of the picture
    let n = 0;
    const last = this.end ? this.end.th : 2 * Math.PI;
    for (let i = 0; i < N; i++) {
      const th2 = (last * i) / (N - 1);
      const r = v === 0 ? this.r0 + ((cloudTop(0) - this.r0) * i) / (N - 1) : distanceAt(this.r0, v, th2);
      if (r > EDGE) break;
      this.place(r, th2, tmp).toArray(this.buf, 3 * n++);
    }
    this.lines.path.set(this.buf, n);
  }

  private place(r: number, th: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(r * KM * Math.sin(th), r * KM * Math.cos(th), 0);
  }

  private tip(out: THREE.Vector3): THREE.Vector3 | null {
    return this.v > 0.4 ? out.copy(this.start).setX(6.5 * this.v) : null;
  }

  private time(): number {
    return (this.app!.day - this.from) * DAY;
  }

  /** Long orbits run faster, so that no round takes more than some seconds. */
  override rateScale(): number {
    if (this.endedAt) return 0;
    const f = fate(this.r0, this.v);
    if (f === 'hits') return 0.6;
    if (f === 'leaves') return 3;
    return Math.min(12, Math.max(1, rounds(this.r0, this.v).period / DAY / (this.pace * 13)));
  }

  /** Middle and half-size of what should be in view, scene units. */
  private extent(): { y: number; half: number } {
    const f = fate(this.r0, this.v);
    const far = f === 'hits' || f === 'circle' ? this.r0 : Math.min(9.5e5, f === 'leaves' ? 9.5e5 : distanceAt(this.r0, this.v, Math.PI));
    const [top, low] = [this.r0, Math.max(far, 1.45 * SATURN.rEq)];
    return { y: ((top - low) / 2) * KM, half: ((top + low) / 2) * KM };
  }

  protected frameView(duration = 1.8): void {
    const { y, half } = this.extent();
    this.framed = half;
    this.flyTo(-9 * DEG, 12 * DEG, this.fitBox(1.12 * half, 1.24 * half), new THREE.Vector3(0, y, 0), duration);
  }

  protected update(): void {
    const now = performance.now();
    // refit once the slider rests
    if (now - this.changed > 220 && Math.abs(this.extent().half / this.framed - 1) > 0.06) this.frameView(1.1);
    let p = coast(this.r0, this.v, this.time());
    let r = Math.hypot(p.x, p.y);
    if (!this.endedAt && this.end && r <= cloudTop(Math.atan2(p.x, p.y))) this.endedAt = now;
    if (!this.endedAt && r > EDGE) this.endedAt = now;
    if (this.endedAt) {
      const wait = this.demo ? 1300 : 1600;
      if (now - this.endedAt > wait && this.app!.playing) {
        this.release(this.demo ? SECOND : this.v);
        this.demo = false;
        this.app!.notify();
        p = coast(this.r0, this.v, 0);
        r = this.r0;
      }
    }
    if (this.endedAt && this.end) this.probe.position.copy(this.crash);
    else this.probe.position.set(p.x * KM, p.y * KM, 0);
    // the way so far
    const t = this.time();
    const span = Math.min(t, 0.32 * Math.min(1.2 * DAY, rounds(this.r0, this.v).period || DAY) * (r > 2 * this.r0 ? 3 : 1));
    const n = t > 0 ? TRAIL : 0;
    for (let i = 0; i < n; i++) {
      const q = coast(this.r0, this.v, t - (span * i) / (TRAIL - 1));
      tmp.set(q.x * KM, q.y * KM, 0).toArray(this.buf, 3 * i);
    }
    const f = (i: number) => 1 - i / (TRAIL - 1);
    const size = this.framed / 200;
    this.lines.trail.set(this.buf, n, tint.set(PROBE), (i) => size * (0.7 + 1.9 * f(i)), (i) => f(i) ** 1.2, { up: FACE });
    const tip = this.tip(tmp2);
    this.lines.push.set(this.buf, tip ? arrow(this.start, tip, FACE, 12, this.buf) : 0);
  }

  override controls(_app: App, b: Binding[]): HTMLElement[] {
    return [
      slider(
        'Sideways push, in kilometres per second',
        0,
        24,
        0.1,
        () => this.v,
        (v) => {
          this.demo = false;
          this.release(v);
          this.play();
          this.app!.notify();
        },
        speedText,
        b,
      ).root,
    ];
  }

  override readout(): ReadoutRow[] {
    const f = fate(this.r0, this.v);
    const hours = f === 'oval' ? rounds(this.r0, this.v).period / 3600 : 0;
    return [
      { label: 'What happens', value: f === 'oval' ? `an oval, back in ${hours < 48 ? `${num(hours)} hours` : `${num(hours / 24)} days`}` : SAYS[f] },
      { label: 'London to Paris at this speed', value: this.v > 0 ? `${num(LONDON_PARIS / this.v)} seconds` : 'never' },
    ];
  }

  protected more(_app: App, b: Binding[]): HTMLElement[] {
    const cells = table(['Push', 'What happens'], [['', SAYS.hits], ['', SAYS.oval], ['', SAYS.circle], ['', 'a longer oval, start at its near end'], ['', SAYS.leaves]]);
    const first = [...cells.querySelectorAll('tbody td:first-child')];
    b.push(() => {
      const [miss, round, out] = [missSpeed(this.r0), roundSpeed(this.r0), escapeSpeed(this.r0)].map((v) => num(v, 2));
      [`below ${miss} km/s`, `${miss} to ${round}`, round!, `${round} to ${out}`, `${out} or more`].forEach((t, i) => (first[i]!.textContent = t));
    });
    return [
      para('Every path here is a conic section with Saturn’s centre at a focus: ellipse, circle, parabola or hyperbola. The start is a turning point, so the push alone sets the shape.'),
      para('circle: v = √(GM/r) &nbsp; escape: v = √(2GM/r) &nbsp; e = |v²r/GM − 1|', 'formula'),
      cells,
      slider(
        'Let go at this distance from the centre',
        120000,
        300000,
        1000,
        () => this.r0,
        (r) => {
          this.demo = false;
          this.r0 = r;
          this.release(this.v);
          this.app!.notify();
        },
        farKm,
        b,
      ).root,
      para('The probe falls past the south pole, where Saturn is 10% flatter. Falling around the equator from 180,804 km it would need about 10.2 km/s to miss.'),
    ];
  }

  describe(): string {
    return `A probe let go ${num(this.r0)} kilometres above Saturn’s centre with a sideways push of ${num(this.v, 1)} kilometres per second. The result: ${SAYS[fate(this.r0, this.v)]}.`;
  }
}

const FACE = new THREE.Vector3(0, 0, 1);
const ZERO = new THREE.Vector3();
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tint = new THREE.Color();

export const missingStep = () => new Missing();
