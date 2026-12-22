import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import { INK } from '../map/MapCanvas';
import { VelocityMap, type VelocityView } from '../map/VelocityMap';
import { circleOf, eccentricity, periapsis, planarAdvance, planarAt, planarFrom, semiMajor, type Planar } from '../physics/kepler';
import { DAY, SATURN } from '../physics/saturn';
import { FatLine } from '../scene/lines';
import { marker } from '../scene/markers';
import { Ribbon } from '../scene/ribbon';
import { KM } from '../scene/saturnBody';
import { h } from '../ui/dom';
import { duration, num } from '../ui/format';
import { ChapterBase, DEG } from './base';
import { GLYPHS } from './glyphs';

const GM = SATURN.gm;
const R = SATURN.rEq;
const PROBE = INK.dot;
const ORBIT = '#94b3c4';
/** the orbit's plane, tipped up from the rings by this much */
const TIP = 28 * DEG;
const P = new THREE.Vector3(1, 0, 0);
const Q = new THREE.Vector3(0, Math.sin(TIP), -Math.cos(TIP));
const NORMAL = new THREE.Vector3().crossVectors(P, Q);
/** the velocity arrow, scene units per km/s */
const ARROW = 15;
const N = 361;
const SPOKES = 24;
const FAMILY = [0, 0.15, 0.3, 0.45, 0.6, 0.72, 0.82];

/** Periapsis at 3 and apoapsis at 12 Saturn radii, closest on the right. */
const first = (): Planar => {
  const [rp, ra] = [3 * R, 12 * R];
  return { gm: GM, h: Math.sqrt((2 * GM * rp * ra) / (rp + ra)), ex: (ra - rp) / (ra + rp), ey: 0 };
};

