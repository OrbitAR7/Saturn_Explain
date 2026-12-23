import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { INK } from '../map/MapCanvas';
import { fold, SpinMap } from '../map/SpinMap';
import { ECC, lean, onMap, Spin, start, TAU } from '../physics/hyperion';
import { radiusAnomaly } from '../physics/kepler';
import { HYPERION } from '../physics/moons';
import { makeHyperion } from '../scene/hyperionBody';
import { FatLine } from '../scene/lines';
import { KM } from '../scene/saturnBody';
import { h } from '../ui/dom';
import { num } from '../ui/format';
import { checkbox, segmented, type Binding } from '../ui/widgets';
import { DEG } from './base';
import { Told, type Words } from './told';

const COLOR = INK.dot;
const TWIN = '#e8e6e0';
const SPIN = '#9fb4c4';
/** Hyperion is drawn this many times too large */
const BIGGER = 800;
const A = HYPERION.a * KM;
const AXES = new THREE.Vector3(...HYPERION.radii).multiplyScalar(KM * BIGGER);
const DAY = HYPERION.period / TAU;
const N = 181;
/** degrees by which the spin axis starts tipped over in each mode */
const TIP = { tipped: 45, free: 1, upright: 0 } as const;
/** degrees by which the twin starts turned */
const NUDGE = 0.1;
/** how far the axes stick out of the body, in half lengths of the long axis */
const OUT = 1.5;
/** the path of the long axis: samples per orbit, and how many stay in the drawing */
const BEADS = 120;
const TRAIL = 170;

type Mode = keyof typeof TIP;
type Camera = 'fixed' | 'saturn' | 'orbit';
interface Body {
  spin: Spin;
  history: { x: number; y: number }[];
  y: Float64Array;
}

class HyperionChapter extends Told {
  scenes = [
    { id: 'twin', label: 'Two nearly equal starts' },
    { id: 'sea', label: 'In the chaotic sea' },
    { id: 'once', label: 'Can it keep one face to Saturn?' },
    { id: 'twice', label: 'A steady spin' },
    { id: 'held', label: 'Spin axis held upright' },
  ];
  rates = [
    { days: 1, label: '1 d/s' },
    { days: 5, label: '5 d/s' },
    { days: 10, label: '10 d/s' },
    { days: 25, label: '25 d/s' },
    { days: 60, label: '60 d/s' },
    { days: 200, label: '200 d/s' },
  ];
  sources = [
    { text: 'Hyperion’s shape and spin model: Wisdom, Peale & Mignard 1984', href: 'https://web.mit.edu/wisdom/www/hyperion.pdf' },
    { text: 'Orbit: JPL', href: 'https://ssd.jpl.nasa.gov/sats/elem/' },
  ];
  limits = 'The map is for a Hyperion whose spin axis is held upright. The real one is free to tip over, and then six numbers describe its spin, not two, so its dots need not stay on the map’s curves. The orbit is a fixed ellipse with eccentricity 0.1, the 1984 values are used for the shape, and Titan and tides are left out. The pits and bumps on the surface are invented.';

