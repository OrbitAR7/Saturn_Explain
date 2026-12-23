import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { ShapeMap } from '../map/ShapeMap';
import { planeAxes, type Orbit } from '../physics/kepler';
import { averagedUnit, edge, loop, MoonOrbitRun, onSaturnsOrbit, peak, sunAngle, TIME, type Loop } from '../physics/kozai';
import { IJIRAQ, KIVIUQ, POLE, SATURN_ORBIT } from '../physics/moons';
import { SATURN } from '../physics/saturn';
import { FatLine } from '../scene/lines';
import { marker } from '../scene/markers';
import { Ribbon } from '../scene/ribbon';
import { setText } from '../ui/dom';
import { num } from '../ui/format';
import { checkbox, segmented, slider, type Binding } from '../ui/widgets';
import { checkCard, DEG } from './base';
import { Told, type Words } from './told';

const COLOR = '#9dbdb4';
const TILT = '#cfa878';
/** scene units per km */
const S = 1e-5;
/** Saturn is drawn this many times too large */
const BIGGER = 16;
const YEAR = 365.25;
/** years between stored samples of the direct run */
const DT = 0.1;
const N = 145;
const GHOSTS = 16;

/** Saturn's pole on its orbit plane's axes (x at the node, z along the orbit's normal) */
const SPIN = (() => {
  const [ra, dec] = [POLE.ra * DEG, POLE.dec * DEG];
  const ob = 23.4393 * DEG;
  const [x, y, z] = [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
  const v = [x, y * Math.cos(ob) + z * Math.sin(ob), z * Math.cos(ob) - y * Math.sin(ob)] as const;
  const f = planeAxes(SATURN_ORBIT.i * DEG, 0, SATURN_ORBIT.node * DEG);
  const on = (a: readonly number[]) => a[0]! * v[0] + a[1]! * v[1] + a[2]! * v[2];
  return new THREE.Vector3(on(f.p), on(f.n), -on(f.q));
})();

type Beat = 'trade' | 'kiviuq' | 'ijiraq' | 'round' | 'below';

/** the starting tilt a moon would have on a round orbit, for the watching step */
const START = 62;

class Kozai extends Told {
  scenes: { id: Beat; label: string }[] = [
    { id: 'trade', label: 'Watch the trade' },
    { id: 'kiviuq', label: 'Kiviuq' },
    { id: 'ijiraq', label: 'Ijiraq' },
    { id: 'round', label: 'An ordinary far moon' },
    { id: 'below', label: 'Below 39°' },
  ];
  rates = [
    { days: 0.25 * YEAR, label: '3 mo/s' },
    { days: 5 * YEAR, label: '5 yr/s' },
    { days: 25 * YEAR, label: '25 yr/s' },
    { days: 80 * YEAR, label: '80 yr/s' },
  ];
  sources = [
    { text: 'Orbits of Kiviuq and Ijiraq: JPL', href: 'https://ssd.jpl.nasa.gov/sats/elem/' },
    { text: 'Both are locked this way: Ćuk & Burns 2004', href: 'https://arxiv.org/abs/astro-ph/0408119' },
    { text: 'Saturn’s orbit: JPL', href: 'https://ssd.jpl.nasa.gov/planets/approx_pos.html' },
  ];
  limits = 'Saturn and the Sun are points here, and the Sun goes round on a circle (Saturn’s real orbit is 5% oval). Titan, Iapetus, Jupiter and Saturn’s own flattening are left out, so the real moons follow slightly different curves. When an orbit gets so oval that it reaches in to Titan, a real moon would not last. Tilt is measured from the plane of Saturn’s path around the Sun, and the direction of the closest point from where the orbit climbs through that plane.';

  protected readonly map: ShapeMap;
  protected override readonly starts: HTMLElement;
  private beatNow: Beat | null = null;
  private tilted = START;
  private orbit: Orbit = { a: KIVIUQ.a, e: 0.1, i: 1, w: 0, node: 0, M: 0 };
  private K = 0.4;
  private curve: Loop = loop(0.1, 0, 0.4);
  private run: MoonOrbitRun | null = null;
  /** samples of e, i, w, node, M every DT years, angles unwound */
  private log: number[][] = [];
  private follow = true;
  private trailOn = true;
  private lines!: { ellipse: Ribbon; ghosts: FatLine[]; ref: FatLine; nodes: FatLine; peri: FatLine; arc: FatLine; disc: THREE.Mesh };
  private readonly moon = marker(COLOR, 0.03, 1);
  private readonly sunMark = marker('#ece6d6', 0.05, 0.9);
  private tiltLabel: HTMLElement | null = null;
  private readonly buf = new Float32Array(3 * N);
  private readonly arcMid = new THREE.Vector3();
  private readonly low = new THREE.Vector3();

  constructor(words: Words) {
    super(words);
    this.map = new ShapeMap(
      {
        title: 'The shape of the orbit',
        tag: 'Blue curve: the averaged theory. Moving point: the full equations with the Sun, both computed in your browser.',
        region: 'Map of orbit shapes',
        aria: 'Map of the orbit’s shape. Distance from the middle is its eccentricity, how oval it is. The angle is the direction of its closest point. Drag the point, or use the arrow keys, to choose a shape.',
      },
      { drag: (x, y) => this.hold(...this.map.toShape(x, y)), drop: () => this.release() },
    );
    this.starts = this.buttons(
        'Places on the map',
        ['On an island', () => this.island(), () => this.curve.locked],
        ['Going round', () => this.shape(0.55 * edge(this.K), 0), () => !this.curve.locked],
        ['Nearly round', () => this.shape(0.02, 0.02), () => false],
    );
  }

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ scale: BIGGER * S * 1000, near: 60, far: 1500 });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * (N + 1)), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(Array.from({ length: N - 1 }, (_, k) => [0, k + 1, k + 2]).flat());
    const disc = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, opacity: 0.17, side: THREE.DoubleSide, depthWrite: false }));
    disc.frustumCulled = false;
    disc.renderOrder = 1;
    this.lines = {
      disc: add(disc),
      ref: add(new FatLine(N, { color: '#63605a', width: 1.2, dashed: true, dashSize: 3, gapSize: 3 })),
      nodes: add(new FatLine(2, { color: '#63605a', width: 1 })),
      ghosts: Array.from({ length: GHOSTS }, (_, k) => add(new FatLine(N, { color: new THREE.Color(COLOR).multiplyScalar(0.6 * (1 - k / GHOSTS) + 0.08), width: 1.1 }))),
      peri: add(new FatLine(2, { color: COLOR, width: 1.2, dashed: true, dashSize: 2.5, gapSize: 2.5 })),
      arc: add(new FatLine(33, { color: TILT, width: 2.4 })),
      ellipse: add(new Ribbon(N, 1)),
    };
    for (const l of [this.lines.ellipse, this.lines.arc, this.lines.peri]) l.object.renderOrder = 3;
    add(this.moon);
    add(this.sunMark);
    this.tiltLabel = app.scene.labels.add('', () => this.arcMid, 'tilt');
    app.scene.labels.add('closest point', () => this.low, 'small', { around: () => ({ middle: app.scene.saturn.position, radius: 0 }) });
    app.scene.labels.add('level with Saturn’s path round the Sun', () => refEnd, 'small', { place: 'below' });
    app.scene.labels.add('to the Sun', () => (this.sunMark.visible ? this.sunMark.position : null), 'small', { place: 'below', radius: () => 2 });
    app.scene.labels.add('moon', () => (this.moon.visible ? this.moon.position : null), 'small', { place: 'above', radius: () => 2 });
  }

  // ----- runs -------------------------------------------------------------------------------

  /** Starts from an orbit; its K sets the map. */
  private start(o: Orbit): void {
    this.orbit = o;
    this.K = (1 - o.e * o.e) * Math.cos(o.i) ** 2;
    this.map.setup({ K: this.K, J: 0, rim: edge(this.K), rimText: `at ${num(edge(this.K), 2)} no tilt is left`, island: 'island' });
    this.restart();
  }

  private restart(): void {
    const o = this.orbit;
    this.curve = loop(o.e * Math.cos(o.w), o.e * Math.sin(o.w), this.K);
    this.run = new MoonOrbitRun(o, DT);
    this.log = [];
    this.app!.day = 0;
    this.more(2);
  }

  private more(n: number): void {
    const s = this.run!.next(n);
    for (let j = 0; j < n; j++) {
      const row = Array.from(s.subarray(6 * j + 1, 6 * j + 6));
      const last = this.log.at(-1);
      if (last) {
        for (const k of [2, 3]) row[k]! -= 2 * Math.PI * Math.round((row[k]! - last[k]!) / (2 * Math.PI));
        // the moon goes round about once a year or slower, far less than once per sample
        while (row[4]! < last[4]! - 0.5) row[4]! += 2 * Math.PI;
      }
      this.log.push(row);
    }
  }

  /** Elements e, i, w, node, M at a time in years; false for the first place if it is before the start. */
  private at(yr: number, out: Float64Array): boolean {
    if (yr < 0) return false;
    const k = Math.min(this.log.length - 2, Math.floor(yr / DT));
    const u = yr / DT - k;
    const [a, b] = [this.log[k]!, this.log[k + 1]!];
    for (let m = 0; m < 5; m++) out[m] = a[m]! * (1 - u) + b[m]! * u;
    return true;
  }

  /** The same size and K, another shape. */
  private to(x: number, y: number): void {
    const e = Math.max(1e-3, Math.hypot(x, y));
    const node = this.log.length ? el[3]! : this.orbit.node;
    this.orbit = { a: this.orbit.a, e, w: Math.atan2(y, x), i: Math.acos(Math.min(1, Math.sqrt(this.K / (1 - e * e)))), node, M: 0 };
    this.restart();
  }

  /** Onto an island, tilting the orbit up first if this tilt has none. */
  private island(): void {
    if (this.K > 0.55) this.start({ ...this.orbit, e: 0.1, i: 58 * DEG, w: Math.PI / 2, node: el[3]!, M: 0 });
    this.shape(0, 0.62 * edge(this.K));
  }

  private shape(x: number, y: number): void {
    this.beatNow = null;
    this.to(x, y);
    this.play();
  }

  private hold(x: number, y: number): void {
    this.held = true;
    this.beatNow = null;
    this.to(x, y);
  }

  private release(): void {
    this.held = false;
    this.play();
    this.app!.notify();
  }

  protected beat(id: string): void {
    this.beatNow = id as Beat;
    if (id === 'kiviuq') this.start(onSaturnsOrbit(KIVIUQ));
    else if (id === 'ijiraq') this.start(onSaturnsOrbit(IJIRAQ));
    else if (id === 'round') {
      this.start(onSaturnsOrbit(KIVIUQ));
      this.to(0.55 * edge(this.K), 0);
    } else if (id === 'below') this.start(tiltedStart(30 * DEG, 0.2, 0.3));
    else this.start({ ...tiltedStart(START * DEG, 0.1, 0.9), i: (this.tilted = START) * DEG });
    this.app!.rate = 25 * YEAR;
    this.play();
    this.look('side');
  }

  protected override activeBeat(): string | null {
    return this.beatNow;
  }

  // ----- camera -----------------------------------------------------------------------------

  private cam: 'side' | 'above' | 'edge' = 'side';
  protected views = [
    { label: 'Orbit', go: () => this.look('side') },
    { label: 'Above', go: () => this.look('above') },
    { label: 'Edge on', go: () => this.look('edge') },
  ];

  private look(c: 'side' | 'above' | 'edge'): void {
    this.cam = c;
    this.frameView();
  }

  protected frameView(duration = 1.8): void {
    const [az, up] = { side: [58, 17], above: [58, 74], edge: [90, 2] }[this.cam] as [number, number];
    this.flyTo(az * DEG, up * DEG, this.fit(this.cam === 'above' ? 190 : 205), undefined, duration);
  }

  // ----- drawing ----------------------------------------------------------------------------

  /** Puts a direction on Saturn's orbit plane (x at its node, z its normal) into the scene, turned back by `back`. */
  private put(x: number, y: number, z: number, back: number, out: THREE.Vector3): THREE.Vector3 {
    const c = Math.cos(back);
    const s = Math.sin(back);
    return out.set(x * c + y * s, z, -(y * c - x * s));
  }

  /** The ellipse for elements e, i, w, node into this.buf. */
  private ellipse(q: Float64Array, back: number): void {
    const { p, q: d } = planeAxes(q[1]!, q[2]!, q[3]!);
    const a = this.orbit.a * S;
    const b = a * Math.sqrt(1 - q[0]! ** 2);
    for (let k = 0; k < N; k++) {
      const E = (2 * Math.PI * k) / (N - 1);
      const x = a * (Math.cos(E) - q[0]!);
      const y = b * Math.sin(E);
      this.put(x * p[0] + y * d[0], x * p[1] + y * d[1], x * p[2] + y * d[2], back, tmp).toArray(this.buf, 3 * k);
    }
  }

  protected update(app: App): void {
    const L = this.lines;
    if (this.held) app.day = 0;
    const yr = app.day / YEAR;
    const need = Math.ceil(yr / DT) + 2 - this.log.length;
    if (need > 0) this.more(need);
    this.at(yr, el);
    const [e, i, w, node] = [el[0]!, el[1]!, el[2]!, el[3]!];
    const back = this.follow ? node : 0;
    const a = this.orbit.a * S;

    // earlier shapes over the last three quarters of a trade
    const span = (0.75 * this.years()) / GHOSTS;
    L.ghosts.forEach((l, k) => {
      const on = this.trailOn && !this.held && this.at(yr - (k + 1) * span, old);
      l.visible = on;
      if (!on) return;
      this.ellipse(old, this.follow ? old[3]! : 0);
      l.set(this.buf, N);
    });

    this.ellipse(el, back);
    L.ellipse.set(this.buf, N, tint.set(COLOR), () => 1.3, () => 0.95, { eye: app.scene.camera.position });
    const pos = L.disc.geometry.attributes.position as THREE.BufferAttribute;
    (pos.array as Float32Array).set(this.buf, 3);
    pos.needsUpdate = true;
    this.low.fromArray(this.buf, 0);
    [ZERO, this.low].forEach((v, k) => v.toArray(this.buf, 3 * k));
    L.peri.set(this.buf, 2);

    // Saturn's path plane, the line where the orbit crosses it, and the angle between them
    for (let k = 0; k < N; k++) this.put(a * Math.cos((2 * Math.PI * k) / (N - 1)), a * Math.sin((2 * Math.PI * k) / (N - 1)), 0, 0, tmp).toArray(this.buf, 3 * k);
    L.ref.set(this.buf, N);
    this.put(a * Math.cos(REF), a * Math.sin(REF), 0, 0, refEnd);
    [-1, 1].forEach((d, k) => this.put(1.05 * d * a * Math.cos(node), 1.05 * d * a * Math.sin(node), 0, back, tmp).toArray(this.buf, 3 * k));
    L.nodes.set(this.buf, 2);
    const r = 0.52 * a;
    for (let k = 0; k <= 32; k++) {
      const t = (i * k) / 32;
      this.put(-r * Math.cos(t) * Math.sin(node), r * Math.cos(t) * Math.cos(node), r * Math.sin(t), back, tmp).toArray(this.buf, 3 * k);
      if (k === 16) this.arcMid.copy(tmp);
    }
    L.arc.set(this.buf, 33);
    setText(this.tiltLabel!, `tilt ${num(i / DEG)}°`);

    // Saturn's pole stays put among the stars, so it turns when the picture follows the orbit
    const sat = app.scene.saturn;
    this.put(SPIN.x, -SPIN.z, SPIN.y, back, tmp);
    sat.quaternion.setFromUnitVectors(UP, tmp);
    sat.updateMatrixWorld(true);
    const slow = app.rate <= YEAR;
    // when the Sun is too fast to follow, light Saturn from the viewer's side
    const s = sunAngle((yr * YEAR) / TIME);
    if (slow) this.put(Math.cos(s), Math.sin(s), 0, back, tmp);
    else tmp.set(Math.sin(20 * DEG), 0, Math.cos(20 * DEG));
    sat.light(tmp);
    this.sunMark.visible = slow;
    this.sunMark.position.copy(tmp).multiplyScalar(1.2 * a);
    this.moon.visible = slow || this.held || !app.playing;
    if (this.moon.visible) {
      let E = el[4]!;
      for (let k = 0; k < 9; k++) E -= (E - e * Math.sin(E) - el[4]!) / (1 - e * Math.cos(E));
      const { p, q } = planeAxes(i, w, node);
      const x = a * (Math.cos(E) - e);
      const y = a * Math.sqrt(1 - e * e) * Math.sin(E);
      this.put(x * p[0] + y * q[0], x * p[1] + y * q[1], x * p[2] + y * q[2], back, this.moon.position);
    }
    this.note(`Saturn is drawn ${BIGGER} times too large. The orbit is to scale.${slow ? '' : ' Its moon goes round too fast to draw at this speed.'}`);

    this.map.draw(
      { x: e * Math.cos(w), y: e * Math.sin(w) },
      this.curve,
      (k) => (this.at(yr - k * 1.5, old) ? [old[0]! * Math.cos(old[2]!), old[0]! * Math.sin(old[2]!)] : null),
      160,
      this.held,
    );
    this.map.setCaption(this.caption());
  }

  /** years for one averaged trade */
  private years(): number {
    return Math.min(5000, this.curve.period * averagedUnit(this.orbit.a));
  }

  private range(): [number, number] {
    let lo = 1;
    let hi = 0;
    for (let k = 0; k < this.curve.x.length; k++) {
      const e = Math.hypot(this.curve.x[k]!, this.curve.y[k]!);
      lo = Math.min(lo, e);
      hi = Math.max(hi, e);
    }
    return [lo, hi];
  }

  private caption(): string {
    const [lo, hi] = this.range();
    if (this.beatNow === 'below') return 'Not tilted enough: the shape hardly changes.';
    if (this.curve.locked) return `On an island: round it once in about ${num(Math.round(this.years() / 10) * 10)} years.`;
    return `Round the middle: eccentricity ${num(lo, 2)} to ${num(hi, 2)}.`;
  }

  // ----- panel ------------------------------------------------------------------------------

  override controls(_app: App, b: Binding[]): HTMLElement[] {
    if (this.words.graph)
      return [
        segmented<string>(
          'Which moon',
          [
            ['kiviuq', 'Kiviuq'],
            ['ijiraq', 'Ijiraq'],
            ['round', 'An ordinary one'],
          ],
          () => this.beatNow ?? '',
          (id) => (this.beat(id), this.app!.notify()),
          b,
        ),
      ];
    return [
      slider(
        'Tilt at the start',
        0,
        80,
        1,
        () => this.tilted,
        (v) => {
          this.tilted = v;
          this.beatNow = null;
          this.start({ ...tiltedStart(START * DEG, 0.1, 0.9), i: v * DEG });
          this.play();
          this.app!.notify();
        },
        (v) => `${num(v)}°`,
        b,
      ).root,
    ];
  }

  protected override knobs(_app: App, b: Binding[]): HTMLElement[] {
    return [
      slider(
        'Tilt if the orbit were round',
        0,
        85,
        1,
        () => Math.round(Math.acos(Math.sqrt(this.K)) / DEG),
        (v) => {
          this.beatNow = null;
          const K = Math.cos(v * DEG) ** 2;
          const x = Math.min(el[0]!, 0.96 * edge(K));
          this.start({ a: this.orbit.a, e: x, w: el[2]!, node: el[3]!, M: 0, i: Math.acos(Math.min(1, Math.sqrt(K / (1 - x * x)))) });
          this.play();
          this.app!.notify();
        },
        (v) => `${num(v)}°`,
        b,
        'The islands open at 39.2°.',
      ).root,
      checkbox('Turn with the orbit’s plane', () => this.follow, (v) => (this.follow = v), b),
      checkbox('Show earlier shapes', () => this.trailOn, (v) => (this.trailOn = v), b),
    ];
  }

  readout(): ReadoutRow[] {
    const [e, i] = [el[0]!, el[1]!];
    return [
      { label: 'Tilt', value: `${num(i / DEG)}°`, color: TILT },
      { label: 'Eccentricity', value: num(e, 2), color: COLOR },
      this.words.graph ? { label: 'Direction of the closest point', value: `${num((((el[2]! / DEG) % 360) + 360) % 360)}°` } : { label: 'Closest to Saturn', value: `${num((this.orbit.a * (1 - e)) / 1e6, 1)} million km` },
    ];
  }

  protected override values(): ReadoutRow[] {
    const [e, i] = [el[0]!, el[1]!];
    return [
      { label: 'Kept: (1 − e²) cos² tilt', value: num((1 - e * e) * Math.cos(i) ** 2, 3) },
      { label: 'Average distance from Saturn', value: `${num(this.orbit.a / 1e6, 1)} million km` },
      { label: 'Closest to Saturn', value: `${num((this.orbit.a * (1 - e)) / SATURN.rEq)} Saturn radii` },
      { label: 'One trade takes', value: `about ${num(Math.round(this.years() / 10) * 10)} years` },
    ];
  }

  protected override checks(): HTMLElement[] {
    return [
      checkCard('Does it match the sky?', 'With no Sun, the direction of the closest point would not move. With it, most moons’ directions go all the way round. In this run Kiviuq’s and Ijiraq’s only swing about 90°, as published. Over 2,000 years here:', ['', 'Eccentricity, tilt'], [
        ['Kiviuq', '0.24 to 0.53, 43° to 50°'],
        ['Ijiraq', '0.08 to 0.52, 41° to 50°'],
        ['Starting nearly round at 62°', `up to ${num(peak(62 * DEG), 2)} (theory)`],
      ]),
    ];
  }

  override clock(app: App): { label: string; value: string } {
    return { label: 'Time ', value: `${num(app.day / YEAR, app.rate < YEAR ? 1 : 0)} years` };
  }

  describe(): string {
    return `Saturn, enlarged, with a distant moon’s orbit around it, tilted by ${num(el[1]! / DEG)} degrees with eccentricity ${num(el[0]!, 2)}. ${this.caption()}`;
  }
}

