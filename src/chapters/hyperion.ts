import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { fold, SpinMap } from '../map/SpinMap';
import { ECC, lean, onMap, Spin, start, TAU } from '../physics/hyperion';
import { radiusAnomaly } from '../physics/kepler';
import { HYPERION } from '../physics/moons';
import { makeHyperion } from '../scene/hyperionBody';
import { FatLine } from '../scene/lines';
import { KM } from '../scene/saturnBody';
import { num } from '../ui/format';
import { checkbox, segmented, type Binding } from '../ui/widgets';
import { ChapterBase, DEG } from './base';
import { GLYPHS } from './glyphs';

const COLOR = '#ffd08a';
const TWIN = '#8fd6ff';
/** Hyperion is drawn this many times too large */
const BIGGER = 800;
const A = HYPERION.a * KM;
const AXES = new THREE.Vector3(...HYPERION.radii).multiplyScalar(KM * BIGGER);
const DAY = HYPERION.period / TAU;
const N = 181;
/** degrees by which the free Hyperion starts tipped over, and by which the twin starts turned */
const TIP = 1;
const NUDGE = 0.1;

type Mode = 'free' | 'upright';
interface Body {
  spin: Spin;
  history: { x: number; y: number }[];
  y: Float64Array;
}

class HyperionChapter extends ChapterBase {
  id = 'hyperion';
  title = 'The moon that tumbles';
  glyph = GLYPHS.hyperion;
  body = [
    'Our Moon always shows us the same face. Hyperion can’t. It is shaped like a potato, and its oval orbit keeps changing how hard Saturn twists it. Its spin is <b>chaotic</b>: nobody can say which way it will point a year from now.',
    'Look once per orbit, at the closest pass. The map marks where the long axis points and how fast it turns. Smooth curves are steady spins. The scattered dots are <b>one single motion</b> that wanders everywhere in the sea.',
    '<b>Click or drag</b> to start Hyperion in another way.',
  ];
  beats = [
    { id: 'sea', label: 'In the chaotic sea' },
    { id: 'twin', label: 'Two nearly equal starts' },
    { id: 'once', label: 'Can it keep one face to Saturn?' },
    { id: 'twice', label: 'A steady spin' },
  ];
  rates = [
    { days: 1, label: '1 d/s' },
    { days: 5, label: '5 d/s' },
    { days: 25, label: '25 d/s' },
    { days: 200, label: '200 d/s' },
  ];
  sources = [
    { text: 'Hyperion’s shape and spin model: Wisdom, Peale & Mignard 1984', href: 'https://web.mit.edu/wisdom/www/hyperion.pdf' },
    { text: 'Orbit: JPL', href: 'https://ssd.jpl.nasa.gov/sats/elem/' },
  ];
  limits = 'The map is for a Hyperion whose spin axis is held upright. The real one is free to tip over, and then six numbers describe its spin, not two, so its dots need not stay on the map’s curves. The orbit is a fixed ellipse with eccentricity 0.1, the 1984 values are used for the shape, and Titan and tides are left out. The pits and bumps on the surface are invented.';