class Hodograph extends ChapterBase {
  id = 'hodograph';
  title = 'The hidden circle';
  glyph = GLYPHS.hodograph;
  body = [
    'A probe goes round Saturn on an ellipse. It races past the planet and dawdles far out, so its speed and direction change all the time.',
    'Now draw only its velocity, as an arrow from one fixed point: its length is the speed. The tip of the arrow runs around <b>a perfect circle</b>. This is true for every ellipse, however stretched. Only the circle’s size and place change.',
    '<b>Drag the point</b> to give the probe another velocity where it is. The circle and the orbit change together.',
  ];
  beats = [
    { id: 'orbit', label: 'One orbit' },
    { id: 'why', label: 'Why a circle?' },
    { id: 'family', label: 'Same energy, other shapes' },
    { id: 'round', label: 'A round orbit' },
  ];
  rates = [
    { days: 0.1, label: '2.4 h/s' },
    { days: 0.3, label: '7 h/s' },
    { days: 1, label: '1 d/s' },
  ];
  sources = [
    { text: 'Saturn’s mass: Cooper et al. 2015', href: 'https://arxiv.org/abs/1406.6492' },
    { text: 'Saturn’s size: NASA fact sheet', href: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/saturnfact.html' },
  ];
  limits = 'Saturn is a single point of mass here. Its flattening, its moons and the Sun are left out, and the rings do not stop the probe. The next chapter puts the flattening back, and the circle is then only nearly right. On the map, x is the direction from Saturn to the first orbit’s closest point, and y is a quarter turn further along the orbit.';

  readonly map: VelocityMap;
  private orbit = first();
  private th = 0;
  /** angle covered since the last change */
  private swept = 0;
  private lastDay = 0;
  private crashed = false;
  private lines!: { path: FatLine; halo: Ribbon; trail: Ribbon; arrow: FatLine; spoke: FatLine; fan: THREE.LineSegments; family: FatLine[] };
  private readonly probe = marker(PROBE, 0.04, 1);
  private readonly buf = new Float32Array(3 * N);
  private key = '';

  constructor() {
    super();
    this.map = new VelocityMap(
      { drag: (u, v) => this.hold(u, v), drop: () => this.release() },
      this.buttons(
        ['Oval orbit', () => this.set(first()), () => Math.abs(eccentricity(this.orbit) - 0.6) < 1e-6],
        ['Round orbit', () => this.beat('round'), () => eccentricity(this.orbit) < 1e-6],
        ['Very stretched', () => this.set({ gm: GM, h: Math.sqrt(GM * 8 * R * (1 - 0.85 ** 2)), ex: 0.85, ey: 0 }), () => Math.abs(eccentricity(this.orbit) - 0.85) < 1e-6],
      ),
    );
  }

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 90, far: 5200 });
    const fan = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: ORBIT, transparent: true, opacity: 0.38, depthWrite: false }));
    fan.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPOKES * 6), 3));
    fan.frustumCulled = false;
    this.lines = {
      halo: add(new Ribbon(N, 0)),
      path: add(new FatLine(N, { color: new THREE.Color(ORBIT).multiplyScalar(0.6), width: 1.6 })),
      trail: add(new Ribbon(120, 1)),
      spoke: add(new FatLine(2, { color: '#5f5c56', width: 1 })),
      arrow: add(new FatLine(6, { color: PROBE, width: 3.2 })),
      fan: add(fan),
      family: FAMILY.map((e) => add(new FatLine(N, { color: familyColor(e, 0.8), width: 1.3 }))),
    };
    for (const l of [this.lines.halo, this.lines.path, this.lines.trail, this.lines.arrow, ...this.lines.family]) l.object.renderOrder = 3;
    add(this.probe);
    const v = new THREE.Vector3();
    app.scene.labels.add('probe', () => this.probe.position, 'probe', { place: 'above', radius: () => 9 });
    app.scene.labels.add('velocity', () => this.tip(v), 'probe', { around: () => ({ middle: this.probe.position, radius: 0 }) });
    this.note('True sizes and distances. The probe is a point of light.');
  }

  private place(o: Planar, th: number, out: THREE.Vector3): THREE.Vector3 {
    const s = planarAt(o, th);
    return out.copy(P).multiplyScalar(s.x * KM).addScaledVector(Q, s.y * KM);
  }

  private tip(out: THREE.Vector3): THREE.Vector3 {
    const s = planarAt(this.orbit, this.th);
    return this.place(this.orbit, this.th, out).addScaledVector(P, s.u * ARROW).addScaledVector(Q, s.v * ARROW);
  }

  private set(o: Planar, th = this.th): void {
    this.orbit = o;
    this.th = th;
    this.swept = 0;
    this.crashed = false;
    this.hideCard();
    this.play();
  }

  private hold(u: number, v: number): void {
    const s = planarAt(this.orbit, this.th);
    // keep it bound, and never pointing straight at Saturn
    const k = Math.min(1, (0.965 * Math.sqrt((2 * GM) / s.r)) / (Math.hypot(u, v) || 1));
    u *= k;
    v *= k;
    const [c, n] = [Math.cos(this.th), Math.sin(this.th)];
    let vt = v * c - u * n;
    const vr = u * c + v * n;
    const least = 0.12 * Math.sqrt(GM / s.r);
    if (Math.abs(vt) < least) vt = vt < 0 ? -least : least;
    this.held = true;
    if (this.beatId !== 'why') this.beatId = null;
    this.set(planarFrom(GM, s.x, s.y, vr * c - vt * n, vr * n + vt * c));
  }

  private release(): void {
    this.held = false;
    this.app!.notify();
  }

  beat(id: string): void {
    const app = this.app!;
    this.beatId = id;
    app.rate = id === 'why' ? 0.1 : 0.3;
    if (id === 'round') {
      const s = planarAt(this.orbit, this.th);
      const a = semiMajor(first());
      // same size as the first orbit, from where the probe is now
      const th = Math.atan2(s.y, s.x);
      this.set({ gm: GM, h: Math.sqrt(GM * a), ex: 0, ey: 0 }, th);
    } else this.set(first(), id === 'orbit' ? -1.9 : this.th);
    this.look(id === 'why' ? 'above' : 'side');
  }

  // ----- camera -----------------------------------------------------------------------------

  private cam: 'side' | 'above' | 'ride' = 'side';
  cameraViews = [
    { label: 'Orbit', go: () => this.look('side') },
    { label: 'Face on', go: () => this.look('above') },
    { label: 'Saturn', go: () => this.look('ride') },
  ];

  private look(c: 'side' | 'above' | 'ride'): void {
    this.cam = c;
    this.frameView();
  }

  protected frameView(duration = 1.8): void {
    if (this.cam === 'ride') return this.flyTo(-12 * DEG, 20 * DEG, this.fit(210), undefined, duration);
    // the middle of the first ellipse
    const mid = P.clone().multiplyScalar(-4.0 * R * KM);
    const tall = this.app!.scene.freeAspect < 1;
    if (this.cam === 'above') this.flyTo(0, 90 * DEG - TIP, this.fit(520), mid, duration);
    else this.flyTo(-16 * DEG, tall ? 44 * DEG : 34 * DEG, this.fit(tall ? 500 : 545), mid, duration);
  }

  // ----- drawing ----------------------------------------------------------------------------

  protected update(app: App): void {
    const L = this.lines;
    const o = this.orbit;
    const dt = app.day - this.lastDay;
    this.lastDay = app.day;
    if (!this.held && !this.crashed && dt > 0) {
      const next = planarAdvance(o, this.th, dt * DAY);
      const step = Math.abs(next - this.th - 2 * Math.PI * Math.round((next - this.th) / (2 * Math.PI)));
      this.swept = Math.min(4, this.swept + step);
      this.th = next;
      if (planarAt(o, next).r < R) {
        this.crashed = true;
        this.showCard('Into the clouds', 'This orbit dips below Saturn’s cloud tops. Drag the point out of the red band to try again.');
      }
    }
    const s = planarAt(o, this.th);
    this.place(o, this.th, this.probe.position);

    const key = `${o.h},${o.ex},${o.ey},${this.beatId}`;
    if (key !== this.key) {
      this.key = key;
      this.path(o);
      const hit = periapsis(o) < R;
      this.lines.path.material.color.set(hit ? '#c4806a' : ORBIT).multiplyScalar(0.6);
      const showFamily = this.beatId === 'family';
      const a = semiMajor(o);
      const w = Math.atan2(o.ey, o.ex);
      L.family.forEach((l, k) => {
        l.visible = showFamily;
        if (showFamily) {
          const e = FAMILY[k]!;
          this.fill({ gm: GM, h: Math.sqrt(GM * a * (1 - e * e)), ex: e * Math.cos(w), ey: e * Math.sin(w) });
          l.set(this.buf, N);
        }
      });
      L.fan.visible = this.beatId === 'why';
      const pos = L.fan.geometry.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < SPOKES; k++) {
        this.place(o, (2 * Math.PI * k) / SPOKES, tmp);
        pos.setXYZ(2 * k, 0, 0, 0);
        pos.setXYZ(2 * k + 1, tmp.x, tmp.y, tmp.z);
      }
      pos.needsUpdate = true;
    }
    const dir = Math.sign(o.h);
    const n = this.held ? 0 : Math.min(120, 2 + Math.floor(this.swept / 0.02));
    for (let i = 0; i < n; i++) this.place(o, this.th - 0.02 * i * dir, tmp).toArray(this.buf, 3 * i);
    const f = (i: number) => 1 - i / Math.max(1, n - 1);
    const size = 1 + s.r / (6 * R);
    L.trail.set(this.buf, n, tint.set(PROBE), (i) => size * (0.8 + 2.1 * f(i)), (i) => f(i) ** 1.3, { up: NORMAL });

    // the velocity arrow, with its head in the orbit's plane
    const base = this.probe.position;
    const tip = this.tip(new THREE.Vector3());
    const along = tmp.copy(tip).sub(base).normalize();
    const side = new THREE.Vector3().crossVectors(NORMAL, along);
    const len = Math.min(16, 0.4 * tip.distanceTo(base));
    const back = tip.clone().addScaledVector(along, -len);
    [base, tip, back.clone().addScaledVector(side, 0.45 * len), tip, back.clone().addScaledVector(side, -0.45 * len)].forEach((p, i) => p.toArray(this.buf, 3 * i));
    L.arrow.set(this.buf, 5);
    [ZERO, base].forEach((p, i) => p.toArray(this.buf, 3 * i));
    L.spoke.set(this.buf, 2);

    const vr = 2 * GM * (1 / R - 1 / s.r);
    const a = semiMajor(o);
    const w = Math.atan2(o.ey, o.ex);
    const view: VelocityView = {
      u: s.u,
      v: s.v,
      circle: circleOf(o),
      at: (th) => {
        const p = planarAt(o, th);
        return [p.u, p.v];
      },
      th: this.th,
      dir,
      swept: this.swept,
      marks: this.beatId === 'why' ? SPOKES : 0,
      family: this.beatId === 'family' ? FAMILY.map((e) => ({ ...circleOf({ gm: GM, h: dir * Math.sqrt(GM * a * (1 - e * e)), ex: e * Math.cos(w), ey: e * Math.sin(w) }), color: familyColor(e) })) : [],
      escape: Math.sqrt((2 * GM) / s.r),
      ground: { k: vr, q: (s.r / R) ** 2 - 1 },
      held: this.held,
    };
    this.map.draw(view);
    this.map.setCaption(this.caption());
  }

  private fill(o: Planar): void {
    for (let i = 0; i < N; i++) this.place(o, (2 * Math.PI * i) / (N - 1), tmp).toArray(this.buf, 3 * i);
  }

  private path(o: Planar): void {
    this.fill(o);
    this.lines.path.set(this.buf, N);
    this.lines.halo.set(this.buf, N, tint.set(ORBIT), () => 5, () => 0.16, { up: NORMAL });
  }

  private caption(): string {
    const o = this.orbit;
    if (this.held) return periapsis(o) < R ? 'Too little sideways speed: this orbit hits Saturn.' : `A new circle, and a new orbit with eccentricity ${num(eccentricity(o), 2)}.`;
    if (this.beatId === 'why') return '24 equal angles around Saturn, 24 equal steps on the circle.';
    if (this.beatId === 'family') return 'All these orbits take the same time. Their circles meet at two points.';
    if (eccentricity(o) < 0.02) return 'Round orbit: the circle is centred on zero.';
    return 'The arrow’s tip stays on the circle.';
  }

  // ----- panel ------------------------------------------------------------------------------

  readout(): ReadoutRow[] {
    const o = this.orbit;
    const s = planarAt(o, this.th);
    const c = circleOf(o);
    return [
      { label: 'Speed', value: `${num(Math.hypot(s.u, s.v), 2)} km/s`, color: PROBE },
      { label: 'Distance from Saturn', value: `${num(s.r / R, 2)} Saturn radii`, color: ORBIT },
      { label: 'Radius of the circle', value: `${num(c.radius, 2)} km/s` },
      { label: 'Centre is off zero by', value: `${num(Math.hypot(c.cx, c.cy), 2)} km/s` },
      { label: 'One orbit takes', value: duration((2 * Math.PI * Math.sqrt(semiMajor(o) ** 3 / GM)) / DAY) },
    ];
  }

  extras(): HTMLElement {
    return h(
      'div',
      { class: 'check-card' },
      h('div', { class: 'check-title' }, 'Why it works'),
      h('p', {}, 'Gravity falls with the square of the distance, and so does the rate at which the probe turns around Saturn. The two cancel: every degree of turning changes the velocity by the same amount, always towards Saturn. Equal steps that turn steadily make a circle.'),
      h('p', { class: 'formula' }, 'radius = GM/h,  centre offset = e × GM/h'),
    );
  }

  clock(app: App): { label: string; value: string } {
    return { label: 'T+ ', value: duration(app.day) };
  }

  frameName(): string {
    return 'A probe around Saturn, seen from outside';
  }

  describe(): string {
    const s = planarAt(this.orbit, this.th);
    return `Saturn with a probe on an orbit of eccentricity ${num(eccentricity(this.orbit), 2)}, now ${num(s.r / R, 1)} Saturn radii out and moving at ${num(Math.hypot(s.u, s.v), 1)} kilometres per second. On the map the tip of its velocity arrow is on a circle.`;
  }
}

function familyColor(e: number, k = 1): string {
  const c = new THREE.Color().setHSL(0.56 - 0.5 * e, 0.24, 0.66);
  return `#${c.multiplyScalar(k).getHexString()}`;
}

const tmp = new THREE.Vector3();
const tint = new THREE.Color();
const ZERO = new THREE.Vector3();

export const hodographChapter = () => new Hodograph();
