import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { INK } from '../map/MapCanvas';
import { WellMap } from '../map/WellMap';
import { PANDORA, PROMETHEUS } from '../physics/moons';
import { apsidalRate, DAYS, J2, momentum, potential, R, Rosette, roundRadius, SPEED, turning } from '../physics/rosette';
import { FatLine } from '../scene/lines';
import { marker } from '../scene/markers';
import { Ribbon } from '../scene/ribbon';
import { KM } from '../scene/saturnBody';
import { duration, num } from '../ui/format';
import { checkbox, segmented, type Binding } from '../ui/widgets';
import { farKm } from '../steps/step';
import { checkCard, DEG } from './base';
import { Told, type Words } from './told';

const COLOR = INK.dot;
const UNIT = R * KM;
/** points drawn per loop, and most loops kept in the drawing */
const PER = 90;
const LOOPS = 900;
const RP = 2.36;
const RA = 5.6;

type Flat = 0 | 1 | 20;

class RosetteChapter extends Told {
  scenes = [
    { id: 'petals', label: 'Bulge 20 times stronger' },
    { id: 'real', label: 'The real Saturn' },
    { id: 'full', label: 'Draw the whole rosette' },
    { id: 'sphere', label: 'If Saturn were a sphere' },
  ];
  rates = [
    { days: 0.6, label: '14 h/s' },
    { days: 1.5, label: '1.5 d/s' },
    { days: 10, label: '10 d/s' },
    { days: 40, label: '40 d/s' },
  ];
  sources = [
    { text: 'Saturn’s mass and flattening (J2): Cooper et al. 2015', href: 'https://arxiv.org/abs/1406.6492' },
    { text: 'Precession of Prometheus and Pandora: JPL', href: 'https://ssd.jpl.nasa.gov/sats/elem/' },
    { text: 'Ring edges: NASA fact sheet', href: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/satringfact.html' },
  ];
  limits = 'The probe stays in the plane of the rings. The run has Saturn’s flattening (J2) but not the smaller terms J4 and J6, the moons or the Sun. The comparison with two real moons does include J4 and J6. The map is for one angular momentum, the one this orbit starts with.';

  protected readonly map: WellMap;
  protected override readonly starts: HTMLElement;
  private flat: Flat = 20;
  private j = J2 * 20;
  private h = 1;
  private orbit = new Rosette(1.8, 3, 3.5, 0);
  /** time since periapsis of the first loop at which the drawing starts, and its longitude then */
  private t0 = 0;
  private th0 = 0;
  private from = 0;
  private lines!: { ellipse: FatLine; trail: Ribbon; path: THREE.Line; apse: FatLine };
  private readonly probe = marker(COLOR, 0.04, 1);
  private readonly buf = new Float32Array(3 * 400);

  constructor(words: Words) {
    super(words);
    this.map = new WellMap({ drag: (r, v) => this.hold(r, v), drop: () => this.release() });
    this.starts = this.buttons(
        'Places on the map',
        ['Oval orbit', () => this.reset(), () => Math.abs(this.orbit.rp - RP) < 1e-6],
        ['Nearly round', () => this.go(roundRadius(this.h, this.j) * 1.04, 0), () => this.orbit.ra / this.orbit.rp < 1.12],
        ['Wide', () => this.go(8.9, 0), () => this.orbit.ra > 8.5],
    );
  }

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 75, far: 2600 });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * PER * LOOPS), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(3 * PER * LOOPS), 3).setUsage(THREE.DynamicDrawUsage));
    const path = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.62, depthWrite: false }));
    path.frustumCulled = false;
    this.lines = {
      path: add(path),
      ellipse: add(new FatLine(PER + 1, { color: '#6f6558', width: 1.6 })),
      apse: add(new FatLine(2, { color: '#d8d2c4', width: 1.2, dashed: true, dashSize: 6, gapSize: 6 })),
      trail: add(new Ribbon(160, 1)),
    };
    for (const o of [this.lines.path, this.lines.trail.object, this.lines.apse.object]) o.renderOrder = 3;
    add(this.probe);
    app.scene.labels.add('probe', () => this.probe.position, 'probe', { place: 'above', radius: () => 4 });
    app.scene.labels.add('long end', () => (this.lines.apse.object.visible ? this.apse(tmp2) : null), '', { around: () => ({ middle: app.scene.saturn.position, radius: 0 }) });
  }

  // ----- runs -------------------------------------------------------------------------------

  private setFlat(f: Flat): void {
    this.flat = f;
    this.j = J2 * f;
    this.h = momentum(RP, RA, this.j);
    this.map.setup(this.h, this.j, roundRadius(this.h, this.j));
    this.note(f === 0 ? 'True sizes and distances. This Saturn pulls like a perfect ball, although it is drawn as it is.' : f === 20 ? 'True sizes and distances. Saturn’s bulge pulls 20 times harder here than it really does, so that the turning shows.' : 'True sizes and distances. The probe is a point of light.');
  }

  private reset(): void {
    this.go(RP, 0, 0);
  }

  /** Starts a run at distance r with radial speed v, at the present longitude unless told otherwise. */
  private go(r: number, v: number, th = this.longitude()): void {
    const E = v * v / 2 + potential(r, this.h, this.j);
    const t = turning(E, this.h, this.j);
    if (!t) return;
    this.orbit = new Rosette(this.h, t.rp, t.ra, this.j);
    this.t0 = this.orbit.timeAt(r, v);
    this.th0 = th - this.orbit.at(this.t0).th;
    this.from = this.app!.day;
    this.draw();
  }

  private longitude(): number {
    return this.state().th;
  }

  private state(): { r: number; v: number; th: number } {
    const p = this.orbit.at(this.t0 + this.elapsed / DAYS);
    return { ...p, th: p.th + this.th0 };
  }

  private get elapsed(): number {
    return this.app ? this.app.day - this.from : 0;
  }

  private hold(r: number, v: number): void {
    this.held = true;
    if (this.beatId === 'full') this.app!.rate = 0.6;
    this.beatId = null;
    this.go(r, v / SPEED);
  }

  private release(): void {
    this.held = false;
    this.play();
    this.app!.notify();
  }

  protected beat(id: string): void {
    const app = this.app!;
    this.beatId = id;
    this.setFlat(id === 'petals' ? 20 : id === 'sphere' ? 0 : 1);
    this.reset();
    app.rate = id === 'full' ? 40 : 0.6;
    this.play();
    this.look(id === 'full' ? 'above' : 'side');
  }

  // ----- camera -----------------------------------------------------------------------------

  private cam: 'side' | 'above' | 'low' = 'side';
  protected views = [
    { label: 'Orbit', go: () => this.look('side') },
    { label: 'Above', go: () => this.look('above') },
    { label: 'Low', go: () => this.look('low') },
  ];

  private look(c: 'side' | 'above' | 'low'): void {
    this.cam = c;
    this.frameView();
  }

  protected frameView(duration = 1.8): void {
    const up = { side: 42, above: 76, low: 12 }[this.cam];
    this.flyTo(-8 * DEG, up * DEG, this.fit((this.cam === 'above' ? 1.06 : 1.14) * Math.max(RA, this.orbit.ra) * UNIT), undefined, duration);
  }

  // ----- drawing ----------------------------------------------------------------------------

  private put(r: number, th: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(r * UNIT * Math.cos(th), 0, -r * UNIT * Math.sin(th));
  }

  private apse(out: THREE.Vector3): THREE.Vector3 {
    // the farthest point of the present trip
    const k = Math.floor((this.t0 + this.elapsed / DAYS) / this.orbit.period) + 0.5;
    return this.put(this.orbit.ra, this.th0 + k * this.orbit.turn, out);
  }

  /** Works out the whole rosette ahead of time; the clock then decides how much of it shows. */
  private draw(): void {
    const { path, ellipse } = this.lines;
    const pos = path.geometry.attributes.position as THREE.BufferAttribute;
    const col = path.geometry.attributes.color as THREE.BufferAttribute;
    const n = pos.count;
    const xyz = pos.array as Float32Array;
    const rgb = col.array as Float32Array;
    const step = this.orbit.period / PER;
    const advance = this.orbit.turn - 2 * Math.PI;
    for (let i = 0; i < n; i++) {
      const p = this.orbit.at(this.t0 + i * step);
      this.put(p.r, p.th + this.th0, tmp).toArray(xyz, 3 * i);
      // the colour goes once round the wheel as the ellipse turns by half a circle
      const c = ((i / PER) * advance) / Math.PI;
      tint.setHSL(0.05 + 0.04 * Math.sin(2 * Math.PI * c), 0.3, 0.6 + 0.1 * Math.cos(2 * Math.PI * c)).toArray(rgb, 3 * i);
    }
    pos.needsUpdate = col.needsUpdate = true;
    // the first loop's ellipse, if nothing turned it
    for (let i = 0; i <= PER; i++) {
      const p = this.orbit.at((i / PER) * this.orbit.period);
      this.put(p.r, this.th0 + (p.th * 2 * Math.PI) / this.orbit.turn, tmp).toArray(this.buf, 3 * i);
    }
    ellipse.set(this.buf, PER + 1);
  }

  protected update(app: App): void {
    const L = this.lines;
    const p = this.state();
    this.put(p.r, p.th, this.probe.position);
    const loops = this.elapsed / DAYS / this.orbit.period;
    // while dragging, show what is coming
    L.path.geometry.setDrawRange(0, this.held ? PER * (this.flat === 20 ? 21 : 60) : Math.min(PER * LOOPS, Math.floor(loops * PER) + 1));
    L.path.visible = this.flat > 0;
    L.ellipse.visible = this.flat !== 1 || loops < 40;
    const n = this.held ? 0 : Math.min(160, 2 + Math.floor(loops * 200));
    for (let i = 0; i < n; i++) {
      const q = this.orbit.at(this.t0 + this.elapsed / DAYS - (i / 200) * this.orbit.period);
      this.put(q.r, q.th + this.th0, tmp).toArray(this.buf, 3 * i);
    }
    const f = (i: number) => 1 - i / Math.max(1, n - 1);
    L.trail.set(this.buf, n, tint.set('#e0cda6'), (i) => 0.8 + 1.9 * f(i), (i) => f(i) ** 1.3);
    this.apse(tmp);
    [ZERO, tmp].forEach((v, i) => v.toArray(this.buf, 3 * i));
    L.apse.visible = app.rate <= 1.5 && this.orbit.ra / this.orbit.rp > 1.1;
    L.apse.set(this.buf, 2);

    const t = this.t0 + this.elapsed / DAYS;
    this.map.draw(p, this.orbit, (i) => (loops * 100 > i ? this.orbit.at(t - (i / 100) * this.orbit.period) : null), this.held);
    this.map.setCaption(this.caption(loops));
  }

  private get extra(): number {
    return (this.orbit.turn - 2 * Math.PI) / DEG;
  }

  private caption(loops: number): string {
    if (this.orbit.rp * R < 140600) return 'This orbit would run into the rings.';
    const trip = num(Math.floor(loops) + 1);
    if (this.held) return `Each trip turns this orbit by ${num(this.extra, this.extra > 3 ? 0 : 1)}°.`;
    if (this.flat === 0) return 'A perfect ball: the loop closes, and so does the orbit.';
    return `Trip ${trip}: the same loop, but the orbit has turned ${num(Math.floor(loops) * this.extra, this.extra > 3 ? 0 : 1)}°.`;
  }

  // ----- panel ------------------------------------------------------------------------------

  private bulge(b: Binding[]): HTMLElement {
    return segmented<Flat>(
      'Saturn’s bulge',
      [
        [0, 'None'],
        [1, 'Real'],
        [20, '20 times stronger'],
      ],
      () => this.flat,
      (f) => {
        this.beatId = null;
        this.setFlat(f);
        this.reset();
        this.play();
        this.app!.notify();
      },
      b,
    );
  }

  override controls(_app: App, b: Binding[]): HTMLElement[] {
    return this.words.graph ? [] : [this.bulge(b)];
  }

  protected override knobs(_app: App, b: Binding[]): HTMLElement[] {
    return this.words.graph ? [this.bulge(b), checkbox('Draw the energy well under the map', () => this.map.well, (v) => this.map.showWell(v), b)] : [];
  }

  readout(): ReadoutRow[] {
    const turned = Math.floor(this.elapsed / DAYS / this.orbit.period) * this.extra;
    if (this.words.graph)
      return [
        { label: 'Distance from Saturn', value: farKm(this.state().r * R), color: COLOR },
        { label: 'Turned so far', value: `${num(turned, this.extra > 3 ? 0 : 1)}°` },
      ];
    const loops = this.extra > 0.01 ? 360 / this.extra : 0;
    return [
      { label: 'Each trip turns the orbit by', value: `${num(this.extra, this.extra > 3 ? 0 : 1)}°` },
      { label: 'All the way round after', value: loops ? `${num(loops)} trips` : 'never' },
    ];
  }

  protected override values(): ReadoutRow[] {
    return [
      { label: 'Distance', value: `${num(this.state().r, 2)} Saturn radii` },
      { label: 'Angle from one close pass to the next', value: `${num(this.orbit.turn / DEG, 2)}°` },
      { label: 'One loop takes', value: duration(this.orbit.period * DAYS) },
    ];
  }

  protected override checks(): HTMLElement[] {
    const row = (name: string, m: { a: number; apsis: number }): [string, string] => [`${name}: ${num(360 / apsidalRate(m.a) / 365.25, 3)} years`, `${num(m.apsis, 3)} years`];
    return [checkCard('Does it match the sky?', 'Two small moons beside the rings are on slightly oval orbits, and those turn as well. Time for one full turn:', ['From Saturn’s flattening', 'Measured (JPL)'], [row('Prometheus', PROMETHEUS), row('Pandora', PANDORA)])];
  }

  describe(): string {
    const p = this.state();
    return `Saturn from above its rings. A probe loops between ${num(this.orbit.rp, 1)} and ${num(this.orbit.ra, 1)} Saturn radii, now at ${num(p.r, 1)}. Each loop turns the orbit by ${num(this.extra, 2)} degrees, so the path is a rosette. On the map the point goes round a closed curve.`;
  }
}

