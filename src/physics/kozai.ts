import { Dop853 } from './dop853';
import { planeAxes, radiusAnomaly, toElements, toState, type Orbit, type Vec3 } from './kepler';
import { GM_SUN, SATURN_ORBIT } from './moons';
import { DAY, SATURN } from './saturn';

/**
 * Kozai-Lidov: a distant body pulls on an orbit, averaged over both motions. The map is the
 * plane x = e cos w, y = e sin w. The orbit's size never changes, and neither does
 * K = (1 - e^2) cos^2 i, so the shape can only grow if the tilt drops.
 *
 *   F(x, y) = (2 + 3e^2)(3 K/(1 - e^2) - 1) + 15 (x^2 - y^2)(1 - K/(1 - e^2))
 *             + J (3 K/(1 - e^2) - 1) / (1 - e^2)^(3/2)
 *
 * F is minus the averaged Hamiltonian, over (n'^2 a^2 / 16). J is the flattening of the
 * central body on the same scale; it matters at Enceladus and is nil for the outer moons.
 */
export function F(x: number, y: number, K: number, J = 0): number {
  const q = 1 - x * x - y * y;
  const c2 = K / q;
  return (5 - 3 * q) * (3 * c2 - 1) + 15 * (x * x - y * y) * (1 - c2) + (J * (3 * c2 - 1)) / (q * Math.sqrt(q));
}

/** Largest eccentricity on the map: there the orbit would lie flat. */
export const edge = (K: number) => Math.sqrt(1 - K);

/** Flattening against the distant body's pull, for an orbit of size a: J = 4 GM J2 R^2 / (n'^2 a^5). */
export const flattening = (gm: number, j2: number, R: number, nOut: number, a: number) => (4 * gm * j2 * R * R) / (nOut * nOut * a ** 5);

function grad(x: number, y: number, K: number, J: number): [number, number] {
  const q = 1 - x * x - y * y;
  const c2 = K / q;
  // d/dq of the terms that depend on e only, with dq/dx = -2x
  const Fq = -3 * (3 * c2 - 1) - ((5 - 3 * q) * 3 * c2) / q + (15 * (x * x - y * y) * c2) / q + J * ((-3 * c2) / q ** 2.5 - (1.5 * (3 * c2 - 1)) / q ** 2.5);
  const s = 30 * (1 - c2);
  return [-2 * x * Fq + s * x, -2 * y * Fq - s * y];
}

/** Rates of (x, y, node) in units of n'^2/n. */
export function averaged(x: number, y: number, K: number, J = 0, sign = 1): [number, number, number] {
  const q = 1 - x * x - y * y;
  const b = Math.sqrt(q) / 16;
  const [fx, fy] = grad(x, y, K, J);
  const c = sign * Math.sqrt(K / q);
  const e2 = 1 - q;
  const Fc = 6 * c * (2 + 3 * e2) - 30 * c * (x * x - y * y) + (6 * J * c) / (q * Math.sqrt(q));
  return [-b * fy, b * fx, -Fc / (16 * Math.sqrt(q))];
}

/** Largest eccentricity a nearly round orbit tilted by i0 grows to: sqrt(1 - (5/3) cos^2 i0). */
export const peak = (i0: number) => Math.sqrt(Math.max(0, 1 - (5 / 3) * Math.cos(i0) ** 2));

export interface Loop {
  x: Float64Array;
  y: Float64Array;
  /** time for one trip round the curve, in units of n/n'^2 */
  period: number;
  /** true if w swings about 90 or 270 degrees instead of going all the way round */
  locked: boolean;
}

/** The averaged curve through (x0, y0), once round. */
export function loop(x0: number, y0: number, K: number, J = 0, N = 360): Loop {
  const f = (_t: number, s: Float64Array, d: Float64Array) => {
    const r = averaged(s[0]!, s[1]!, K, J);
    d[0] = r[0];
    d[1] = r[1];
    d[2] = r[2];
  };
  const s = new Dop853(f, 0, [x0, y0, 0], { rtol: 1e-10, atol: 1e-11 });
  const v = averaged(x0, y0, K, J);
  const sp = Math.hypot(v[0], v[1]);
  const out: Loop = { x: new Float64Array(N + 1), y: new Float64Array(N + 1), period: Infinity, locked: false };
  const b = new Float64Array(3);
  // crossing back over the line through the start, along the direction of motion
  const side = (p: Float64Array) => (p[0]! - x0) * v[0] + (p[1]! - y0) * v[1];
  const LIMIT = 400;
  if (sp > 1e-9) {
    let before = 1;
    while (s.t < LIMIT) {
      const t0 = s.t;
      s.step(LIMIT);
      const now = side(s.y);
      if (t0 > 0 && before < 0 && now >= 0 && averagedDot(s.y, K, J, v) > 0) {
        let lo = t0;
        let hi = s.t;
        for (let k = 0; k < 50; k++) {
          const m = (lo + hi) / 2;
          s.dense.evaluate(m, b);
          if (side(b) < 0) lo = m;
          else hi = m;
        }
        out.period = hi;
        break;
      }
      before = now;
    }
  }
  const T = Number.isFinite(out.period) ? out.period : sp > 1e-9 ? LIMIT : 0;
  const u = new Dop853(f, 0, [x0, y0, 0], { rtol: 1e-10, atol: 1e-11 });
  let turn = 0;
  let last = Math.atan2(y0, x0);
  for (let k = 0; k <= N; k++) {
    const t = (k / N) * T;
    while (u.t < t) u.step(2 * LIMIT);
    if (t === 0) b.set([x0, y0, 0]);
    else u.dense.evaluate(t, b);
    out.x[k] = b[0]!;
    out.y[k] = b[1]!;
    const w = Math.atan2(b[1]!, b[0]!);
    turn += w - last - 2 * Math.PI * Math.round((w - last) / (2 * Math.PI));
    last = w;
  }
  out.locked = Math.abs(turn) < Math.PI;
  return out;
}

