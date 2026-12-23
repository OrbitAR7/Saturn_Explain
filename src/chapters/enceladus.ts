import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { ShapeMap } from '../map/ShapeMap';
import { INK, ramp, type RGB } from '../map/MapCanvas';
import { DAYS, ellipse, fly, RE, REAL_FIELD, tiltAt, type Flight } from '../physics/enceladus';
import { planeAxes, type Orbit } from '../physics/kepler';
import { flattening } from '../physics/kozai';
import { ENCELADUS } from '../physics/moons';
import { makeEnceladus, makePlume } from '../scene/enceladusBody';
import { FatLine } from '../scene/lines';
import { marker, pulse } from '../scene/markers';
import { Ribbon } from '../scene/ribbon';
import { duration, num } from '../ui/format';
import { segmented, slider, type Binding } from '../ui/widgets';
import type { Grid, Job } from '../worker/lifetimes.worker';
import { DEG } from './base';
import { Told, type Words } from './told';

const COLOR = INK.dot;
const ELLIPSE = '#a9c3cc';
/** scene units per Enceladus radius (1 unit = 10 km) */
const S = RE / 10;
/** longest flight followed, days */
const LONGEST = 20;
/** days between samples of a flight */
const DT = 1 / 720;
const TRAIL = 700;
/** starts each way in the grid from which the long-lived start is picked */
const PICK = 65;
/** Saturn as seen from Enceladus, drawn at a tenth of its distance and size */
const NEARER = 10;

/** Colours for days to impact: dark brown for hours, slate blue for weeks. */
const DAYS_RAMP: RGB[] = [
  [58, 50, 48],
  [92, 73, 65],
  [139, 107, 85],
  [184, 153, 117],
  [214, 200, 172],
  [152, 174, 176],
  [98, 129, 139],
];
/** where a number of days stands on the colour scale, 0 to 1 */
const daysPlace = (d: number) => Math.log(1 + 2.2 * Math.min(LONGEST, Math.max(0, d))) / Math.log(1 + 2.2 * LONGEST);
const daysColor = (d: number): RGB => ramp(DAYS_RAMP, daysPlace(d));

type Frame = 'turning' | 'still';

class Enceladus extends Told {
  scenes = [
    { id: 'crash', label: 'Round start, 65°' },
    { id: 'best', label: 'A long-lived start' },
    { id: 'polar', label: 'Over the poles' },
    { id: 'low', label: 'A low tilt survives' },
  ];
  rates = [
    { days: 0.02, label: '29 min/s' },
    { days: 0.08, label: '2 h/s' },
    { days: 0.16, label: '4 h/s' },
    { days: 0.25, label: '6 h/s' },
    { days: 1, label: '1 d/s' },
  ];
  sources = [
    { text: 'Enceladus’s mass, size and orbit: JPL', href: 'https://ssd.jpl.nasa.gov/sats/' },
    { text: 'Its uneven gravity (J2, C22): Iess et al. 2014', href: 'https://doi.org/10.1126/science.1250551' },
  ];
  limits = 'Hill’s equations: Enceladus goes round Saturn on a circle, and Saturn is far enough away for its pull to change evenly across the orbit. Enceladus’s own J2 and C22 are included, scaled to its mean radius of 252.1 km. Left out are its smaller unevenness, the other moons, the jets and any engine burns. Every start on the map crosses the equator northward on the side facing away from Saturn; another starting place changes the times by hours to days. The direction of the closest point is measured from there. Thin curves are the averaged theory.';

  protected readonly map: ShapeMap;
  protected override readonly starts: HTMLElement;
  private a = 300;
  private tilt = 65 * DEG;
  private start = { x: 0, y: 0 };
  private flight: Flight | null = null;
  private frameKind: Frame = 'turning';
  private worker: Worker | null = null;
  private job = 0;
  private grid: Grid | null = null;
  /** the grid the long-lived start is picked from; the finest one comes too late to wait for */
  private pick: Grid | null = null;
  private bestWanted = false;
  private crashed = false;
  private lines!: { ellipse: FatLine; trail: Ribbon; future: FatLine };
  private readonly plume = makePlume(S);
  private readonly craft = marker(COLOR, 0.034, 1);
  private readonly hit = marker('#c4775c', 0.09, 1);
  private readonly ring = pulse('#cfa08a');
  private readonly buf = new Float32Array(3 * 6000);
  private moon: THREE.Mesh | null = null;