  protected readonly map: SpinMap;
  protected override readonly starts: HTMLElement;
  private mode: Mode = 'tipped';
  private twinOn = false;
  private seed = { th: Math.PI / 2, p: 1 };
  private main!: Body;
  private twin: Body | null = null;
  /** samples of the motion taken so far, BEADS per orbit, and closest passes among them */
  private beads = 0;
  private passes = 0;
  /** the latest samples: direction of the long axis (fixed directions) and longitude on the orbit */
  private readonly path = Array.from({ length: TRAIL }, () => ({ dir: new THREE.Vector3(), f: 0 }));
  private flash = -1e9;
  private lines!: { orbit: FatLine; axis: FatLine; pole: FatLine; line: FatLine; twinAxis: FatLine; path: FatLine };
  private bodyMesh: THREE.Mesh | null = null;
  private readonly at = new THREE.Vector3();
  private readonly buf = new Float32Array(3 * N);
  private readonly col = new Float32Array(3 * N);
  private readonly tips = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  constructor(words: Words) {
    super(words);
    this.map = new SpinMap({ drag: (x, y) => this.hold(x, y), drop: () => this.release() });
    this.starts = this.buttons(
        'Places on the map',
        ['Chaotic sea', () => this.pick(Math.PI / 2, 1, 'tipped'), () => this.is(Math.PI / 2, 1)],
        ['Once per orbit', () => this.pick(0, 0.552, 'free'), () => this.is(0, 0.552)],
        ['Twice per orbit', () => this.pick(0, 2.3, 'free'), () => this.is(0, 2.3)],
    );
  }

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 260, far: 6000 });
    this.bodyMesh ??= makeHyperion(AXES, app.scene.renderer);
    this.bodyMesh.matrixAutoUpdate = false;
    add(this.bodyMesh);
    this.lines = {
      orbit: add(new FatLine(N, { color: '#57544e', width: 1.3 })),
      line: add(new FatLine(2, { color: '#63605a', width: 1.1, dashed: true, dashSize: 26, gapSize: 22 })),
      axis: add(new FatLine(2, { color: COLOR, width: 2.4 })),
      twinAxis: add(new FatLine(2, { color: TWIN, width: 2.4 })),
      pole: add(new FatLine(2, { color: SPIN, width: 2.4 })),
      path: add(new FatLine(TRAIL + 1, { vertexColors: true, width: 1.6 })),
    };
    for (let k = 0; k < N; k++) {
      const p = radiusAnomaly((k / (N - 1)) * TAU, ECC);
      this.buf.set([A * p.r * Math.cos(p.f), 0, -A * p.r * Math.sin(p.f)], 3 * k);
    }
    this.lines.orbit.set(this.buf, N);
    const near = { around: () => ({ middle: this.at, radius: 1.05 * AXES.x }) };
    const close = (k: number, on = () => true) => () => (this.cam !== 'orbit' && on() && !this.behind(this.tips[k]!) ? this.tips[k]! : null);
    app.scene.labels.add(this.words.graph ? 'long end' : 'Hyperion', close(0), 'probe', near);
    app.scene.labels.add('spin axis', close(1, () => this.words.graph), 'spin', near);
    app.scene.labels.add('the copy', close(2, () => this.twin !== null), 'twin', near);
    app.scene.labels.add('to Saturn', close(3, () => this.cam === 'fixed'), 'small', near);
    app.scene.labels.add('Hyperion', () => (this.cam === 'orbit' ? this.at : null), 'small', { place: 'below', radius: () => AXES.x });
  }

  // ----- runs -------------------------------------------------------------------------------

  private is(th: number, p: number): boolean {
    return Math.abs(this.seed.th - th) < 1e-9 && Math.abs(this.seed.p - p) < 1e-9;
  }

  private fresh(th: number, p: number): Body {
    const y = start(th, p, TIP[this.mode] * DEG);
    return { spin: new Spin(y, 0, 1e-9), history: [], y };
  }

  private set(th: number, p: number, keep = false): void {
    this.seed = { th, p };
    this.main = this.fresh(th, p);
    this.twin = this.twinOn ? this.fresh(th + NUDGE * DEG, p) : null;
    this.beads = this.passes = 0;
    this.app!.day = 0;
    if (!keep) this.beatId = null;
    this.play();
  }

  /** A start from the buttons; a spin axis held upright stays so. */
  private pick(th: number, p: number, mode: Mode): void {
    if (this.mode !== 'upright') this.mode = mode;
    this.set(th, p);
  }

  private hold(x: number, y: number): void {
    this.held = true;
    // the map is for an upright spin axis, so a start chosen on it is nearly upright
    if (this.mode === 'tipped') this.mode = 'free';
    this.set(x * DEG, y);
  }

  private release(): void {
    this.held = false;
    this.play();
    this.app!.notify();
  }

  protected beat(id: string): void {
    this.beatId = id;
    this.mode = id === 'held' ? 'upright' : id === 'once' || id === 'twice' ? 'free' : 'tipped';
    this.twinOn = id === 'twin';
    this.app!.rate = { twin: 10, once: 25, held: 60 }[id] ?? 5;
    if (id === 'once') this.set(0, 0.552, true);
    else if (id === 'twice') this.set(0, 2.3, true);
    else this.set(Math.PI / 2, 1, true);
    this.look('fixed');
  }

  // ----- camera -----------------------------------------------------------------------------

  private cam: Camera = 'fixed';
  protected views = [
    { label: 'Fixed directions', go: () => this.look('fixed') },
    { label: 'Turn with Saturn', go: () => this.look('saturn') },
    { label: 'Whole orbit', go: () => this.look('orbit') },
  ];

  private look(c: Camera): void {
    this.cam = c;
    this.frameView();
  }

  protected frameView(duration = 1.8): void {
    if (this.cam === 'orbit') this.flyTo(-12 * DEG, 40 * DEG, this.fit(1850), undefined, duration);
    else if (this.cam === 'fixed') this.flyTo(-22 * DEG, 16 * DEG, this.fit(325), undefined, duration);
    else this.flyTo(-6 * DEG, 21 * DEG, this.fit(340), tmp.set(70, 40, 0), duration);
  }

  /** Follows the motion to time t: a dot at every closest pass, a bead on the long axis's path in between. */
  private follow(t: number): void {
    for (; (this.beads * TAU) / BEADS <= t + 1e-9; this.beads++) {
      const at = (this.beads * TAU) / BEADS;
      const y = this.main.spin.to(at);
      const bead = this.path[this.beads % TRAIL]!;
      axis(y, 0, 0, bead.dir);
      bead.f = radiusAnomaly(at, ECC).f;
      if (this.beads % BEADS) continue;
      this.main.history.push(spot(y));
      this.twin?.history.push(spot(this.twin.spin.to(at)));
      this.passes++;
      this.flash = performance.now();
    }
  }

  // ----- drawing ----------------------------------------------------------------------------

  protected update(app: App): void {
    this.map.fill(app.playing || this.map.done ? 3 : 8);
    const t = this.held ? 0 : app.day / DAY;
    const all = this.twin ? [this.main, this.twin] : [this.main];
    this.follow(t);
    for (const b of all) b.y.set(b.spin.to(t));

    const o = radiusAnomaly(t, ECC);
    const centred = this.cam !== 'orbit';
    const turning = this.cam === 'saturn';
    this.note(`Hyperion is drawn ${BIGGER} times too large. Saturn and the orbit are to scale.${turning ? ' The sunlight is held still in this view.' : ''}${this.twin ? ' Of the copy, only a line along its length is drawn.' : ''}`);
    // Hyperion in the middle, with fixed directions or turned so that Saturn stays behind it
    const turnAt = (f: number) => (turning ? BEHIND - f : 0);
    const turn = turnAt(o.f);
    this.at.set(A * o.r * Math.cos(o.f), 0, -A * o.r * Math.sin(o.f));
    const origin = tmp.copy(this.at).applyAxisAngle(UP, turn);
    if (centred) origin.negate();
    else origin.set(0, 0, 0);
    app.scene.saturn.position.copy(origin);
    this.lines.orbit.object.position.copy(origin);
    this.lines.orbit.object.rotation.y = turn;
    this.lines.orbit.visible = this.cam !== 'fixed';
    if (centred) this.at.set(0, 0, 0);

    this.pose(this.bodyMesh!, this.main.y, turn);

    const long = (y: Float64Array, tip: THREE.Vector3, l: FatLine) => {
      axis(y, 0, turn, dir);
      tip.copy(this.at).addScaledVector(dir, OUT * AXES.x);
      v.copy(this.at).addScaledVector(dir, -OUT * AXES.x);
      v.toArray(this.buf, 0);
      tip.toArray(this.buf, 3);
      l.set(this.buf, 2);
    };
    long(this.main.y, this.tips[0]!, this.lines.axis);
    this.lines.twinAxis.visible = this.twin !== null;
    if (this.twin) long(this.twin.y, this.tips[2]!, this.lines.twinAxis);
    // where the end of the long axis has been
    const n = centred ? Math.min(this.beads, TRAIL) : 0;
    tint.set(COLOR);
    for (let k = 0; k < n; k++) {
      const b = this.path[(this.beads - n + k) % TRAIL]!;
      v.copy(b.dir).applyAxisAngle(UP, turnAt(b.f)).multiplyScalar(OUT * AXES.x).add(this.at).toArray(this.buf, 3 * k);
    }
    this.tips[0]!.toArray(this.buf, 3 * n);
    for (let k = 0; k <= n; k++) {
      const f = 0.05 + 0.75 * (k / Math.max(1, n)) ** 1.5;
      this.col.set([tint.r * f, tint.g * f, tint.b * f], 3 * k);
    }
    this.lines.path.set(this.buf, n ? n + 1 : 0, this.col);
    // the spin axis, from the spin vector itself
    spinAxis(this.main.y, turn, dir);
    this.at.toArray(this.buf, 0);
    this.tips[1]!.copy(this.at).addScaledVector(dir, 1.25 * AXES.x).toArray(this.buf, 3);
    this.lines.pole.set(this.buf, 2);
    this.lines.pole.visible = this.words.graph || !this.twin;
    // the line to Saturn, cut short in the fixed view; it lights up at each closest pass
    const age = (performance.now() - this.flash) / 600;
    this.lines.line.material.color.set(this.cam === 'fixed' ? '#8d9298' : '#63605a').lerp(tint.set('#e8e2d4'), Math.max(0, 1 - age));
    this.at.toArray(this.buf, 0);
    if (this.cam === 'fixed') origin.setLength(1.85 * AXES.x);
    this.tips[3]!.copy(origin);
    origin.toArray(this.buf, 3);
    this.lines.line.set(this.buf, 2);

    const now = spot(this.main.y);
    const last = this.main.history.at(-1)!;
    this.map.draw(this.held ? now : last, this.main.history, this.twin?.history ?? null, TWIN);
    this.map.setCaption(this.caption());
  }

  /** Turns a body from the orbit's axes (z up) to the scene's (y up). */
  private pose(m: THREE.Mesh, y: Float64Array, turn: number): void {
    q.set(y[1]!, y[2]!, y[3]!, y[0]!);
    m.matrix.makeRotationFromQuaternion(q).premultiply(STAND).premultiply(mat.makeRotationY(turn)).setPosition(this.at);
    m.matrixWorldNeedsUpdate = true;
  }

  /** Whether the body hides a point from the camera: does the line between them meet the ellipsoid? */
  private behind(p: THREE.Vector3): boolean {
    mat.copy(this.bodyMesh!.matrix).invert();
    const a = v.copy(this.app!.scene.camera.position).applyMatrix4(mat).divide(AXES);
    const d = dir.copy(p).applyMatrix4(mat).divide(AXES).sub(a);
    const s = Math.min(1, -a.dot(d) / d.lengthSq());
    return a.addScaledVector(d, s).lengthSq() < 0.95;
  }

  /** degrees the spin axis has tipped from upright */
  private get tipped(): number {
    return lean(this.main.y) / DEG;
  }

  private get apart(): number {
    if (!this.twin) return 0;
    axis(this.main.y, 0, 0, dir);
    axis(this.twin.y, 0, 0, v);
    return Math.acos(Math.min(1, Math.abs(dir.dot(v)))) / DEG;
  }

  private caption(): string {
    if (!this.map.done && this.words.graph) return 'Filling in the map…';
    if (this.held) return this.mode === 'upright' ? 'Let go to start here.' : 'Let go to start here, spin axis nearly upright.';
    if (this.twin) return this.apart > 20 ? `After ${num(this.app!.day / HYPERION.period, 1)} trips the two no longer agree.` : `Started ${NUDGE}° apart, now ${num(this.apart, 1)}° apart.`;
    if (this.mode === 'tipped') return 'Its axis is tipped, so its dots leave the flat map’s curves.';
    if (this.mode === 'upright') return this.sea() ? 'No pattern: this start is in the chaotic sea.' : 'The dots stay on a curve: a steady spin.';
    if (this.mode === 'free' && this.tipped > 30) return 'It has tipped over, so its dots leave the flat map’s curves.';
    return 'A new orange dot at each closest pass to Saturn.';
  }

  // ----- panel ------------------------------------------------------------------------------

  /** Whether the present start wanders: its dots spread over a wide range of spins. */
  private sea(): boolean {
    let [lo, hi] = [Infinity, -Infinity];
    for (const q of this.main.history) [lo, hi] = [Math.min(lo, q.y), Math.max(hi, q.y)];
    return this.is(Math.PI / 2, 1) || hi - lo > 0.75;
  }

  override controls(): HTMLElement[] {
    return this.words.graph ? [] : [h('button', { type: 'button', class: 'btn do', onclick: () => (this.beat('twin'), this.app!.notify()) }, 'Start both again')];
  }

  protected override knobs(_app: App, b: Binding[]): HTMLElement[] {
    return [
      segmented<Mode>(
        'Spin axis',
        [
          ['tipped', 'Starts tipped 45°'],
          ['free', 'Starts upright'],
          ['upright', 'Held upright'],
        ],
        () => this.mode,
        (m) => {
          this.mode = m;
          this.set(this.seed.th, this.seed.p);
          this.app!.notify();
        },
        b,
      ),
      checkbox(
        `Add a copy, turned by ${NUDGE}°`,
        () => this.twinOn,
        (on) => {
          this.twinOn = on;
          this.set(this.seed.th, this.seed.p);
        },
        b,
      ),
    ];
  }

  private get turns(): number {
    return Math.hypot(this.main.y[4]!, this.main.y[5]!, this.main.y[6]!);
  }

  readout(): ReadoutRow[] {
    const trips = { label: 'Trips round Saturn so far', value: num(this.app ? this.app.day / HYPERION.period : 0, 1) };
    if (this.words.graph) return [{ label: 'Spin now', value: `${num(this.turns, 1)} turns per trip`, color: COLOR }, trips];
    return [...(this.twin ? [{ label: 'The two point apart by', value: `${num(this.apart, this.apart < 10 ? 1 : 0)}°`, color: TWIN }] : []), trips];
  }

  protected override values(): ReadoutRow[] {
    return [
      { label: 'Spin now', value: `${num(this.turns, 2)} turns per orbit` },
      { label: 'Spin axis tipped over by', value: `${num(this.tipped)}°` },
    ];
  }

  describe(): string {
    return `Hyperion, enlarged, tumbling on its orbit around Saturn. It turns ${num(Math.hypot(this.main.y[4]!, this.main.y[5]!, this.main.y[6]!), 1)} times per orbit and has tipped over by ${num(this.tipped)} degrees. The map has one dot for each of ${num(this.passes)} closest passes.`;
  }
}

