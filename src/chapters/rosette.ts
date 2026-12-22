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
import { segmented, type Binding } from '../ui/widgets';
import { ChapterBase, checkCard, DEG } from './base';
import { GLYPHS } from './glyphs';

const COLOR = INK.dot;
const UNIT = R * KM;
/** points drawn per loop, and most loops kept in the drawing */
const PER = 90;
const LOOPS = 900;
const RP = 2.36;
const RA = 5.6;

type Flat = 0 | 1 | 20;

class RosetteChapter extends ChapterBase {
  id = 'rosette';
  title = 'The rosette';
  glyph = GLYPHS.rosette;
  body = [
    'Around a perfect sphere an orbit closes: the probe comes back to where it started and repeats the same ellipse for ever.',
    'Saturn is not a sphere. It spins fast and bulges at the equator, so gravity there is a little stronger close in. The probe swings round <b>slightly more than one full turn</b> between one close pass and the next, and the ellipse slowly turns into a rosette.',
    'The map keeps only the distance and how fast it changes, the radial speed. There the path <b>closes every time</b>. What fails to close is the angle, which the map leaves out. <b>Drag the point</b> to try other orbits.',
  ];
  beats = [
    { id: 'petals', label: 'See the turning (20×)' },
    { id: 'real', label: 'The real Saturn' },
    { id: 'full', label: 'Draw the whole rosette' },
    { id: 'sphere', label: 'If Saturn were a sphere' },
  ];
  rates = [
    { days: 0.4, label: '10 h/s' },
    { days: 1.5, label: '1.5 d/s' },
    { days: 10, label: '10 d/s' },
    { days: 40, label: '40 d/s' },
  ];
  sources = [
    { text: 'Saturn’s mass and flattening (J2): Cooper et al. 2015', href: 'https://arxiv.org/abs/1406.6492' },
    { text: 'Precession of Prometheus and Pandora: JPL', href: 'https://ssd.jpl.nasa.gov/sats/elem/' },
    { text: 'Ring edges: NASA fact sheet', href: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/satringfact.html' },
  ];
  limits = 'The probe stays in the plane of the rings. The run has Saturn’s flattening (J2) but not the smaller terms J4 and J6, the moons or the Sun. The table below the live values does include J4 and J6. The map is for one angular momentum, the one this orbit starts with.';

  readonly map: WellMap;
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

  constructor() {
    super();
    this.map = new WellMap(
      { drag: (r, v) => this.hold(r, v), drop: () => this.release() },
      this.buttons(
        ['Oval orbit', () => this.reset(), () => Math.abs(this.orbit.rp - RP) < 1e-6],
        ['Nearly round', () => this.begin(roundRadius(this.h, this.j) * 1.04, 0), () => this.orbit.ra / this.orbit.rp < 1.12],
        ['Wide', () => this.begin(8.9, 0), () => this.orbit.ra > 8.5],
      ),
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
    app.scene.labels.add('closest point', () => (this.lines.apse.object.visible ? this.apse(tmp2) : null), 'small', { around: () => ({ middle: app.scene.saturn.position, radius: 0 }) });
  }

  // ----- runs -------------------------------------------------------------------------------

  private setFlat(f: Flat): void {
    this.flat = f;
    this.j = J2 * f;
    this.h = momentum(RP, RA, this.j);
    this.map.setup(this.h, this.j, roundRadius(this.h, this.j));
    this.note(f === 20 ? 'True sizes and distances. Saturn’s flattening pulls 20× harder here than it really does.' : 'True sizes and distances. The probe is a point of light.');
  }

  private reset(): void {
    this.begin(RP, 0, 0);
  }

  /** Starts a run at distance r with radial speed v, at the present longitude unless told otherwise. */
  private begin(r: number, v: number, th = this.longitude()): void {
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
    if (this.beatId === 'full') this.app!.rate = 1.5;
    this.beatId = null;
    this.begin(r, v / SPEED);
  }

  private release(): void {
    this.held = false;
    this.play();
    this.app!.notify();
  }

  beat(id: string): void {
    const app = this.app!;
    this.beatId = id;
    this.setFlat(id === 'petals' ? 20 : id === 'sphere' ? 0 : 1);
    this.reset();
    app.rate = id === 'full' ? 40 : 1.5;
    this.play();
    this.look(id === 'full' ? 'above' : 'side');
  }

  // ----- camera -----------------------------------------------------------------------------

  private cam: 'side' | 'above' | 'low' = 'side';
  cameraViews = [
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
    this.flyTo(-8 * DEG, up * DEG, this.fit((this.cam === 'above' ? 1.06 : 1.12) * RA * UNIT), undefined, duration);
  }

  // ----- drawing ----------------------------------------------------------------------------

  private put(r: number, th: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(r * UNIT * Math.cos(th), 0, -r * UNIT * Math.sin(th));
  }

  private apse(out: THREE.Vector3): THREE.Vector3 {
    const k = Math.round((this.t0 + this.elapsed / DAYS) / this.orbit.period);
    return this.put(this.orbit.rp, this.th0 + k * this.orbit.turn, out);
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
    if (this.held) return `One loop turns this orbit by ${num(this.extra, 2)}°.`;
    if (this.flat === 0) return 'A sphere: the map closes, and the orbit closes too.';
    return `Loop ${num(Math.floor(loops) + 1)}: the map repeats, the orbit has turned ${num(Math.floor(loops) * this.extra, this.extra > 3 ? 0 : 1)}°.`;
  }

  // ----- panel ------------------------------------------------------------------------------

  override controls(_app: App, b: Binding[]): HTMLElement[] {
    return [
      segmented<Flat>(
        'Saturn’s flattening',
        [
          [0, 'None'],
          [1, 'Real'],
          [20, '20×'],
        ],
        () => this.flat,
        (f) => {
          this.beatId = null;
          this.setFlat(f);
          this.reset();
          this.app!.notify();
        },
        b,
      ),
    ];
  }

  readout(): ReadoutRow[] {
    const p = this.state();
    const loops = this.extra > 0.01 ? 360 / this.extra : Infinity;
    return [
      { label: 'Distance', value: `${num(p.r, 2)} Saturn radii`, color: COLOR },
      { label: 'Turn per loop', value: `${num(this.orbit.turn / DEG, 2)}°` },
      { label: 'One loop takes', value: duration(this.orbit.period * DAYS) },
      { label: 'Full rosette after', value: Number.isFinite(loops) ? `${num(loops)} loops` : 'never' },
    ];
  }

  extras(): HTMLElement {
    const row = (name: string, m: { a: number; apsis: number }): [string, string] => [`${name}: ${num(360 / apsidalRate(m.a) / 365.25, 3)} years`, `${num(m.apsis, 3)} years`];
    return checkCard('Does it match the sky?', 'Two small moons beside the rings are on slightly oval orbits, and those turn as well. Time for one full turn:', ['From Saturn’s flattening', 'Measured (JPL)'], [row('Prometheus', PROMETHEUS), row('Pandora', PANDORA)]);
  }

  clock(app: App): { label: string; value: string } {
    return { label: 'T+ ', value: app.day < 100 ? duration(app.day) : `${num(app.day)} d` };
  }

  frameName(): string {
    return 'A probe in the plane of the rings';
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

export const rosetteChapter = () => new RosetteChapter();
