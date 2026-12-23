import * as THREE from 'three';
import type { App } from '../app/App';
import { DEG } from '../chapters/base';
import { radial, radiusAnomaly } from '../physics/kepler';
import { FatLine } from '../scene/lines';
import { marker } from '../scene/markers';
import { Ribbon } from '../scene/ribbon';
import { KM } from '../scene/saturnBody';
import { GM, OVAL, PATH, PROBE, SIZE, Step } from './step';

const N = 361;
const TRAIL = 120;
/** one round, days */
export const ROUND = 3;

/** The scene of steps 3, 6 and 7: the probe on an oval orbit over the poles, closest point on top. */
export abstract class OvalStep extends Step {
  pace = 0.3;
  protected e = OVAL;
  /** mean anomaly at the clock's zero */
  protected m0 = 0;
  protected readonly probe = marker(PROBE, 0.04, 1);
  protected path!: FatLine;
  private trail!: Ribbon;
  /** what the camera is set for, and when the shape last changed */
  private framed = 0;
  private changed = 0;
  protected readonly near = new THREE.Vector3();
  protected readonly far = new THREE.Vector3();
  protected readonly buf = new Float32Array(3 * N);

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 90, far: 5200 });
    this.path = add(new FatLine(N, { color: PATH, width: 1.5, opacity: 0.65 }));
    this.trail = add(new Ribbon(TRAIL, 1));
    this.path.object.renderOrder = this.trail.object.renderOrder = 3;
    add(this.probe);
    app.scene.labels.add('probe', () => this.probe.position, 'probe', { around: () => ({ middle: ZERO, radius: 0 }) });
    const ends = { around: () => ({ middle: ZERO, radius: 0 }) };
    app.scene.labels.add('closest point', () => (this.e > 0.03 ? this.near : null), '', ends);
    app.scene.labels.add('farthest point', () => (this.e > 0.03 ? this.far : null), '', ends);
    this.note('True sizes and distances. The probe is a point of light, and the rings do not stop it.');
  }

  /** Mean anomaly now. */
  protected get mean(): number {
    return this.m0 + (2 * Math.PI * this.app!.day) / ROUND;
  }

  /** Where the probe is: distance (km), angle past the closest point, and radial speed (km/s). */
  protected now(): { r: number; f: number; vr: number } {
    const { f } = radiusAnomaly(this.mean, this.e);
    return { f, ...radial(GM, SIZE, this.e, f) };
  }

  protected spot(f: number, out: THREE.Vector3, e = this.e): THREE.Vector3 {
    const { r } = radial(GM, SIZE, e, f);
    return out.set(r * KM * Math.sin(f), r * KM * Math.cos(f), 0);
  }

  protected shape(e: number): void {
    this.e = e;
    this.changed = performance.now();
    for (let i = 0; i < N; i++) this.spot((2 * Math.PI * i) / (N - 1), tmp).toArray(this.buf, 3 * i);
    this.path.set(this.buf, N);
    this.spot(0, this.near);
    this.spot(Math.PI, this.far);
  }

  protected open(): void {
    this.m0 = -0.9;
    this.shape(OVAL);
  }

  protected frameView(duration = 1.8): void {
    const half = SIZE * KM;
    this.framed = this.e;
    this.flyTo(-9 * DEG, 12 * DEG, this.fitBox(1.12 * half, 1.22 * half), new THREE.Vector3(0, -this.e * half, 0), duration);
  }

  protected update(app: App): void {
    // centre the orbit again once its shape has settled
    if (!this.held && performance.now() - this.changed > 220 && Math.abs(this.e - this.framed) > 0.04) this.frameView(1.1);
    const { f } = this.now();
    this.spot(f, this.probe.position);
    const n = this.held ? 0 : TRAIL;
    const span = Math.min(0.9, (2 * Math.PI * app.day) / ROUND);
    for (let i = 0; i < n; i++) this.spot(radiusAnomaly(this.mean - (span * i) / (TRAIL - 1), this.e).f, tmp).toArray(this.buf, 3 * i);
    const k = (i: number) => 1 - i / (TRAIL - 1);
    this.trail.set(this.buf, n, tint.set(PROBE), (i) => 1 + 3.2 * k(i), (i) => k(i) ** 1.3, { up: FACE });
  }

  /** Speed at distance r, km/s. */
  protected speed(r: number): number {
    return Math.sqrt(GM * (2 / r - 1 / SIZE));
  }
}

const FACE = new THREE.Vector3(0, 0, 1);
const ZERO = new THREE.Vector3();
const tmp = new THREE.Vector3();
const tint = new THREE.Color();

export const ovalSizes = (e: number) => ({ near: SIZE * (1 - e), far: SIZE * (1 + e) });
