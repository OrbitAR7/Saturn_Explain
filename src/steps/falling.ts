import * as THREE from 'three';
import type { App } from '../app/App';
import { DEG } from '../chapters/base';
import { roundTrip } from '../physics/kepler';
import { roundSpeed } from '../physics/launch';
import { ROUND_MOONS } from '../physics/moons';
import { DAY, RINGS, SATURN } from '../physics/saturn';
import { RingIce } from '../scene/dots';
import { marker } from '../scene/markers';
import { Ribbon } from '../scene/ribbon';
import { KM, makeMoon } from '../scene/saturnBody';
import { num } from '../ui/format';
import { GM, MOON_SOURCE, para, PROBE, SATURN_SOURCE, SIZE_SOURCE, Step, table } from './step';

/** how much too large the moons are drawn */
const BIGGER = 20;
/** the piece of ice to follow, km from Saturn's centre */
const ICE = 128000;
const TRAIL = 90;

export class Falling extends Step {
  id = 'falling';
  title = 'Everything here is falling';
  body = [
    'Saturn pulls on everything around it. Its moons are falling towards it right now. So are its rings: they look solid, but they are countless pieces of ice, each on its own path.',
    'Yet nothing lands. Each piece goes round and round on the same path, its <b>orbit</b>.',
    'This tour follows one question: <b>what keeps an orbit the way it is, and what can change it?</b>',
  ];
  action = '<b>Drag the picture</b> to look around. Then follow the orange piece of ice for one trip round Saturn.';
  lead = 'If everything is falling, why doesn’t it fall in?';
  pace = 0.07;
  limits = 'The rings hold far more pieces than could be drawn; the dots are there to show how they move, and their places are random. Each goes round at the speed its own distance asks for. The moons start at made-up places on round orbits. Collisions in the rings are left out.';
  sources = [SATURN_SOURCE, SIZE_SOURCE, MOON_SOURCE, { text: 'Rings: NASA fact sheet', href: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/satringfact.html' }];

  private ice!: RingIce;
  private readonly piece = marker(PROBE, 0.034, 1);
  private trail!: Ribbon;
  private readonly moons = [
    { name: 'Mimas, a moon', a: ROUND_MOONS.Mimas.a, start: 200 * DEG, mesh: makeMoon([1, 1, 1].map((k) => k * ROUND_MOONS.Mimas.radius * BIGGER), 5, '#b9b6b0') },
    { name: 'Enceladus, a moon', a: ROUND_MOONS.Enceladus.a, start: 150 * DEG, mesh: makeMoon([1, 1, 1].map((k) => k * ROUND_MOONS.Enceladus.radius * BIGGER), 17, '#e8e8e6') },
  ];
  private readonly buf = new Float32Array(3 * TRAIL);

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 90, far: 2400 });
    this.ice = add(new RingIce(app.scene.width < 600 ? 1200 : 3500));
    this.trail = add(new Ribbon(TRAIL, 1));
    this.trail.object.renderOrder = 3;
    add(this.piece);
    app.scene.labels.add('one piece of ice', () => (behind(app.scene.camera.position, this.piece.position) ? null : this.piece.position), 'probe', { place: 'above', radius: () => 4 });
    app.scene.labels.add('rings', () => ringMark, '', { place: 'below' });
    for (const m of this.moons) {
      add(m.mesh);
      app.scene.labels.add(m.name, () => m.mesh.position, '', { place: 'below', radius: () => m.mesh.scale.x * 5 });
    }
    this.note(`Saturn and its rings are to scale. The two moons are drawn ${BIGGER} times too large, and the dots stand for pieces of ice a few metres across or less.`);
  }

  protected open(): void {}

  protected frameView(duration = 1.8): void {
    this.flyTo(-14 * DEG, 24 * DEG, this.fitBox(250, 180), undefined, duration);
  }

  protected update(app: App): void {
    this.ice.day = app.day;
    const turn = (a: number) => (2 * Math.PI * app.day * DAY) / roundTrip(GM, a);
    for (const m of this.moons) put(m.a, m.start + turn(m.a), m.mesh.position);
    const th = 215 * DEG + turn(ICE);
    put(ICE, th, this.piece.position);
    const n = Math.min(TRAIL, 2 + Math.floor(turn(ICE) / 0.02));
    for (let i = 0; i < n; i++) put(ICE, th - 0.02 * i, tmp).toArray(this.buf, 3 * i);
    const f = (i: number) => 1 - i / Math.max(1, n - 1);
    this.trail.set(this.buf, n, tint.set(PROBE), (i) => 0.6 + 1.7 * f(i), (i) => f(i) ** 1.2);
  }

  protected more(): HTMLElement[] {
    const row = (name: string, a: number) => [name, `${num(a)} km`, speed(a), `${num(roundTrip(GM, a) / 3600, 1)} h`];
    const speed = (a: number) => `${num(roundSpeed(a), 1)} km/s`;
    return [
      para('Each ring particle is a small moon on its own Keplerian orbit, from about a centimetre to ten metres across. Neighbours at different distances drift past each other, so the rings cannot be one solid disc: Maxwell showed in 1859 that a solid ring would break up.'),
      para('For a round orbit at distance r from the centre, speed = √(GM/r).', 'formula'),
      table(['', 'Distance', 'Speed', 'One trip'], [row('B ring, inner edge', RINGS.bIn), row('Orange piece', ICE), row('A ring, outer edge', RINGS.aOut), row('Mimas', ROUND_MOONS.Mimas.a), row('Enceladus', ROUND_MOONS.Enceladus.a)]),
    ];
  }

  describe(): string {
    return 'Saturn with its rings and two moons, Mimas and Enceladus. Pieces of ring ice, one of them orange, and the moons all go round Saturn, the closer ones faster.';
  }
}

const put = (a: number, th: number, out: THREE.Vector3) => out.set(a * KM * Math.cos(th), 0, -a * KM * Math.sin(th));
/** Is the point hidden by Saturn? */
const behind = (eye: THREE.Vector3, p: THREE.Vector3) => {
  const way = tmp.subVectors(p, eye);
  const t = -eye.dot(way) / way.lengthSq();
  return t < 1 && Math.hypot(eye.x + t * way.x, eye.y + t * way.y, eye.z + t * way.z) < SATURN.rPol * KM;
};
const ringMark = put(141000, -32 * DEG, new THREE.Vector3());
const tmp = new THREE.Vector3();
const tint = new THREE.Color();

export const fallingStep = () => new Falling();
