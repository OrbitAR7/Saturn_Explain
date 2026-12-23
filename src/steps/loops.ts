import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { LoopMap } from '../map/LoopMap';
import { radiusAnomaly, shapeFrom } from '../physics/kepler';
import { FatLine } from '../scene/lines';
import { h } from '../ui/dom';
import { num } from '../ui/format';
import { OvalStep, ovalSizes, ROUND } from './oval';
import { farKm, GM, para, PROBE, SATURN_SOURCE, SIZE, SIZE_SOURCE, speedText } from './step';

const TAU = 2 * Math.PI;

class Loop extends OvalStep {
  id = 'loop';
  title = 'An orbit drawn as a loop';
  body = [
    'The graph follows the same probe. Its dot moves right when the probe is farther from Saturn. It is above the middle line while the probe moves away, and below it while the probe comes closer.',
    'One trip round Saturn draws one loop, and every later trip follows the same loop. This kind of graph is called a <b>map</b> of the orbit. A closed loop means that each trip goes just like the last.',
  ];
  action = '<b>Draw it again</b> and follow both orange dots together. Where on the loop is the probe closest to Saturn?';
  lead = 'What do other orbits look like on this map?';
  limits = 'Saturn pulls as a single point and nothing else pulls. The map leaves out the angle around Saturn, so it cannot show which way the orbit points.';
  sources = [SATURN_SOURCE, SIZE_SOURCE];
  private readonly map = new LoopMap(GM, SIZE, false, { drag: () => undefined, drop: () => undefined });

  readonly graph = this.map;

  private from = 0;
  private spoke!: FatLine;
  private readonly mid = new THREE.Vector3();

  protected override build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    super.build(app, add);
    this.spoke = add(new FatLine(2, { color: '#d8d2c4', width: 1.2, dashed: true, dashSize: 8, gapSize: 7 }));
    app.scene.labels.add('distance', () => (this.now().r > 3.2e5 ? this.mid : null), 'small');
  }

  protected override open(): void {
    super.open();
    this.again();
  }

  /** Clears the loop and starts it from the closest point. */
  private again(): void {
    this.m0 = -(TAU * this.app!.day) / ROUND;
    this.from = this.app!.day;
    this.play();
  }

  protected override update(app: App): void {
    super.update(app);
    this.probe.position.toArray(this.buf, 3);
    this.buf.fill(0, 0, 3);
    this.spoke.set(this.buf, 2);
    this.mid.copy(this.probe.position).multiplyScalar(0.55);
    const trips = (app.day - this.from) / ROUND;
    const { f } = this.now();
    this.map.draw(this.e, f, trips >= 1 ? 7 : f);
    this.map.setCaption(trips < 1 ? 'The first trip draws the loop.' : `Trip ${num(Math.floor(trips) + 1)}: the same loop again.`);
  }

  override controls(): HTMLElement[] {
    return [h('button', { type: 'button', class: 'btn do', onclick: () => (this.again(), this.app!.notify()) }, 'Draw it again')];
  }

  override readout(): ReadoutRow[] {
    const { r, vr } = this.now();
    return [
      { label: 'Distance from Saturn', value: farKm(r), color: PROBE },
      { label: vr >= 0 ? 'Moving away at' : 'Coming closer at', value: speedText(Math.abs(vr)), color: PROBE },
    ];
  }

  protected more(): HTMLElement[] {
    return [
      para('This is a phase portrait: position against velocity for one direction only, the radial one. How far and how fast in or out is all it takes to say what happens next to the distance, because the sideways part is fixed by the angular momentum.'),
      para('ṙ = √(GM/p) e sin f, &nbsp; r = p/(1 + e cos f), &nbsp; p = a(1 − e²)', 'formula'),
      para('The graph shows how fast the distance changes, the radial speed. It is not the probe’s full speed: at the closest and farthest points it is zero, although the probe is moving sideways, and at the closest point faster than anywhere else.'),
    ];
  }

  describe(): string {
    const { r, vr } = this.now();
    return `A probe on an oval orbit, ${farKm(r)} from Saturn’s centre and ${vr >= 0 ? 'moving away' : 'coming closer'} at ${num(Math.abs(vr), 1)} kilometres per second. On the graph beside it a dot goes round a closed loop, once for every trip.`;
  }
}

class Loops extends OvalStep {
  id = 'loops';
  title = 'Every orbit has its own loop';
  body = [
    'The grey loops belong to other orbits of the same size. A long, thin orbit makes a big loop and a rounder one a small loop. A perfect circle is a single point: its distance never changes.',
    'While only Saturn pulls, the dot stays on its loop for ever.',
  ];
  action = '<b>Drag the orange dot</b> on the graph to another loop, then let go. The orbit takes the shape that belongs to it.';
  lead = 'Now for the big question: what can change an orbit after all?';
  limits = 'All the orbits on this map have one size, so all of them take three days. Saturn pulls as a single point. The rings do not stop the probe.';
  sources = [SATURN_SOURCE, SIZE_SOURCE];
  private readonly map: LoopMap = new LoopMap(GM, SIZE, true, { drag: (x, y) => this.hold(1000 * x, y), drop: () => this.drop() });

  readonly graph = this.map;

  private hold(r: number, vr: number): void {
    const { e, f } = shapeFrom(GM, SIZE, r, vr);
    this.held = true;
    this.shape(e);
    // the same place in the round, so that the probe goes on from under the finger
    const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(f / 2), Math.sqrt(1 + e) * Math.cos(f / 2));
    this.m0 = E - e * Math.sin(E) - (TAU * this.app!.day) / ROUND;
    this.app!.notify();
  }

  private drop(): void {
    this.held = false;
    this.play();
    this.app!.notify();
  }

  protected override update(app: App): void {
    super.update(app);
    this.map.draw(this.e, radiusAnomaly(this.mean, this.e).f, 7);
    this.map.setCaption(this.e < 0.03 ? 'Almost a circle: the distance hardly changes.' : this.held ? 'Let go to fly this orbit.' : 'The dot stays on its loop.');
  }

  override readout(): ReadoutRow[] {
    const { near, far } = ovalSizes(this.e);
    return [
      { label: 'Eccentricity', value: num(this.e, 2) },
      { label: 'Closest to Saturn', value: farKm(near) },
      { label: 'Farthest', value: farKm(far) },
    ];
  }

  protected more(): HTMLElement[] {
    return [
      para('Each loop is a level curve of the energy, once the sideways motion has been swapped for the angular momentum h. What is left is motion in one dimension, in and out, in an effective potential: a well with a steep inner wall.'),
      para('½ṙ² + h²/2r² − GM/r = −GM/2a', 'formula'),
      para('This map holds a fixed, so h changes from loop to loop. The map in the step on Saturn’s bulge holds h fixed instead, and draws the well under it.'),
      para('A circle sits at the bottom of the well. Push it a little and the distance swings back and forth once per round. Around a point mass that takes exactly as long as the trip itself, which is why the ellipse closes.'),
    ];
  }

  describe(): string {
    return `A map of orbits of one size: nested loops around a point that stands for the circle. The probe’s orbit has eccentricity ${num(this.e, 2)}, and its dot goes round one of the loops.`;
  }
}

export const loopStep = () => new Loop();
export const loopsStep = () => new Loops();
