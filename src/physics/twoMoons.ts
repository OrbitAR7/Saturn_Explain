import { Dop853 } from './dop853';
import { meanMotion, oblateness, SHARE_E, SHARE_J } from './coorbital';
import { A_MEAN, DAY, GM_EPIMETHEUS, GM_JANUS, SATURN, STATE_EPIMETHEUS, STATE_JANUS } from './saturn';

/**
 * The full equations: Saturn with J2, J4 and J6, Janus and Epimetheus pulling on each other
 * and on Saturn, in three dimensions, relative to Saturn's centre with z along its pole.
 * Nothing is averaged. Lengths are km; one time unit is TU seconds, so that positions and
 * velocities have about the same size and one error tolerance suits both.
 */
export const TU = 9550;
export const TU_PER_DAY = DAY / TU;
const GMS = SATURN.gm * TU * TU;
const MJ = GM_JANUS * TU * TU;
const ME = GM_EPIMETHEUS * TU * TU;
const { rRef: RR, j2: J2, j4: J4, j6: J6 } = SATURN;

const g = new Float64Array(3);

/** Saturn's gravity at (x, y, z), into g. */
export function gravity(x: number, y: number, z: number, out = g): Float64Array {
  const d2 = x * x + y * y + z * z;
  const d = Math.sqrt(d2);
  const s = z / d;
  const s2 = s * s;
  const q = (RR * RR) / d2;
  const q2 = J2 * q;
  const q4 = J4 * q * q;
  const q6 = J6 * q * q * q;
  // legendre P2, P4, P6 at s, and their derivatives
  const a = 1 - 1.5 * q2 * (3 * s2 - 1) - 0.625 * q4 * ((35 * s2 - 30) * s2 + 3) - 0.4375 * q6 * (((231 * s2 - 315) * s2 + 105) * s2 - 5);
  const b = s * (3 * q2 + q4 * (17.5 * s2 - 7.5) + q6 * ((86.625 * s2 - 78.75) * s2 + 13.125));
  const k = -GMS / (d2 * d);
  const c = k * (a - b * s);
  out[0] = c * x;
  out[1] = c * y;
  out[2] = c * z + k * b * d;
  return out;
}

export function rhs(_t: number, y: Float64Array, dy: Float64Array): void {
  gravity(y[0]!, y[1]!, y[2]!);
  const ax = g[0]!;
  const ay = g[1]!;
  const az = g[2]!;
  gravity(y[6]!, y[7]!, y[8]!);
  const bx = g[0]!;
  const by = g[1]!;
  const bz = g[2]!;
  const dx = y[6]! - y[0]!;
  const dyy = y[7]! - y[1]!;
  const dz = y[8]! - y[2]!;
  const d2 = dx * dx + dyy * dyy + dz * dz;
  const i3 = 1 / (d2 * Math.sqrt(d2));
  const e = ME * i3;
  const j = MJ * i3;
  // Saturn's own acceleration, subtracted because the origin rides on it
  const sx = (MJ * ax + ME * bx) / GMS;
  const sy = (MJ * ay + ME * by) / GMS;
  const sz = (MJ * az + ME * bz) / GMS;
  dy[0] = y[3]!;
  dy[1] = y[4]!;
  dy[2] = y[5]!;
  dy[3] = ax + e * dx + sx;
  dy[4] = ay + e * dyy + sy;
  dy[5] = az + e * dz + sz;
  dy[6] = y[9]!;
  dy[7] = y[10]!;
  dy[8] = y[11]!;
  dy[9] = bx - j * dx + sx;
  dy[10] = by - j * dyy + sy;
  dy[11] = bz - j * dz + sz;
}

/** Potential of Saturn's gravity per unit mass (negative). */
function potential(x: number, y: number, z: number): number {
  const d = Math.hypot(x, y, z);
  const s2 = (z / d) ** 2;
  const q = (RR / d) ** 2;
  const p2 = (3 * s2 - 1) / 2;
  const p4 = (35 * s2 * s2 - 30 * s2 + 3) / 8;
  const p6 = (231 * s2 ** 3 - 315 * s2 * s2 + 105 * s2 - 5) / 16;
  return (-GMS / d) * (1 - J2 * q * p2 - J4 * q * q * p4 - J6 * q ** 3 * p6);
}