  readonly map: SpinMap;
  private mode: Mode = 'free';
  private twinOn = false;
  private seed = { th: Math.PI / 2, p: 1 };
  private main!: Body;
  private twin: Body | null = null;
  /** orbits already marked on the map */
  private passes = 0;
  private flash = -1e9;
  private lines!: { orbit: FatLine; axis: FatLine; pole: FatLine; line: FatLine; twinAxis: FatLine };
  private bodyMesh: THREE.Mesh | null = null;
  private twinMesh: THREE.Mesh | null = null;
  private readonly at = new THREE.Vector3();
  private readonly buf = new Float32Array(3 * N);
  private readonly tips = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  constructor() {
    super();
    this.map = new SpinMap(
      { drag: (x, y) => this.hold(x, y), drop: () => this.release() },
      this.buttons(
        ['Chaotic sea', () => this.set(Math.PI / 2, 1), () => this.is(Math.PI / 2, 1)],
        ['Once per orbit', () => this.set(0, 0.552), () => this.is(0, 0.552)],
        ['Twice per orbit', () => this.set(0, 2.3), () => this.is(0, 2.3)],
      ),
    );
  }

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 260, far: 6000 });
    this.bodyMesh ??= makeHyperion(AXES, app.scene.renderer);
    this.twinMesh ??= makeHyperion(AXES, app.scene.renderer, '#8ec4ff');
    for (const m of [this.bodyMesh, this.twinMesh]) {
      m.matrixAutoUpdate = false;
      add(m);
    }
    this.lines = {
      orbit: add(new FatLine(N, { color: '#5d5140', width: 1.3 })),
      line: add(new FatLine(2, { color: '#6b5a44', width: 1.1, dashed: true, dashSize: 26, gapSize: 22 })),
      axis: add(new FatLine(2, { color: COLOR, width: 2.4 })),
      twinAxis: add(new FatLine(2, { color: TWIN, width: 2.4 })),
      pole: add(new FatLine(2, { color: '#ff8f6a', width: 2.4 })),
    };
    for (let k = 0; k < N; k++) {
      const p = radiusAnomaly((k / (N - 1)) * TAU, ECC);
      this.buf.set([A * p.r * Math.cos(p.f), 0, -A * p.r * Math.sin(p.f)], 3 * k);
    }
    this.lines.orbit.set(this.buf, N);
    app.scene.labels.add('long axis', () => this.tips[0]!, 'probe');
    app.scene.labels.add('spin axis', () => this.tips[1]!, 'spin');
    app.scene.labels.add('twin', () => (this.twin ? this.tips[2]! : null), 'twin');
    app.scene.labels.add('Hyperion', () => (this.cam === 'orbit' ? this.at : null), 'small', { place: 'below', radius: () => AXES.x });
  }

  // ----- runs -------------------------------------------------------------------------------

  private is(th: number, p: number): boolean {
    return Math.abs(this.seed.th - th) < 1e-9 && Math.abs(this.seed.p - p) < 1e-9;
  }

  private fresh(th: number, p: number): Body {
    const y = start(th, p, this.mode === 'free' ? TIP * DEG : 0);
    return { spin: new Spin(y, 0, 1e-9), history: [], y };
  }

  private set(th: number, p: number, keep = false): void {
    this.seed = { th, p };
    this.main = this.fresh(th, p);
    this.twin = this.twinOn ? this.fresh(th + NUDGE * DEG, p) : null;
    this.passes = 0;
    this.app!.day = 0;
    if (!keep) this.beatId = null;
    this.play();
  }

  private hold(x: number, y: number): void {
    this.held = true;
    this.set(x * DEG, y);
  }

  private release(): void {
    this.held = false;
    this.play();
    this.app!.notify();
  }

  beat(id: string): void {
    this.beatId = id;
    this.mode = 'free';
    this.twinOn = id === 'twin';
    this.app!.rate = id === 'twin' || id === 'once' ? 25 : 5;
    if (id === 'once') this.set(0, 0.552, true);
    else if (id === 'twice') this.set(0, 2.3, true);
    else this.set(Math.PI / 2, 1, true);
    this.look('ride');
  }

  // ----- camera -----------------------------------------------------------------------------

  private cam: 'ride' | 'near' | 'orbit' = 'ride';
  cameraViews = [
    { label: 'Ride along', go: () => this.look('ride') },
    { label: 'Close', go: () => this.look('near') },
    { label: 'Whole orbit', go: () => this.look('orbit') },
  ];

  private look(c: 'ride' | 'near' | 'orbit'): void {
    this.cam = c;
    this.frameView();
  }

  protected frameView(duration = 1.8): void {
    if (this.cam === 'orbit') this.flyTo(-12 * DEG, 40 * DEG, this.fit(1850), undefined, duration);
    else if (this.cam === 'near') this.flyTo(-22 * DEG, 16 * DEG, this.fit(205), undefined, duration);
    else this.flyTo(-6 * DEG, 21 * DEG, this.fit(340), tmp.set(70, 40, 0), duration);
  }

  // ----- drawing ----------------------------------------------------------------------------

  protected update(app: App): void {
    this.map.fill(app.playing || this.map.done ? 3 : 8);
    const t = this.held ? 0 : app.day / DAY;
    const all = this.twin ? [this.main, this.twin] : [this.main];
    // every closest pass on the way there leaves a dot
    while (this.passes <= t / TAU + 1e-9) {
      for (const b of all) b.history.push(spot(b.spin.to(this.passes * TAU)));
      this.passes++;
      this.flash = performance.now();
    }
    for (const b of all) b.y.set(b.spin.to(t));

    const o = radiusAnomaly(t, ECC);
    const ride = this.cam !== 'orbit';
    this.note(`Hyperion is drawn ${BIGGER} times too large. Saturn and the orbit are to scale.${ride ? ' The sunlight is held still in this view.' : ''}`);
    // riding along, Hyperion stays in the middle and Saturn stays behind it
    const turn = ride ? BEHIND - o.f : 0;
    this.at.set(A * o.r * Math.cos(o.f), 0, -A * o.r * Math.sin(o.f));
    const origin = tmp.copy(this.at).applyAxisAngle(UP, turn);
    if (ride) origin.negate();
    else origin.set(0, 0, 0);
    app.scene.saturn.position.copy(origin);
    this.lines.orbit.object.position.copy(origin);
    this.lines.orbit.object.rotation.y = turn;
    if (ride) this.at.set(0, 0, 0);

    this.pose(this.bodyMesh!, this.main.y, turn);
    this.twinMesh!.visible = this.twin !== null;
    if (this.twin) this.pose(this.twinMesh!, this.twin.y, turn);

    const long = (y: Float64Array, tip: THREE.Vector3, l: FatLine) => {
      axis(y, 0, turn, dir);
      tip.copy(this.at).addScaledVector(dir, 1.5 * AXES.x);
      v.copy(this.at).addScaledVector(dir, -1.5 * AXES.x);
      v.toArray(this.buf, 0);
      tip.toArray(this.buf, 3);
      l.set(this.buf, 2);
    };
    long(this.main.y, this.tips[0]!, this.lines.axis);
    this.lines.twinAxis.visible = this.twin !== null;
    if (this.twin) long(this.twin.y, this.tips[2]!, this.lines.twinAxis);
    // the spin axis, from the spin vector itself
    spinAxis(this.main.y, turn, dir);
    this.at.toArray(this.buf, 0);
    this.tips[1]!.copy(this.at).addScaledVector(dir, 1.25 * AXES.x).toArray(this.buf, 3);
    this.lines.pole.set(this.buf, 2);
    // the line to Saturn lights up at each closest pass
    const age = (performance.now() - this.flash) / 600;
    this.lines.line.material.color.set('#6b5a44').lerp(tint.set('#fff0d0'), Math.max(0, 1 - age));
    this.at.toArray(this.buf, 0);
    origin.toArray(this.buf, 3);
    this.lines.line.set(this.buf, 2);

    const now = spot(this.main.y);
    const last = this.main.history.at(-1)!;
    this.map.draw(this.held ? now : last, this.main.history, COLOR, this.twin?.history ?? null);
    this.map.setCaption(this.caption());
  }

  /** Turns a body from the orbit's axes (z up) to the scene's (y up). */
  private pose(m: THREE.Mesh, y: Float64Array, turn: number): void {
    q.set(y[1]!, y[2]!, y[3]!, y[0]!);
    m.matrix.makeRotationFromQuaternion(q).premultiply(STAND).premultiply(mat.makeRotationY(turn)).setPosition(this.at);
    m.matrixWorldNeedsUpdate = true;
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
    if (!this.map.done) return 'Filling in the map…';
    if (this.held) return 'Let go to start here.';
    if (this.twin) return this.apart > 20 ? `After ${num(this.app!.day / HYPERION.period, 1)} orbits the two no longer agree.` : `Started ${NUDGE}° apart, now ${num(this.apart, 1)}° apart.`;
    if (this.mode === 'free' && this.tipped > 30) return 'It has tipped over, so its dots leave the flat map’s curves.';
    return 'A new white dot at each closest pass to Saturn.';
  }

  // ----- panel ------------------------------------------------------------------------------

  override controls(_app: App, b: Binding[]): HTMLElement[] {
    return [
      segmented<Mode>(
        'Spin axis',
        [
          ['free', 'Free, as in space'],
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
        `Add a twin, turned by ${NUDGE}°`,
        () => this.twinOn,
        (on) => {
          this.twinOn = on;
          this.set(this.seed.th, this.seed.p);
        },
        b,
      ),
    ];
  }

  readout(): ReadoutRow[] {
    const w = Math.hypot(this.main.y[4]!, this.main.y[5]!, this.main.y[6]!);
    return [
      { label: 'Spin now', value: `${num(w, 2)} turns per orbit`, tag: 'live', color: COLOR },
      { label: 'Tipped over by', value: `${num(this.tipped)}°`, tag: 'live', color: '#ff8f6a' },
      { label: 'Orbits so far', value: num(this.app ? this.app.day / HYPERION.period : 0, 1), tag: 'live' },
      ...(this.twin ? [{ label: 'Twin points off by', value: `${num(this.apart, 1)}°`, tag: 'live' as const, color: TWIN }] : []),
    ];
  }

  clock(app: App): { label: string; value: string } {
    return { label: 'T+ ', value: `${num(app.day, app.rate < 25 ? 1 : 0)} d` };
  }

  frameName(): string {
    return this.cam === 'orbit' ? 'Hyperion’s orbit, seen from outside' : 'Riding along with Hyperion, Saturn stays behind it';
  }

  describe(): string {
    return `Hyperion, enlarged, tumbling on its orbit around Saturn. It turns ${num(Math.hypot(this.main.y[4]!, this.main.y[5]!, this.main.y[6]!), 1)} times per orbit and has tipped over by ${num(this.tipped)} degrees. The map has one dot for each of ${num(this.passes)} closest passes.`;
  }
}

/** where Hyperion stands, seen from Saturn, when the view rides along */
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

export const hyperionChapter = () => new HyperionChapter();