/** An orbit of Kiviuq's size that would be tilted by i0 if it were round. */
const tiltedStart = (i0: number, e: number, w: number): Orbit => ({ a: KIVIUQ.a, e, w, i: Math.acos(Math.min(1, Math.cos(i0) / Math.sqrt(1 - e * e))), node: 0.6, M: 0 });
/** where the name of the level circle stands */
const REF = -20 * DEG;
const refEnd = new THREE.Vector3();
const el = new Float64Array(5);
const old = new Float64Array(5);
const tmp = new THREE.Vector3();
const tint = new THREE.Color();
const ZERO = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export const tradeStep = () =>
  new Kozai({
    id: 'trade',
    title: 'The Sun trades tilt for shape',
    body: [
      'Picture a moon 11 million km from Saturn, almost thirty times farther out than our Moon is from us. Out there the Sun’s pull counts too.',
      'Its orbit starts steep and nearly round. Over centuries the Sun pulls it flatter and, at the same time, more oval: the <b>tilt</b> goes down while the eccentricity goes up. Then it all runs backwards. One is traded for the other, and the size stays the same.',
    ],
    action: '<b>Start with less tilt.</b> Try 30°. Below about 39° there is hardly any trade left.',
    lead: 'Two real moons of Saturn live with this trade. The map shows how.',
    scene: 'trade',
    graph: false,
    notes: [
      'This is the Kozai-Lidov effect. Averaged over the moon’s and the Sun’s trips, the Sun’s tide keeps the semi-major axis and the part of the angular momentum along the normal of Saturn’s orbit. A less tilted orbit must then be a more eccentric one.',
      '=(1 − e²) cos² i = constant, &nbsp; e<sub>max</sub> = √(1 − 5/3 cos² i₀)',
      'The tilt is measured from the plane of Saturn’s path around the Sun. The picture turns slowly with the orbit, which also swivels.',
    ],
  });

export const tradeMapStep = () =>
  new Kozai({
    id: 'trade-map',
    title: 'Two moons on their islands',
    body: [
      'This map works like the one for Enceladus: round in the middle, more oval farther out, and the angle shows where the closest point lies.',
      'For an ordinary far moon the dot travels all the way round the middle, so its closest point ends up in every direction.',
      'The dots of Kiviuq and Ijiraq circle an <b>island</b> instead. The Sun still trades their tilt for shape, but the closest point only swings back and forth.',
    ],
    action: '<b>Switch between the moons.</b> Whose dot goes round the middle, and whose stays on an island?',
    lead: 'Orbits change in patterns you can map. Not everything out here does.',
    scene: 'kiviuq',
    graph: true,
    notes: [
      'The map is the plane of e cos ω and e sin ω at a fixed value of (1 − e²) cos² i. The blue curve is a level of the averaged Hamiltonian, and the dot comes from the full equations. On an island the argument of periapsis ω librates about 90° or 270°. The islands open where cos² i₀ = 3/5, at 39.2°.',
      'The angle round the map is measured along the orbit, from where it crosses the level of Saturn’s path going north.',
      '“An ordinary one” is a made-up moon with Kiviuq’s size and the same kept quantity, started off the islands.',
    ],
  });