/** Total energy and polar angular momentum about the centre of mass (times G). Both are constant. */
export function conserved(y: ArrayLike<number>): { energy: number; lz: number } {
  const m = [MJ, ME];
  const tot = GMS + MJ + ME;
  // Saturn's position and velocity from the centre of mass
  const S = [0, 1, 2, 3, 4, 5].map((k) => -(MJ * y[k]! + ME * y[6 + k]!) / tot);
  let energy = 0.5 * GMS * (S[3]! ** 2 + S[4]! ** 2 + S[5]! ** 2);
  let lz = GMS * (S[0]! * S[4]! - S[1]! * S[3]!);
  for (let i = 0; i < 2; i++) {
    const p = [0, 1, 2, 3, 4, 5].map((k) => y[6 * i + k]! + S[k]!);
    energy += 0.5 * m[i]! * (p[3]! ** 2 + p[4]! ** 2 + p[5]! ** 2) + m[i]! * potential(y[6 * i]!, y[6 * i + 1]!, y[6 * i + 2]!);
    lz += m[i]! * (p[0]! * p[4]! - p[1]! * p[3]!);
  }
  energy -= (MJ * ME) / Math.hypot(y[6]! - y[0]!, y[7]! - y[1]!, y[8]! - y[2]!);
  return { energy, lz };
}

/** Rotates an ICRF state (km, km/s) to Saturn's equator, in km and km per time unit. */
function toEquator(s: readonly number[]): number[] {
  const ra = (SATURN.poleRa * Math.PI) / 180;
  const de = (SATURN.poleDec * Math.PI) / 180;
  const ex = [-Math.sin(ra), Math.cos(ra), 0];
  const ez = [Math.cos(de) * Math.cos(ra), Math.cos(de) * Math.sin(ra), Math.sin(de)];
  const ey = [ez[1]! * ex[2]! - ez[2]! * ex[1]!, ez[2]! * ex[0]! - ez[0]! * ex[2]!, ez[0]! * ex[1]! - ez[1]! * ex[0]!];
  const out: number[] = [];
  for (const [o, k] of [[0, 1], [3, TU]] as const)
    for (const a of [ex, ey, ez]) out.push(k * (a[0]! * s[o]! + a[1]! * s[o + 1]! + a[2]! * s[o + 2]!));
  return out;
}

/** The real moons at the 2007 epoch. */
export function realState(): Float64Array {
  return Float64Array.from([...toEquator(STATE_JANUS), ...toEquator(STATE_EPIMETHEUS)]);
}

/** Two moons on round, flat orbits, with Janus phi (rad) ahead and a_J - a_E = da (km). */
export function roundState(phi: number, da: number): Float64Array {
  const y = new Float64Array(12);
  const put = (o: number, a: number, th: number, m: number) => {
    const v = a * meanMotion(a, m) * TU;
    y[o] = a * Math.cos(th);
    y[o + 1] = a * Math.sin(th);
    y[o + 3] = -v * Math.sin(th);
    y[o + 4] = v * Math.cos(th);
  };
  put(0, A_MEAN + SHARE_J * da, phi, GM_JANUS);
  put(6, A_MEAN - SHARE_E * da, 0, GM_EPIMETHEUS);
  return y;
}

export interface Elements {
  /** mean longitude, rad */
  lon: number;
  /** orbit size from the polar angular momentum, km (before the small e and i correction) */
  a: number;
  e: number;
  i: number;
}

/**
 * Orbit size and mean longitude of one moon, free of the wobble that Saturn's flattening
 * puts on ordinary (osculating) elements. The polar angular momentum h is untouched by an
 * axisymmetric planet, so h^2 = GM a (1 + oblateness) gives a clean size; the longitude is
 * corrected for the ellipse to first order in e.
 */
