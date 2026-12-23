import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { radiusAnomaly } from '../physics/kepler';
import { Dots } from '../scene/dots';
import { num } from '../ui/format';
import { checkbox, slider, type Binding } from '../ui/widgets';
import { OvalStep, ovalSizes } from './oval';
import { farKm, para, PATH, PROBE, SATURN_SOURCE, SIZE_SOURCE, speedText } from './step';

const MARKS = 24;

class Speed extends OvalStep {
  id = 'speed';
  title = 'Fast when close, slow when far';
  body = [
    'On an oval orbit the probe speeds up as it falls towards Saturn, and slows down as it climbs away again.',
    'The dots mark where it is every three hours. Near Saturn they are far apart, because the probe is fast there. At the far end they crowd together.',
    'How oval an orbit is has a number, its <b>eccentricity</b>. A circle has 0. Close to 1 is long and thin.',
  ];
  action = '<b>Stretch the orbit</b> with the slider, and watch the gaps between the dots close to Saturn.';
  lead = 'That is the shape of an orbit. Does its size matter too?';
  limits = 'Saturn pulls as a single point and nothing else pulls. The slider keeps the size of the orbit, so one round always takes three days.';
  sources = [SATURN_SOURCE, SIZE_SOURCE];

  private dots!: Dots;
  private spokes!: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private areas = false;

  protected override build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    super.build(app, add);
    this.dots = add(new Dots(MARKS, '#dfe6ea', 6));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * MARKS), 3));
    this.spokes = add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: PATH, transparent: true, opacity: 0.4, depthWrite: false })));
    this.spokes.frustumCulled = false;
  }

  protected override shape(e: number): void {
    super.shape(e);
    const p = this.spokes.geometry.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < MARKS; k++) {
      this.spot(radiusAnomaly((2 * Math.PI * k) / MARKS, e).f, tmp).toArray(this.buf, 3 * k);
      p.setXYZ(2 * k + 1, tmp.x, tmp.y, tmp.z);
    }
    p.needsUpdate = true;
    this.dots.set(this.buf, MARKS);
  }

  protected override update(app: App): void {
    super.update(app);
    this.spokes.visible = this.areas;
  }

  override controls(_app: App, b: Binding[]): HTMLElement[] {
    return [slider('Eccentricity: how oval', 0, 0.8, 0.01, () => this.e, (e) => (this.shape(e), this.app!.notify()), (e) => num(e, 2), b).root];
  }

  override readout(): ReadoutRow[] {
    const { near, far } = ovalSizes(this.e);
    return [
      { label: 'Speed now', value: speedText(this.speed(this.now().r)), color: PROBE },
      { label: `Speed at ${farKm(near)}, the closest`, value: speedText(this.speed(near)) },
      { label: `Speed at ${farKm(far)}, the farthest`, value: speedText(this.speed(far)) },
    ];
  }

  protected more(_app: App, b: Binding[]): HTMLElement[] {
    return [
      para('This is Kepler’s second law: the line from Saturn to the probe sweeps equal areas in equal times. It holds for any force that points at the centre, because then the angular momentum h = r × v stays the same.'),
      checkbox('Draw the equal areas', () => this.areas, (v) => (this.areas = v), b),
      para('v² = GM (2/r − 1/a) &nbsp; closest: a(1 − e) &nbsp; farthest: a(1 + e)', 'formula'),
      para(`Here a = ${farKm((ovalSizes(0)).near)}, and speeds at the two ends are in the ratio (1 + e)/(1 − e). The usual names for them are periapsis and apoapsis.`),
    ];
  }

  describe(): string {
    const { r } = this.now();
    return `A probe on an oval orbit of eccentricity ${num(this.e, 2)} around Saturn, now ${farKm(r)} from its centre and moving at ${num(this.speed(r), 1)} kilometres per second. Dots mark its place every three hours: far apart near Saturn, close together at the far end.`;
  }
}

const tmp = new THREE.Vector3();

export const speedStep = () => new Speed();