const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const tint = new THREE.Color();
const ZERO = new THREE.Vector3();

export const bulgeStep = () =>
  new RosetteChapter({
    id: 'bulge',
    title: 'Saturn’s bulge turns an orbit',
    body: [
      'So far Saturn was a perfect ball. The real one spins so fast that it bulges round the middle.',
      'The bulge pulls a little extra when the probe is close. That swings the probe slightly too far round on every trip, so the long end points somewhere new each time. The path draws a flower.',
      'The size, the shape and the tilt stay as they were. Only the <b>direction</b> changes.',
    ],
    action: '<b>Switch the bulge off</b>, then on again. What happens to the long end?',
    lead: 'What does this look like on the map with the loops?',
    scene: 'petals',
    graph: false,
    notes: [
      'The path is a rosette, and the turning is called apsidal precession. The main term of the flattening, J2, adds a pull that falls with the fourth power of the distance. The time from one close pass to the next is then no longer the time for one full turn. The probe flies in the plane of the rings here, so the tilt is zero and there is no node to move.',
      '=turn per trip ≈ 3π J2 (R/p)², &nbsp; p = a(1 − e²)',
      'The real turning is about 0.8° per trip on this orbit, or once round in 451 trips.',
    ],
  });

export const bulgeMapStep = () =>
  new RosetteChapter({
    id: 'bulge-map',
    title: 'A map can miss something',
    body: [
      'This is the map from before: distance to the right, moving away above the line, coming closer below.',
      'The dot goes round the same closed loop on every trip, as if nothing ever changed. Yet the orbit beside it keeps turning.',
      'Both are right. The map shows only the distance, and the distance does repeat. It leaves out the direction of the orbit, and that is the one thing the bulge changes.',
    ],
    action: '<b>Drag the orange dot</b> to another loop and let go. Does that orbit turn as well?',
    lead: 'The bulge left the shape alone. A heavy neighbour does not.',
    scene: 'petals',
    graph: true,
    notes: [
      'The curves are levels of equal energy for one angular momentum, the one this orbit starts with. Dropping the angle leaves motion in one dimension inside an effective potential, and that motion is periodic for every orbit that stays bound. The orbit in space closes only if the angle covered per loop is a fraction of a full turn.',
      '=U(r) = h²/2r² − GM/r − GM J2 R²/2r³',
      'The outermost curve drawn bright separates orbits that stay from those that leave. The energy well shows the same thing as a ball rolling in a valley.',
    ],
  });