  constructor(words: Words) {
    super(words);
    this.map = new ShapeMap(
      {
        title: 'How many days does each start last?',
        tag: 'Each point is a full flight, computed in your browser. The picture sharpens as more flights finish.',
        region: 'Map of starting orbits',
        bar: true,
        aria: 'Map of starting orbit shapes around Enceladus, coloured by days until impact. Distance from the middle is eccentricity, the angle is the direction of the closest point. Drag the point, or use the arrow keys, to pick a start.',
      },
      { drag: (x, y) => this.hold(...this.map.toShape(x, y)), drop: () => this.release() },
    );
    this.starts = this.buttons(
        'Places on the map',
        ['Round start', () => this.launch(0, 0), () => this.start.x === 0 && this.start.y === 0],
        ['Long-lived', () => this.toBest(), () => this.bestWanted],
        ['Fly it again', () => this.launch(this.start.x, this.start.y), () => false],
    );
  }

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 40, far: 900 });
    this.worker = new Worker(new URL('../worker/lifetimes.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<Grid>) => {
      if (e.data.id !== this.job) return;
      this.grid = e.data;
      this.paint();
      if (this.grid.n !== PICK) return;
      this.pick = this.grid;
      if (this.bestWanted && !this.held) this.toBest();
    };
    this.moon ??= makeEnceladus(S);
    add(this.moon);
    add(this.plume);
    this.lines = {
      future: add(new FatLine(6000, { color: '#6f6558', width: 1 })),
      ellipse: add(new FatLine(181, { color: ELLIPSE, width: 2.2 })),
      trail: add(new Ribbon(TRAIL, 1)),
    };
    for (const l of Object.values(this.lines)) l.object.renderOrder = 3;
    add(this.craft);
    add(this.hit);
    add(this.ring);
    app.scene.labels.add('spacecraft', () => (this.craft.visible ? this.craft.position : null), 'probe', { place: 'above', radius: () => 1 });
    app.scene.labels.add('Enceladus', () => ZERO, '', { place: 'below', radius: () => S });
    app.scene.labels.add('Saturn', () => tmp2.copy(app.scene.saturn.position).setY(75), '');
    app.scene.labels.add('hits the ice', () => (this.hit.visible ? this.hit.position : null), 'small', { place: 'below', radius: () => 1.5 });
  }

  protected override leave(): void {
    this.worker?.terminate();
    this.worker = null;
    this.grid = this.pick = null;
  }

  // ----- runs -------------------------------------------------------------------------------

  /** A new orbit size or tilt: recolour the map. */
  private setup(a: number, tilt: number): void {
    if (this.grid && a === this.a && tilt === this.tilt) return;
    this.a = a;
    this.tilt = tilt;
    this.grid = this.pick = null;
    this.job++;
    this.worker?.postMessage({ id: this.job, setup: { a, tilt }, field: REAL_FIELD, extent: this.rim, horizon: LONGEST } satisfies Job);
    this.paint();
  }

  /** eccentricity at which the low point touches the ground */
  private get rim(): number {
    return 1 - RE / this.a;
  }

  private paint(): void {
    const g = this.grid;
    const rim = this.rim;
    const n = g?.n ?? 0;
    const cell = (i: number, j: number) => {
      const d = g!.days[j * n + i]!;
      return Number.isNaN(d) ? 0 : Math.min(LONGEST, d);
    };
    this.map.setup({
      K: Math.cos(this.tilt) ** 2,
      J: flattening(ENCELADUS.gm, ENCELADUS.j2, RE, (2 * Math.PI) / (ENCELADUS.period * 86400), this.a),
      rim,
      rimText: `at ${num(rim, 2)} it touches the ground`,
      bar: { title: 'days', color: (u) => ramp(DAYS_RAMP, u), ticks: [0, 1, 2, 5, 10, LONGEST].map((v) => [daysPlace(v), v === LONGEST ? `${v}+` : `${v}`]) },
      paintOver: (x, y) => {
        if (!g) return INK.block;
        // smooth between the four flights around this place
        const u = Math.max(0, Math.min(n - 1.001, ((x + 1) / 2) * (n - 1)));
        const v = Math.max(0, Math.min(n - 1.001, ((y + 1) / 2) * (n - 1)));
        const [i, j] = [Math.floor(u), Math.floor(v)];
        const [f, h] = [u - i, v - j];
        return daysColor((cell(i, j) * (1 - f) + cell(i + 1, j) * f) * (1 - h) + (cell(i, j + 1) * (1 - f) + cell(i + 1, j + 1) * f) * h);
      },
    });
  }

  private run(x: number, y: number): void {
    this.start = { x, y };
    this.flight = fly(x, y, { a: this.a, tilt: this.tilt }, REAL_FIELD, LONGEST, DT);
    this.app!.day = 0;
    this.crashed = false;
    this.hideCard();
  }

  private launch(x: number, y: number): void {
    this.bestWanted = false;
    this.run(x, y);
    this.play();
  }

  private toBest(): void {
    this.bestWanted = true;
    const g = this.pick;
    if (!g) return;
    let best = -1;
    let at = 0;
    g.days.forEach((d, k) => {
      if (Number.isNaN(d) || d < best) return;
      // among equals, the one nearest to round
      const off = (q: number) => Math.hypot((q % g.n) - (g.n - 1) / 2, Math.floor(q / g.n) - (g.n - 1) / 2);
      if (d > best || off(k) < off(at)) {
        best = d;
        at = k;
      }
    });
    const place = (q: number) => this.rim * ((2 * q) / (g.n - 1) - 1);
    const [x, y] = [place(at % g.n), place(Math.floor(at / g.n))];
    if (x === this.start.x && y === this.start.y && this.app!.day > 0) return;
    this.launch(x, y);
    this.bestWanted = true;
  }

  private hold(x: number, y: number): void {
    this.held = true;
    this.beatId = null;
    this.bestWanted = false;
    this.run(x, y);
  }

  private release(): void {
    this.held = false;
    this.play();
    this.app!.notify();
  }

  protected beat(id: string): void {
    this.beatId = id;
    this.app!.rate = 0.16;
    const tilt = { crash: 65, best: 65, polar: 90, low: 30 }[id]! * DEG;
    this.setup(300, tilt);
    this.launch(0, 0);
    if (id === 'best') this.toBest();
    this.look(id === 'low' ? 'side' : 'orbit');
  }

  override rateScale(): number {
    if (this.held || this.crashed) return 0;
    // the last lap in slow motion
    const left = this.flight ? this.flight.impact - this.app!.day : 9;
    return left < 0.12 ? 0.35 : 1;
  }

  // ----- camera -----------------------------------------------------------------------------

  private cam: 'orbit' | 'side' | 'far' = 'orbit';
  protected views = [
    { label: 'Orbit', go: () => this.look('orbit') },
    { label: 'Over the top', go: () => this.look('side') },
    { label: 'With Saturn', go: () => this.look('far') },
  ];

  private look(c: 'orbit' | 'side' | 'far'): void {
    this.cam = c;
    this.frameView();
  }

  protected frameView(duration = 1.8): void {
    const r = (this.a / 10) * 1.32;
    if (this.cam === 'orbit') this.view(4, 13, r, duration);
    else if (this.cam === 'side') this.view(20, 52, r, duration);
    else this.view(-14, 5, 2.6 * r, duration);
  }

  private view(az: number, up: number, r: number, duration: number): void {
    this.flyTo(az * DEG, up * DEG, this.fit(r), undefined, duration);
  }

  // ----- drawing ----------------------------------------------------------------------------

  /** Direction away from Saturn in the scene, turned by the moon's own motion in the still frame. */
  private spin(day: number): number {
    return FACING + (this.frameKind === 'still' ? day / DAYS : 0);
  }

  private put(st: ArrayLike<number>, k: number, spin: number, out: THREE.Vector3): THREE.Vector3 {
    const c = Math.cos(spin);
    const s = Math.sin(spin);
    const x = st[k]! * S;
    const y = st[k + 1]! * S;
    return out.set(x * c - y * s, st[k + 2]! * S, -(x * s + y * c));
  }

  protected update(app: App): void {
    const L = this.lines;
    const f = this.flight!;
    const day = Math.min(app.day, f.impact, (f.n - 1) * DT);
    if (this.held) app.day = 0;
    app.dayLimit = Math.min(f.impact, LONGEST - 2 * DT);
    const i = Math.min(f.n - 1, Math.floor(day / DT));
    const j = Math.min(f.n - 1, i + 1);
    const u = day / DT - i;
    const spin = this.spin(day);
    const past = f.impact !== Infinity && day >= f.impact - 1e-9;

    for (let k = 0; k < 6; k++) now[k] = f.states[6 * i + k]! * (1 - u) + f.states[6 * j + k]! * u;
    if (past && f.end) now.set(f.end);
    // a straight line between samples cuts inside the arc by under 10 m
    this.put(now, 0, spin, this.craft.position);
    this.craft.visible = !past;
    this.moon!.rotation.y = spin;
    const away = spin + Math.PI;
    this.note(`Enceladus and the orbit are to scale, and Saturn has its true size in the sky.${this.frameKind === 'turning' ? ' The view turns with Enceladus, so Saturn stays in place.' : ''}`);
    app.scene.saturn.position.set(Math.cos(away), 0, -Math.sin(away)).multiplyScalar(ENCELADUS.a / 10 / NEARER);
    app.scene.saturn.scale.setScalar(100 / NEARER);

    // where it has been
    let n = 0;
    if (!this.held)
      for (let q = 0; q < TRAIL; q++) {
        const k = i - q;
        if (k < 0) break;
        this.put(f.states, 6 * k, this.frameKind === 'still' ? this.spin(k * DT) : spin, tmp).toArray(this.buf, 3 * n++);
      }
    if (n) this.craft.position.toArray(this.buf, 0);
    const g = (q: number) => 1 - q / Math.max(1, n - 1);
    L.trail.set(this.buf, n, tint.set(COLOR), (q) => 0.12 + 0.5 * g(q), (q) => 0.85 * g(q) ** 1.1, { eye: app.scene.camera.position });

    // where it will go, while choosing
    L.future.visible = this.held;
    if (this.held) {
      const m = Math.min(6000, f.n, Math.ceil(3 / DT));
      for (let k = 0; k < m; k++) this.put(f.states, 6 * k, this.frameKind === 'still' ? this.spin(k * DT) : spin, tmp).toArray(this.buf, 3 * k);
      L.future.set(this.buf, m);
    }

    // the ellipse it is on at this moment
    const o = ellipse(now);
    this.drawEllipse(o, spin);
    const low = o.a * (1 - o.e) < 1;
    L.ellipse.material.color.set(low ? '#c98f78' : ELLIPSE);

    this.hit.visible = this.ring.visible = false;
    if (f.end && (past || this.held)) {
      const at = this.held ? (this.frameKind === 'still' ? this.spin(f.impact) : spin) : spin;
      this.put(f.end, 0, at, this.hit.position);
      this.hit.visible = true;
    }
    if (past && !this.crashed && !this.held) {
      this.crashed = true;
      this.crashAt = performance.now();
      this.map.pulse();
      this.showCard(f.impact > 0.1 ? `It hits the ice after ${num(f.impact, 1)} days` : 'It hits the ice on the first trip', `Its size never changed. Its shape did: eccentricity ${num(Math.hypot(this.start.x, this.start.y), 2)} at the start, ${num(o.e, 2)} at the end.`);
    }
    if (this.crashed) {
      const age = (performance.now() - this.crashAt) / 1400;
      this.ring.visible = age < 1;
      this.ring.position.copy(this.hit.position);
      this.ring.scale.setScalar(0.03 + 0.3 * age);
      this.ring.material.opacity = Math.max(0, 1 - age);
    }
    if (f.impact === Infinity && app.day >= app.dayLimit - 1e-6 && !this.held && !this.crashed) {
      this.crashed = true;
      this.crashAt = -1e9;
      this.showCard(`Still up after ${LONGEST} days`, 'At this tilt Saturn stretches the orbit a little, then lets it go back.');
    }

    const shape = { x: o.e * Math.cos(o.w), y: o.e * Math.sin(o.w) };
    this.map.draw(
      this.held ? this.start : shape,
      null,
      (q) => {
        const k = i - q * 2;
        if (k < 0) return null;
        const e = ellipse(f.states.subarray(6 * k, 6 * k + 6));
        return [e.e * Math.cos(e.w), e.e * Math.sin(e.w)];
      },
      330,
      this.held,
    );
    this.map.setCaption(this.caption());
  }
  private crashAt = 0;

  /** The present ellipse; its angles are measured from the direction away from Saturn at this moment. */
  private drawEllipse(o: Orbit, spin: number): void {
    const { p, q } = planeAxes(o.i, o.w, o.node);
    const b = Math.sqrt(1 - o.e * o.e);
    for (let k = 0; k <= 180; k++) {
      const E = (k / 90) * Math.PI;
      const x = o.a * (Math.cos(E) - o.e);
      const y = o.a * b * Math.sin(E);
      for (let m = 0; m < 3; m++) pt[m] = x * p[m]! + y * q[m]!;
      this.put(pt, 0, spin, tmp).toArray(this.buf, 3 * k);
    }
    this.lines.ellipse.set(this.buf, 181);
  }

  private caption(): string {
    const f = this.flight!;
    const life = f.impact === Infinity ? `stays up for all ${LONGEST} days` : f.impact < 0.1 ? 'hits on the first trip' : `hits after ${num(f.impact, 1)} days`;
    if (this.held) return `This start ${life}.`;
    if (this.crashed) return f.impact === Infinity ? 'Still in orbit.' : 'The dot reached the rim, and the spacecraft hit the ice.';
    if (!this.grid || (this.bestWanted && !this.pick)) return 'Flying every start on the map…';
    return `${this.start.x || this.start.y ? 'This start' : 'A round start'} ${life}.`;
  }

  // ----- panel ------------------------------------------------------------------------------

  private change(a: number, tilt: number): void {
    this.beatId = null;
    this.setup(a, tilt);
    const r = Math.hypot(this.start.x, this.start.y);
    const k = r > 0.98 * this.rim ? (0.98 * this.rim) / r : 1;
    this.launch(this.start.x * k, this.start.y * k);
    this.app!.notify();
  }

  private tilts(b: Binding[], most: number): HTMLElement {
    return slider('Tilt against Enceladus’s equator', 0, most, 1, () => Math.round(this.tilt / DEG), (v) => this.change(this.a, v * DEG), (v) => `${num(v)}°`, b, most > 90 ? 'Above 90° it goes round backwards.' : undefined).root;
  }

  override controls(_app: App, b: Binding[]): HTMLElement[] {
    return this.words.graph ? [] : [this.tilts(b, 90)];
  }

  protected override knobs(_app: App, b: Binding[]): HTMLElement[] {
    return [
      ...(this.words.graph ? [this.tilts(b, 180)] : []),
      slider('Average height', 30, 150, 1, () => Math.round(this.a - RE), (v) => this.change(v === 48 ? 300 : RE + v, this.tilt), (v) => `${num(v)} km`, b).root,
      segmented<Frame>(
        'Point of view',
        [
          ['turning', 'Turning with Enceladus'],
          ['still', 'Not turning'],
        ],
        () => this.frameKind,
        (v) => {
          this.frameKind = v;
          this.app!.notify();
        },
        b,
      ),
    ];
  }

  readout(): ReadoutRow[] {
    const o = ellipse(now);
    const low = (o.a * (1 - o.e) - 1) * RE;
    const life = this.flight!.impact;
    return [
      { label: this.words.graph ? 'This start lasts' : 'What happens', value: life === Infinity ? `still up after ${LONGEST} days` : life < 0.1 ? 'hits on the first trip' : this.words.graph ? `${num(life, 1)} days` : `hits the ice after ${num(life, 1)} days` },
      { label: 'Eccentricity now', value: num(o.e, 2), color: ELLIPSE },
      { label: 'Lowest point of this trip', value: low > 0.5 ? `${num(low)} km up` : 'underground' },
    ];
  }

  protected override values(): ReadoutRow[] {
    const o = ellipse(now);
    const height = (Math.hypot(now[0]!, now[1]!, now[2]!) - 1) * RE;
    return [
      { label: 'Height now', value: `${num(Math.max(0, height), 1)} km` },
      { label: 'Average height of this trip', value: `${num((o.a - 1) * RE, 1)} km` },
      { label: 'Tilt now', value: `${num(o.i / DEG, 1)}°` },
      { label: 'Time left', value: this.flight!.impact === Infinity ? `over ${LONGEST} days` : duration(Math.max(0, this.flight!.impact - this.app!.day)) },
    ];
  }

  describe(): string {
    const o = ellipse(now);
    return `Enceladus with Saturn large in the sky behind it. A spacecraft orbits at an average height of ${num(this.a - RE)} kilometres, tilted by ${num(tiltAt(o.e, this.tilt) / DEG)} degrees. Its orbit has eccentricity ${num(o.e, 2)}. ${this.flight!.impact === Infinity ? 'It stays up.' : `It hits the surface after ${num(this.flight!.impact, 1)} days.`}`;
  }
}

