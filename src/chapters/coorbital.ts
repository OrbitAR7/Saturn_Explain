import * as THREE from 'three';
import type { App } from '../app/App';
import type { Rate, ReadoutRow } from '../app/types';
import { PhaseMap } from '../map/PhaseMap';
import { averagedRates, curveThrough, daAt, SHARE_E, SHARE_J, type Curve } from '../physics/coorbital';
import { A_MEAN, EPOCH_MS, RADII, YEAR } from '../physics/saturn';
import { Track, type Swap } from '../physics/track';
import { FatLine } from '../scene/lines';
import { Ribbon } from '../scene/ribbon';
import { marker, pulse } from '../scene/markers';
import { KM, makeMoon } from '../scene/saturnBody';
import { prefersReducedMotion } from '../scene/Scene';
import { h, setText } from '../ui/dom';
import { num } from '../ui/format';
import { segmented, type Binding } from '../ui/widgets';
import type { Chunk, Start, ToWorker } from '../worker/moons.worker';
import { DEG } from './base';
import { Told, type Words } from './told';

const JANUS = '#cfa27a';
const EPIMETHEUS = '#94b3c4';
/** drawn widths and sizes against the real ones */
const WIDTH_X = 300;
const MOON_X = 40;
/** the turning frame is drawn with Janus's stretch of the orbit towards the viewer */
const PSI = -Math.PI / 2;
const TRAIL = 220;
/** first and last day shown for the real moons, counted from the 2007 epoch */
const REAL_START = 700;
const REAL_END = 9000;
/** the real moons' curve until their run is in, good to about 1 km */
const REAL_CURVE = { phi: Math.PI, da: 49 };
const RIDE = 60;
const OUTSIDE = 1 / 6;

type FrameKind = 'ride' | 'outside';

const dateOf = (day: number) => new Date(EPOCH_MS + day * 864e5);
const dmy = (day: number, month: 'short' | 'long' = 'long') => dateOf(day).toLocaleDateString('en-GB', { day: 'numeric', month, year: 'numeric', timeZone: 'UTC' });
/** a swap to start shortly before, days */
const SWAP_2010 = 967;
const my = (day: number) => dateOf(day).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