export function elements(y: ArrayLike<number>, o: number, gmMoon: number): Elements {
  const X = y[o]!;
  const Y = y[o + 1]!;
  const Z = y[o + 2]!;
  const u = y[o + 3]!;
  const v = y[o + 4]!;
  const w = y[o + 5]!;
  const r = Math.hypot(X, Y, Z);
  const h = X * v - Y * u;
  const gm = (SATURN.gm + gmMoon) * TU * TU;
  let a = A_MEAN;
  for (let k = 0; k < 6; k++) a = (h * h) / (gm * oblateness(a));
  const n = h / (a * a);
  const rd = (X * u + Y * v + Z * w) / r;
  const es = rd / (n * a);
  const ec = a / r - 1;
  return { lon: Math.atan2(Y, X) - 2 * es, a, e: Math.hypot(es, ec), i: Math.hypot(Z / r, w / (n * a)) };
}

export const CHUNK_FIELDS = 3;
/** an end time the runs never reach (about 3,000 years) */
const HORIZON = 1e7;

/**
 * Runs the full equations and samples them once a day as (phi, da, lon): Janus's lead over
 * Epimetheus in [0, 2 pi) (rad), a_J - a_E (km), and the mass-weighted mean longitude (rad,
 * modulo 2 pi).
 */
export class MoonRun {
  private readonly s: Dop853;
  private readonly buf = new Float64Array(12);
  private readonly cJ: number;
  private readonly cE: number;
  day = 0;

  /** `real` starts from the Cassini-fitted states at day 0; otherwise round orbits at (phi, da). */
  constructor(start: { real: true } | { real: false; phi: number; da: number }, rtol = 1e-10) {
    this.s = new Dop853(rhs, 0, start.real ? realState() : roundState(start.phi, start.da), { rtol, atol: rtol * 1e3 });
    // the size of an orbit with eccentricity e and tilt i is h's round-orbit size times 1 + e^2 + i^2
    const c = (o: number, gm: number) => {
      if (!start.real) return 1;
      const p = new Dop853(rhs, 0, realState(), { rtol, atol: rtol * 1e3 });
      const d = new Float64Array(12);
      let e2 = 0;
      let i2 = 0;
      const N = 400;
      for (let k = 1; k <= N; k++) {
        const t = (k / N) * 20 * TU_PER_DAY;
        while (p.t < t) p.step(20 * TU_PER_DAY);
        p.dense.evaluate(t, d);
        const el = elements(d, o, gm);
        e2 += (el.e * el.e) / N;
        i2 += (el.i * el.i) / N;
      }
      return 1 + e2 + i2;
    };
    this.cJ = c(0, GM_JANUS);
    this.cE = c(6, GM_EPIMETHEUS);
  }

  /** Samples days [day, day + n); step -1 runs backwards in time. */
  next(n: number, step: 1 | -1 = 1): Float64Array {
    const out = new Float64Array(n * CHUNK_FIELDS);
    for (let k = 0; k < n; k++) {
      const t = this.day * TU_PER_DAY;
      while ((t - this.s.t) * step > 0) this.s.step(HORIZON * step);
      if (t === this.s.t) this.buf.set(this.s.y);
      else this.s.dense.evaluate(t, this.buf);
      const J = elements(this.buf, 0, GM_JANUS);
      const E = elements(this.buf, 6, GM_EPIMETHEUS);
      const phi = mod2pi(J.lon - E.lon);
      out[CHUNK_FIELDS * k] = phi;
      out[CHUNK_FIELDS * k + 1] = J.a * this.cJ - E.a * this.cE;
      out[CHUNK_FIELDS * k + 2] = mod2pi(E.lon + SHARE_E * phi);
      this.day += step;
    }
    return out;
  }
}

export function mod2pi(x: number): number {
  const t = 2 * Math.PI;
  return ((x % t) + t) % t;
}