/** where Hyperion stands, seen from Saturn, when the view turns with it */
const BEHIND = -97 * DEG;
const UP = new THREE.Vector3(0, 1, 0);
const STAND = new THREE.Matrix4().makeRotationX(-Math.PI / 2);
const mat = new THREE.Matrix4();
const q = new THREE.Quaternion();
const v = new THREE.Vector3();
const dir = new THREE.Vector3();
const tmp = new THREE.Vector3();
const tint = new THREE.Color();

function spot(y: Float64Array): { x: number; y: number } {
  const m = onMap(y);
  return { x: fold(m.th), y: m.p };
}

/** One of the body's axes in the scene. */
function axis(y: Float64Array, k: 0 | 1 | 2, turn: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0).applyQuaternion(q.set(y[1]!, y[2]!, y[3]!, y[0]!)).applyMatrix4(STAND).applyAxisAngle(UP, turn);
}

function spinAxis(y: Float64Array, turn: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(y[4]!, y[5]!, y[6]!).normalize().applyQuaternion(q.set(y[1]!, y[2]!, y[3]!, y[0]!)).applyMatrix4(STAND).applyAxisAngle(UP, turn);
}

export const tumbleStep = () =>
  new HyperionChapter({
    id: 'tumble',
    title: 'Even a spin can be scrambled',
    body: [
      'This time the orbit stays and the spin changes. Hyperion is a moon shaped like a potato. On its oval orbit Saturn’s pull twists it now harder, now softer, so it tumbles.',
      'Here Hyperion and an exact copy start just <b>0.1°</b> apart. For a trip or two they agree. After about three they point different ways.',
      'This is <b>chaos</b>: a difference too small to see grows until nobody can say what comes next.',
    ],
    action: '<b>Start both again</b> and watch the two lines. When do they part?',
    lead: 'Is every way of spinning chaotic? A map can tell.',
    scene: 'twin',
    graph: false,
    notes: [
      'Hyperion’s orbit itself is regular here; only its rotation is chaotic. Saturn’s gravity gradient exerts a torque on the three unequal axes, and with an eccentricity of 0.1 the torque varies along the orbit. The gap between nearby starts grows e-fold in roughly one to three orbits. Wisdom, Peale and Mignard gave about two in 1984.',
      'Both copies start with the spin axis tipped by 45°. When exactly they part depends on the start.',
    ],
  });

export const tumbleMapStep = () =>
  new HyperionChapter({
    id: 'tumble-map',
    title: 'Order and chaos, side by side',
    body: [
      'Once per trip, at Hyperion’s closest point to Saturn, this map adds one dot. Left to right is where its long end points. Up and down is how fast it spins, which is what Saturn’s pull changes.',
      'A steady spin puts its dots on a smooth curve. In the grey cloud, the <b>chaotic sea</b>, one single motion scatters its dots everywhere.',
      'For this map, Hyperion can spin but not tip over.',
    ],
    action: '<b>Tap a smooth blue curve</b> near the top, then a spot in the grey cloud. Watch where the orange dots land.',
    lead: 'So what does all of this add up to?',
    scene: 'held',
    graph: true,
    notes: [
      'This is a surface of section for a spin axis held at right angles to the orbit. The real Hyperion is free to tip over, and even facing Saturn steadily turns out to be unstable to that. Six numbers then describe its spin, not two, so its dots need not stay on these curves. The switch below lets it go.',
    ],
  });