class Coorbital extends Told {
  scenes = [
    { id: 'meet', label: 'A swap, seen from above Saturn' },
    { id: 'swap', label: 'A swap, close up' },
    { id: 'saturn', label: 'Four years and more' },
    { id: 'scale', label: 'True scale' },
    { id: 'outside', label: 'One lap, 16.7 hours' },
    { id: 'tadpole', label: 'What if: a tadpole' },
  ];
  rates: Rate[] = [
    { days: OUTSIDE, label: '4 h/s' },
    { days: 20, label: '20 d/s' },
    { days: RIDE, label: '60 d/s' },
    { days: 180, label: '180 d/s' },
  ];
  sources = [
    { text: 'Moons’ positions, masses and Saturn’s gravity: Cooper et al. 2015', href: 'https://arxiv.org/abs/1406.6492' },
    { text: 'Swap dates and mean orbit: El Moutamid et al. 2016', href: 'https://arxiv.org/abs/1510.00434' },
    { text: 'Sizes and ring edges: NASA fact sheets', href: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/saturniansatfact.html' },
  ];
  limits =
    'The run has Saturn’s flattening and both moons’ gravity, but no other moons and no Sun. Both orbits are also slightly oval (about 1,000 to 1,500 km in and out) and tilted by under half a degree; the run includes that, the drawing leaves it out. Dragging the point starts two moons on round, flat orbits. The curves are the averaged theory, which is within 2% of the full run on the time between swaps.';

  protected readonly map: PhaseMap;
  protected override readonly starts: HTMLElement;
  private view: FrameKind = 'ride';
  private real = true;
  private point = { phi: Math.PI, da: 0 };
  private track = new Track();
  private worker: Worker | null = null;
  private runId = 0;
  /** whether the curve has been fitted to the real moons' own run */
  private fitted = false;
  /** how far the worker has been asked to run, days */
  private asked = 0;
  private curve: Curve = curveThrough(Math.PI, 49);
  private exag = WIDTH_X;
  private exagTo = WIDTH_X;
  private trueScale = false;
  private readonly janus = makeMoon(RADII.janus, 11, JANUS);
  private readonly epim = makeMoon(RADII.epimetheus, 29, EPIMETHEUS);
  private readonly glowJ = marker(JANUS, 0.034, 0.9);
  private readonly glowE = marker(EPIMETHEUS, 0.03, 0.9);
  private readonly pulseJ = pulse(JANUS);
  private readonly pulseE = pulse(EPIMETHEUS);
  private lines: { pathJ: FatLine; pathE: FatLine; pull: FatLine; haloJ: Ribbon; haloE: Ribbon; trailJ: Ribbon; trailE: Ribbon } | null = null;
  private readonly buf = new Float32Array(1500);
  private readonly col = new Float32Array(1500);
  private pathKey = '';
  private lastDay = 0;
  private swapAt = -1e9;
  private readonly badgeBtn = h('button', { type: 'button', onclick: () => this.setTrueScale(!this.trueScale) });
  private labelJ: HTMLElement | null = null;
  private labelE: HTMLElement | null = null;

  constructor(words: Words) {
    super(words);
    this.badge.append(this.badgeBtn);
    this.map = new PhaseMap({
      drag: (phi, da) => this.hold(phi, da),
      drop: () => this.release(),
    });
    this.starts = this.buttons(
      'Places on the map',
      ['The real moons', () => this.goReal(), () => this.real],
      ['Tadpole', () => this.whatIf(85 * DEG, 0), () => !this.real && this.curve.kind === 'tadpole'],
      ['Wide horseshoe', () => this.whatIf(Math.PI, 75), () => !this.real && this.curve.kind === 'horseshoe'],
    );
  }

  // ----- runs -----------------------------------------------------------------------------

  private start(s: Start): void {
    this.track = new Track();
    this.runId++;
    this.asked = 0;
    this.post({ type: 'start', id: this.runId, start: s });
    this.app!.dayLimit = 0;
  }

  private post(m: ToWorker): void {
    this.worker?.postMessage(m);
  }

  private goReal(day = REAL_START): void {
    const app = this.app!;
    this.held = false;
    if (!this.real || this.track.count === 0) {
      this.real = true;
      this.start({ real: true });
      this.setCurve(REAL_CURVE.phi, REAL_CURVE.da);
      this.fitted = false;
    }
    this.seek(day);
    app.notify();
  }

  private seek(day: number): void {
    this.app!.day = this.lastDay = day;
    this.swapAt = -1e9;
  }

  private whatIf(phi: number, da: number): void {
    this.hold(phi, da);
    this.release();
  }

  /** The point is under the visitor's finger: show that orbit at once, from the averaged theory. */
  private hold(phi: number, da: number): void {
    this.real = false;
    this.held = true;
    this.beatId = this.beatId === 'tadpole' ? 'tadpole' : null;
    if (this.view === 'outside') this.setView('ride');
    this.point = { phi, da };
    this.setCurve(phi, da);
    this.seek(0);
  }

  /** Let go: run the full equations from here. */
  private release(): void {
    this.held = false;
    this.start({ real: false, phi: this.point.phi, da: this.point.da });
    this.seek(0);
    this.app!.notify();
  }

  private setCurve(phi: number, da: number): void {
    this.curve = curveThrough(phi, da);
    this.map.setCurve(phi, da);
  }

  // ----- life cycle -----------------------------------------------------------------------

  protected build(app: App, add: <T extends THREE.Object3D | { object: THREE.Object3D; dispose(): void }>(o: T) => T): void {
    app.scene.setStage({ near: 4, far: 2600 });
    this.worker = new Worker(new URL('../worker/moons.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e: MessageEvent<Chunk>) => {
      if (e.data.id === this.runId) this.track.append(e.data.day, e.data.data);
    };
    // full-opacity lines in a dimmed colour, so that overlapping segments do not show
    const thin = (color: string) => new FatLine(482, { color: new THREE.Color(color).multiplyScalar(0.5), width: 1.5 });
    this.lines = {
      haloJ: add(new Ribbon(482, 0)),
      haloE: add(new Ribbon(482, 0)),
      pathJ: add(thin(JANUS)),
      pathE: add(thin(EPIMETHEUS)),
      trailJ: add(new Ribbon(TRAIL, 1)),
      trailE: add(new Ribbon(TRAIL, 1)),
      pull: add(new FatLine(24, { vertexColors: true, width: 2.5 })),
    };
    for (const l of Object.values(this.lines)) l.object.renderOrder = 3;
    for (const o of [this.janus, this.epim, this.glowJ, this.glowE, this.pulseJ, this.pulseE]) add(o);
    const label = (name: string, moon: THREE.Mesh, r: number, place: 'above' | 'below') =>
      app.scene.labels.add(name, () => (moon.visible ? moon.position : null), name.toLowerCase(), { place, radius: () => 1.15 * r * KM * moon.scale.x });
    this.labelJ = label('Janus', this.janus, RADII.janus[0], 'below');
    this.labelE = label('Epimetheus', this.epim, RADII.epimetheus[0], 'above');
    this.pathKey = '';
    this.track = new Track();
    this.real = true;
    this.fitted = false;
    this.exag = this.exagTo = WIDTH_X;
    this.trueScale = false;
  }

  protected override leave(): void {
    this.worker?.terminate();
    this.worker = null;
    this.track = new Track();
  }

  protected beat(id: string): void {
    const app = this.app!;
    this.beatId = id;
    app.playing = !prefersReducedMotion();
    if (id !== 'scale') this.setTrueScale(false);
    this.setView(id === 'outside' ? 'outside' : 'ride');
    app.rate = id === 'swap' ? 20 : id === 'outside' ? OUTSIDE : RIDE;
    if (id === 'meet') this.goReal(SWAP_2010 - 230);
    else if (id === 'swap') this.goReal(SWAP_2010 - 70);
    else if (id === 'saturn') this.goReal();
    else if (id === 'tadpole') this.whatIf(85 * DEG, 0);
    else if (!this.real) this.goReal();
    this.look(id === 'swap' ? 'close' : id === 'outside' || id === 'tadpole' || id === 'meet' ? 'above' : 'saturn');
    if (id === 'scale') this.setTrueScale(true);
  }

  setRate(days: number): void {
    // seen from outside the moons go round every 16.7 hours, so fast rates only make sense riding along
    this.setView(days <= OUTSIDE ? 'outside' : 'ride');
  }

  private setView(v: FrameKind): void {
    this.view = v;
  }

  private setTrueScale(on: boolean): void {
    this.trueScale = on;
    this.exagTo = on ? 1 : WIDTH_X;
    if (prefersReducedMotion()) this.exag = this.exagTo;
    if (!on && this.beatId === 'scale') this.beatId = null;
    this.app?.notify();
  }

  override rateScale(): number {
    if (this.held) return 0;
    if (this.view === 'outside' || this.track.count < 2) return 1;
    // slow down through a close pass
    const { phi } = this.track.at(this.app!.day);
    const gap = Math.min(phi, 2 * Math.PI - phi) / DEG;
    const s = Math.max(0, Math.min(1, (gap - 7) / 12));
    return this.app!.rate > 100 ? 0.25 + 0.75 * s : 0.45 + 0.55 * s;
  }

  // ----- camera ---------------------------------------------------------------------------

  private cam: 'saturn' | 'above' | 'close' = 'saturn';
  protected views = [
    { label: 'Saturn', go: () => this.look('saturn') },
    { label: 'Above', go: () => this.look('above') },
    { label: 'Close pass', go: () => this.look('close') },
  ];

  private look(c: 'saturn' | 'above' | 'close'): void {
    this.cam = c;
    this.frameView();
  }

  protected frameView(duration = 1.8): void {
    const app = this.app!;
    const cam = app.scene.camera;
    const tan = Math.tan((cam.fov * Math.PI) / 360) * app.scene.freeHeight;
    const asp = app.scene.freeAspect / app.scene.freeHeight;
    if (this.cam === 'close') {
      // where the next close pass happens in the turning frame, seen from outside looking in
      const s = this.nextSwap();
      const low = s ? this.passPhi(s) : Math.PI;
      const j = this.angleJ(low);
      const e = this.angleE(low);
      // halfway between the moons, the short way round
      const a = j + 0.5 * (e - j - 2 * Math.PI * Math.round((e - j) / (2 * Math.PI)));
      const out = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
      const back = asp < 1 ? 105 : 78;
      const target = out.clone().multiplyScalar(A_MEAN * KM - 22);
      target.y += asp < 1 ? 4 : 7;
      const pos = out.clone().multiplyScalar(A_MEAN * KM + back);
      pos.y += asp < 1 ? 40 : 27;
      // a little to the side the light comes from
      pos.addScaledVector(new THREE.Vector3(-out.z, 0, out.x), -14);
      app.scene.flyTo(pos, target, duration);
      return;
    }
    const half = (A_MEAN + 13000) * KM * 1.05;
    const up = this.cam === 'above' ? 68 * DEG : (asp < 1 ? 30 : 25) * DEG;
    const d = Math.max(half / (tan * asp), (half * Math.sin(up) + 40) / tan) + half * Math.cos(up) * (asp < 1 ? 0.2 : 0.45);
    const az = this.cam === 'above' ? 0 : -10 * DEG;
    const target = new THREE.Vector3(0, this.cam === 'above' ? 0 : asp < 1 ? 2 : -14, 0);
    app.scene.flyTo(new THREE.Vector3(Math.sin(az) * Math.cos(up) * d, Math.sin(up) * d, Math.cos(az) * Math.cos(up) * d), target, duration);
  }

  private passPhi(s: Swap): number {
    // if Epimetheus ends up inside, Janus was inside and came from behind, so phi is near 360
    return s.inner === 'epimetheus' ? 2 * Math.PI - s.gap : s.gap;
  }

  private nextSwap(): Swap | null {
    const day = this.app!.day;
    return this.track.swaps.find((s) => s.day > day) ?? null;
  }

  // ----- drawing --------------------------------------------------------------------------

  private angleJ(phi: number): number {
    return PSI + SHARE_J * (phi - Math.PI);
  }

  private angleE(phi: number): number {
    return PSI - Math.PI - SHARE_E * (phi - Math.PI);
  }

  private put(angle: number, da: number, out: THREE.Vector3): THREE.Vector3 {
    const r = (A_MEAN + this.exag * da) * KM;
    return out.set(r * Math.cos(angle), 0, -r * Math.sin(angle));
  }

  protected update(app: App, dt: number): void {
    const L = this.lines!;
    // ask the worker to stay two swaps ahead
    if (!this.held) {
      const day = 200 * Math.ceil((app.day + 3200) / 200);
      if (day !== this.asked) this.post({ type: 'extend', id: this.runId, day: (this.asked = day) });
      app.dayLimit = Math.max(0, this.track.count - 2);
    }
    if (this.real && app.day > REAL_END) this.seek(REAL_START);
    if (this.real && !this.fitted && this.track.count > 1500) {
      this.fitted = true;
      this.setCurve(Math.PI, daAt(this.track.meanLevel(1500), Math.PI));
    }
    const ready = this.track.count > app.day + 1;
    if (!this.held && ready) this.point = this.track.at(app.day);
    else if (!this.held && this.real) return this.waiting(app);
    const { phi, da } = this.point;

    // ease between the drawn and the true scale
    if (this.exag !== this.exagTo) {
      const k = 1 - Math.exp(-dt * 3.2);
      this.exag = Math.exp(Math.log(this.exag) + (Math.log(this.exagTo) - Math.log(this.exag)) * k);
      if (Math.abs(this.exag / this.exagTo - 1) < 0.01) this.exag = this.exagTo;
    }
    const f = Math.log(this.exag) / Math.log(WIDTH_X);
    const size = Math.exp(f * Math.log(MOON_X));

    // the frame: turning with the moons' mean motion, or fixed
    const lon = ready ? this.track.at(app.day).lon : 0;
    const spin = this.view === 'outside' ? lon - (PSI - Math.PI + SHARE_E * Math.PI) : 0;
    const aJ = this.angleJ(phi) + spin;
    const aE = this.angleE(phi) + spin;
    this.put(aJ, SHARE_J * da, this.janus.position);
    this.put(aE, -SHARE_E * da, this.epim.position);
    this.janus.visible = this.epim.visible = true;
    // both keep one face to Saturn
    this.janus.rotation.y = aJ;
    this.epim.rotation.y = aE;
    this.janus.scale.setScalar(size);
    this.epim.scale.setScalar(size);
    this.glowJ.position.copy(this.janus.position);
    this.glowE.position.copy(this.epim.position);

    // the closed paths, rebuilt when the curve, the scale or the frame changes
    const key = `${this.curve.phiMin},${this.curve.phiMax},${this.exag},${spin}`;
    if (key !== this.pathKey) {
      this.pathKey = key;
      this.path(L.pathJ, L.haloJ, JANUS, (i) => [this.angleJ(this.curve.phi[i]!) + spin, SHARE_J * this.curve.da[i]!]);
      this.path(L.pathE, L.haloE, EPIMETHEUS, (i) => [this.angleE(this.curve.phi[i]!) + spin, -SHARE_E * this.curve.da[i]!]);
    }
    this.trail(L.trailJ, JANUS, app.day, ready, (p) => [this.angleJ(p.phi), SHARE_J * p.da], spin, da * SHARE_J);
    this.trail(L.trailE, EPIMETHEUS, app.day, ready, (p) => [this.angleE(p.phi), -SHARE_E * p.da], spin, -da * SHARE_E);

    // their pull on each other, once they are close
    const gap = Math.min(phi, 2 * Math.PI - phi) / DEG;
    const near = Math.max(0, Math.min(1, (24 - gap) / 14));
    this.pullLine(L.pull, near);
    const janusBehind = phi > Math.PI;
    const say = (el: HTMLElement | null, name: string, behind: boolean) => {
      if (el) setText(el, near > 0.35 ? `${name}: pulled ${behind ? 'forward, climbs' : 'back, drops'}` : name);
    };
    say(this.labelJ, 'Janus', janusBehind);
    say(this.labelE, 'Epimetheus', !janusBehind);

    this.watchSwap(app);
    this.map.draw(this.point, (b) => (app.day - b >= 0 && ready ? this.track.at(app.day - b) : null), this.held);
    this.map.setCaption(this.caption(phi, da));
    this.note(this.exag > 1.5 ? `Not to scale: the gap between the orbits is drawn ${num(this.exag)} times too wide, the moons ${num(size)} times too large. The view turns along with them, so each one’s path looks like a long bend.` : 'True scale. The two orbits merge into one line. The moons are too small to see, so lights mark them.');
    setText(this.badgeBtn, this.trueScale ? 'Exaggerate' : 'True scale');
    this.lastDay = app.day;
  }

  private waiting(app: App): void {
    this.janus.visible = this.epim.visible = false;
    this.note('Working out where the two moons go. This takes a moment.');
    // seeking ahead of the worker: hold the clock where it is
    app.dayLimit = app.day;
  }

  private path(line: FatLine, halo: Ribbon, color: string, at: (i: number) => [number, number]): void {
    const n = this.curve.phi.length;
    for (let i = 0; i <= n; i++) {
      const [a, d] = at(i % n);
      this.put(a, d, tmp).toArray(this.buf, 3 * i);
    }
    line.set(this.buf, n + 1);
    // the halo thins out as the paths close up to true scale
    const w = 0.6 + 1.7 * (this.exag / WIDTH_X);
    halo.set(this.buf, n + 1, tint.set(color), () => w, () => 0.42);
  }

  private trail(line: Ribbon, color: string, day: number, ready: boolean, at: (p: { phi: number; da: number }) => [number, number], spin: number, daNow: number): void {
    tint.set(color);
    if (!ready || this.held) {
      line.set(this.buf, 0, tint, one, one);
      return;
    }
    let n = 0;
    for (let i = 0; i < TRAIL; i++) {
      let a: number;
      let d: number;
      if (this.view === 'outside') {
        // the last 7 hours of arc
        const [now] = at(this.point);
        a = now + spin - (i / (TRAIL - 1)) * 0.42 * 2 * Math.PI;
        d = daNow;
      } else {
        const back = day - i * 2;
        if (back < 0) break;
        [a, d] = at(this.track.at(back));
      }
      this.put(a, d, tmp).toArray(this.buf, 3 * n);
      n++;
    }
    const f = (i: number) => 1 - i / Math.max(1, n - 1);
    line.set(this.buf, n, tint, (i) => 0.5 + 1.3 * f(i), (i) => f(i) ** 1.3);
  }

  private pullLine(line: FatLine, near: number): void {
    line.visible = near > 0.01;
    if (!line.object.visible) return;
    const N = 24;
    const a = new THREE.Color(JANUS);
    const b = new THREE.Color(EPIMETHEUS);
    const t = performance.now() / 500;
    for (let i = 0; i < N; i++) {
      const f = i / (N - 1);
      tmp.lerpVectors(this.janus.position, this.epim.position, f).toArray(this.buf, 3 * i);
      tint.lerpColors(a, b, f);
      // beads running from both ends to the middle
      const w = near * (0.35 + 0.5 * (0.5 + 0.5 * Math.cos(2 * Math.PI * (Math.abs(f - 0.5) * 6 + t))));
      this.col[3 * i] = tint.r * w;
      this.col[3 * i + 1] = tint.g * w;
      this.col[3 * i + 2] = tint.b * w;
    }
    line.set(this.buf, N, this.col);
  }

  private watchSwap(app: App): void {
    const now = performance.now();
    if (app.day > this.lastDay && !this.held) {
      const s = this.track.swaps.find((x) => x.day > this.lastDay && x.day <= app.day);
      if (s) {
        this.swapAt = now;
        this.map.pulse();
        const [inner, outer] = s.inner === 'janus' ? ['Janus', 'Epimetheus'] : ['Epimetheus', 'Janus'];
        this.showCard(this.real ? `Swap: ${dmy(s.day)}` : `Swap after ${num(s.day / YEAR, 1)} years`, `${outer} moves out, ${inner} moves in. They never come closer than ${num(Math.round((2 * A_MEAN * Math.sin(s.gap / 2)) / 100) * 100)} km.`, 5);
      }
    }
    const age = (now - this.swapAt) / 1000;
    for (const [p, m] of [[this.pulseJ, this.janus], [this.pulseE, this.epim]] as const) {
      p.visible = age < 1.6;
      p.position.copy(m.position);
      p.scale.setScalar(0.03 + 0.16 * Math.min(1, age / 1.6));
      p.material.opacity = Math.max(0, 1 - age / 1.6);
    }
  }

  private caption(phi: number, da: number): string {
    if (this.held) return this.curve.kind === 'tadpole' ? 'A small loop: these two never meet.' : 'A long loop: these two will meet and swap.';
    const inner = da > 0 ? 'Epimetheus' : 'Janus';
    const rate = Math.abs(averagedRates(phi, da)[0]) / DEG;
    if (Math.abs(da) < 4) return 'The orbits cross here: inner becomes outer.';
    return `${inner} is inside and gains ${num(rate, 2)}° a day.`;
  }

  // ----- panel ----------------------------------------------------------------------------

  override controls(): HTMLElement[] {
    return this.words.graph ? [] : [h('button', { type: 'button', class: 'btn do', onclick: () => (this.beat('meet'), this.app!.notify()) }, 'Watch the swap again')];
  }

  protected override knobs(_app: App, b: Binding[]): HTMLElement[] {
    return [
      segmented<FrameKind>(
        'Point of view',
        [
          ['ride', 'Turning with the moons'],
          ['outside', 'From outside'],
        ],
        () => this.view,
        (v) => {
          this.app!.rate = v === 'outside' ? OUTSIDE : RIDE;
          this.setView(v);
          this.app!.notify();
        },
        b,
      ),
    ];
  }

  readout(): ReadoutRow[] {
    const { phi, da } = this.point;
    const next = this.held ? null : this.nextSwap();
    const gap = { label: da > 0 ? 'Epimetheus is inside by' : 'Janus is inside by', value: `${num(Math.abs(da))} km`, color: da > 0 ? EPIMETHEUS : JANUS };
    const swap = { label: 'Next swap', value: next ? (this.real ? my(next.day) : `in ${num((next.day - this.app!.day) / YEAR, 1)} years`) : this.curve.kind === 'tadpole' ? 'never' : this.held ? 'let go to run' : '…' };
    return this.words.graph ? [{ label: 'Janus is ahead by', value: `${num(phi / DEG)}°` }, gap, swap] : [gap, swap];
  }

  protected override values(): ReadoutRow[] {
    const { phi, da } = this.point;
    return [
      { label: 'Janus is ahead by', value: `${num(phi / DEG, 1)}°` },
      { label: 'Gap between the orbits', value: `${num(Math.abs(da), 1)} km` },
      { label: 'The inner moon gains', value: `${num(Math.abs(averagedRates(phi, da)[0]) / DEG, 2)}° a day` },
    ];
  }

  protected override checks(_app: App, b: Binding[]): HTMLElement[] {
    const cells = [h('td', {}, '…'), h('td', {}, '…')];
    const seen = ['Jan 2010', 'Jan 2014'];
    b.push(() => {
      if (this.real) this.track.swaps.slice(0, 2).forEach((s, i) => setText(cells[i]!, dmy(s.day)));
    });
    return [
      h(
        'div',
        { class: 'check-card' },
        h('div', { class: 'check-title' }, 'Does it match the sky?'),
        h('p', {}, 'The run starts from where Cassini found the moons on 1 June 2007. Nothing is adjusted after that.'),
        h(
          'table',
          {},
          h('thead', {}, h('tr', {}, h('th', {}, 'This run swaps on'), h('th', {}, 'Cassini saw it in'))),
          h('tbody', {}, ...seen.map((s, i) => h('tr', {}, cells[i]!, h('td', {}, s)))),
        ),
      ),
    ];
  }

  override clock(app: App): { label: string; value: string } {
    if (this.real) return { label: '', value: dmy(app.day, 'short') };
    return { label: 'Time ', value: `${num(app.day / YEAR, 1)} years` };
  }

  describe(app: App): string {
    const { phi, da } = this.point;
    const who = da > 0 ? 'Epimetheus' : 'Janus';
    return `Saturn and its rings, with the orbits of Janus and Epimetheus just outside them. ${this.real ? `The date is ${dmy(app.day)}. ` : ''}${who} is on the inner orbit, ${num(Math.abs(da))} km inside the other. Janus is ${num(phi / DEG)} degrees ahead. On the map the point is on a ${this.curve.kind} curve.`;
  }
}

const tmp = new THREE.Vector3();
const tint = new THREE.Color();
const one = () => 1;

export const swapStep = () =>
  new Coorbital({
    id: 'swap',
    title: 'Two moons trade places',
    body: [
      'Janus and Epimetheus share almost the same orbit. One runs just 50 km inside the other. The inner one is a little faster, so over four years it catches up.',
      'They never crash. As they close in, they pull on each other. The one behind is pulled forward, and that lifts it to the bigger, slower orbit. The one in front is pulled back and drops to the smaller, faster one. Their orbits have traded <b>sizes</b>.',
    ],
    action: '<b>Watch the swap again</b> and follow the moon that is catching up. Does it ever get past?',
    lead: 'The whole four-year dance fits on one map.',
    scene: 'meet',
    graph: false,
    notes: [
      'A forward pull adds energy, and an orbit with more energy is larger and slower. So pulling a moon forward makes it fall behind. The orbit sizes jump by 21 km for Janus and 76 km for Epimetheus, in proportion to the other moon’s mass.',
      'The moons go round Saturn every 16.7 hours. The picture turns along at their average speed, so only the slow drift shows.',
    ],
  });

export const swapMapStep = () =>
  new Coorbital({
    id: 'swap-map',
    title: 'The trade is one closed loop',
    body: [
      'This map follows both moons with one dot. Left to right is how far Janus is ahead round the orbit. Up and down is the size they trade: how much bigger Janus’s orbit is.',
      'For four years the dot glides along one side. Then the moons swap, and it glides back along the other.',
      'The long loop is called a <b>horseshoe</b>. Pairs on the small loops, <b>tadpoles</b>, never meet.',
    ],
    action: '<b>Drag the dot</b> onto a small loop and let go. What do the two moons do now?',
    lead: 'So far everything happened close to Saturn. Far out, somebody else pulls.',
    scene: 'saturn',
    graph: true,
    notes: [
      'Each curve is one value of the averaged Hamiltonian, an energy this motion cannot change, so the dot stays on its curve. The bright curve that divides horseshoes from tadpoles is the separatrix. The middles of the tadpoles are 60° ahead and behind, the places called L4 and L5.',
      'The dot and its trail come from the full equations, the curves from the averaged theory.',
    ],
  });