/** the direction away from Saturn, seen in the scene: Saturn stands behind and a little to the right */
const FACING = -114 * DEG;
const now = new Float64Array(6);
const pt = new Float64Array(3);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();
const ZERO = new THREE.Vector3();
const tint = new THREE.Color();

export const stretchStep = () =>
  new Enceladus({
    id: 'stretch',
    title: 'A heavy neighbour stretches an orbit',
    body: [
      'Enceladus is a small moon with an ocean under its ice, so people would like to keep a spacecraft in orbit around it. But Saturn is next door, and five million times heavier.',
      'This spacecraft starts on a circle, tilted by 65°. On every trip Saturn’s pull stretches the circle a little more. The size stays the same, but the <b>shape</b> goes from round to oval, until the low end is underground.',
    ],
    action: '<b>Lower the tilt</b> to about 30° and watch again. Does the spacecraft still hit the ice?',
    lead: 'Would a different start last longer?',
    scene: 'crash',
    graph: false,
    notes: [
      'Saturn pulls the near side of the orbit harder than the far side. Averaged over many trips, that tidal pull trades tilt for eccentricity while the semi-major axis and (1 − e²) cos² i stay nearly fixed. It is the Kozai-Lidov effect, and it needs a tilt above about 39°. Enceladus’s own flattening works against it, so here the change comes a little above 50°.',
      'Shape and tilt trade places a little here as well: on average the tilt drops by about half a degree as the orbit gets more oval.',
    ],
  });

export const stretchMapStep = () =>
  new Enceladus({
    id: 'stretch-map',
    title: 'A map of every start',
    body: [
      'This map shows shape, which is what Saturn’s pull changes here. The middle is a circle, and farther out is more oval. The angle shows where the closest point lies. At the rim, that point touches the ground.',
      'Every place is one way to start. Dark ones last hours, pale ones days, blue ones ten days or more.',
      'The orange dot is the orbit now. Watch it drift out to the rim.',
    ],
    action: '<b>Drag the dot</b> to a pale or blue place and let go. How many more days do you get?',
    lead: 'The spacecraft is far too light to pull back. What if two moons pull on each other?',
    scene: 'crash',
    graph: true,
    notes: [
      'The two directions on the map are e cos ω and e sin ω, the eccentricity vector, with the angle measured along the orbit from where it crosses Enceladus’s equator going north. The map is computed for one size and one tilt, 65° to begin with. The longest-lived start offered here is the best of about 3,200 tried. A finer search at 65° finds longer ones, one of them lasting more than 19 days.',
      'The thin curves are the averaged theory. The dot follows them only roughly, because Enceladus’s orbit takes just 33 hours and the spacecraft goes round only about ten times in that time.',
    ],
  });