const averagedDot = (p: Float64Array, K: number, J: number, v: readonly number[]) => {
  const r = averaged(p[0]!, p[1]!, K, J);
  return r[0] * v[0]! + r[1] * v[1]!;
};

// ----- Saturn's outer moons, pulled by the Sun -------------------------------------------------

/** Length unit, km, and time unit, days, for the direct runs. */
export const LEN = 1e7;
export const TIME = 100;
const k3 = (TIME * DAY) ** 2 / LEN ** 3;
export const GMS = SATURN.gm * k3;
const GMSUN = GM_SUN * k3;
export const ASUN = SATURN_ORBIT.a / LEN;
/** Saturn's rate around the Sun, rad per time unit */
export const NSUN = Math.sqrt((GMSUN + GMS) / ASUN ** 3);

/** Where the Sun stands at the epoch of the moons' elements, seen from Saturn, from the node of its orbit. */
export const SUN0 = (() => {
  const g = Math.PI / 180;
  const o = SATURN_ORBIT;
  return radiusAnomaly((o.L - o.peri) * g, o.e).f + (o.peri - o.node) * g + Math.PI;
})();
export const sunAngle = (t: number) => SUN0 + NSUN * t;

/** Time, years, in one unit of the averaged equations for a moon at distance a (km). */
export const averagedUnit = (a: number) => ((Math.sqrt(GMS / (a / LEN) ** 3) / NSUN ** 2) * TIME) / 365.25;

/** The full equations: Saturn as a point, the Sun going round it on a circle in the xy plane. */
export function rhs(t: number, y: Float64Array, d: Float64Array): void {
  const X = y[0]!;
  const Y = y[1]!;
  const Z = y[2]!;
  const r2 = X * X + Y * Y + Z * Z;
  const k = -GMS / (r2 * Math.sqrt(r2));
  const sx = ASUN * Math.cos(sunAngle(t));
  const sy = ASUN * Math.sin(sunAngle(t));
  // the Sun's pull on the moon minus its pull on Saturn, written to avoid cancellation (Battin)
  const q = (r2 - 2 * (X * sx + Y * sy)) / (ASUN * ASUN);
  const g = (q * (3 + 3 * q + q * q)) / (1 + (1 + q) ** 1.5);
  const s = -GMSUN / (ASUN ** 3 * (1 + q) ** 1.5);
  d[0] = y[3]!;
  d[1] = y[4]!;
  d[2] = y[5]!;
  d[3] = k * X + s * (X + g * sx);
  d[4] = k * Y + s * (Y + g * sy);
  d[5] = k * Z + s * Z;
}

/** Elements given on the ecliptic, turned into Saturn's orbit plane (x at that plane's node). Degrees in, rad out. */
export function onSaturnsOrbit(m: { a: number; e: number; w: number; M: number; i: number; node: number }): Orbit {
  const g = Math.PI / 180;
  const { p, n } = planeAxes(m.i * g, m.w * g, m.node * g);
  const f = planeAxes(SATURN_ORBIT.i * g, 0, SATURN_ORBIT.node * g);
  const turn = (v: Vec3): Vec3 => [dot(v, f.p), dot(v, f.q), dot(v, f.n)];
  const N = turn(n);
  const P = turn(p);
  const i = Math.acos(N[2]);
  const node = Math.atan2(N[0], -N[1]);
  const o = planeAxes(i, 0, node);
  return { a: m.a, e: m.e, i, node, w: Math.atan2(dot(P, o.q), dot(P, o.p)), M: m.M * g };
}
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Runs the full equations from the given elements (a in km), sampled every `every` years. */
export class MoonOrbitRun {
  private readonly s: Dop853;
  private readonly buf = new Float64Array(6);
  k = 0;
  constructor(o: Orbit, readonly every: number, rtol = 1e-9) {
    this.s = new Dop853(rhs, 0, toState(GMS, { ...o, a: o.a / LEN }), { rtol, atol: rtol * 0.1 });
  }

  /** The next n samples of [a (km), e, i, w, node, M]. */
  next(n: number): Float64Array {
    const out = new Float64Array(6 * n);
    for (let j = 0; j < n; j++, this.k++) {
      const t = (this.k * this.every * 365.25) / TIME;
      while (this.s.t < t) this.s.step(1e9);
      if (t === this.s.t) this.buf.set(this.s.y);
      else this.s.dense.evaluate(t, this.buf);
      const o = toElements(GMS, this.buf);
      out.set([o.a * LEN, o.e, o.i, o.w, o.node, o.M], 6 * j);
    }
    return out;
  }
}
