import { Dop853 } from './dop853';
import { DAY, SATURN } from './saturn';

/**
 * An orbit in Saturn's equator plane, with Saturn as a point mass plus its flattening (J2).
 * Units: the reference radius of J2 for length, and sqrt(R^3/GM) for time, so GM = 1.
 *
 *   U(r) = h^2 / 2r^2 - 1/r - j / 2r^3        r'' = -dU/dr        th' = h / r^2
 *
 * r and r' repeat after one loop, the longitude th does not: that is the rosette.
 */
export const R = SATURN.rRef;
/** seconds in one time unit */
export const TIME = Math.sqrt(R ** 3 / SATURN.gm);
export const DAYS = TIME / DAY;
/** km/s in one speed unit */
export const SPEED = R / TIME;
export const J2 = SATURN.j2;

export const potential = (r: number, h: number, j: number) => (h * h) / (2 * r * r) - 1 / r - j / (2 * r ** 3);
/** -dU/dr */
export const pull = (r: number, h: number, j: number) => (h * h) / r ** 3 - 1 / (r * r) - (1.5 * j) / r ** 4;

/** h for which periapsis is at rp and apoapsis at ra. */
export function momentum(rp: number, ra: number, j: number): number {
  const g = (r: number) => 1 / r + j / (2 * r ** 3);
  return Math.sqrt((2 * (g(rp) - g(ra))) / (1 / rp ** 2 - 1 / ra ** 2));
}

/** Radius of the round orbit with angular momentum h (the bottom of the well). */
export function roundRadius(h: number, j: number): number {
  const p = h * h;
  return (p + Math.sqrt(p * p - 6 * j)) / 2;
}

/** Turning points of the orbit with energy E about the well at r0, or null if it escapes. */
export function turning(E: number, h: number, j: number): { rp: number; ra: number } | null {
  if (E >= 0) return null;
  const r0 = roundRadius(h, j);
  const solve = (lo: number, hi: number) => {
    // U - E changes sign once between the well and each side
    const s = Math.sign(potential(lo, h, j) - E) || 1;
    for (let k = 0; k < 200 && Math.abs(hi - lo) > 1e-15 * r0; k++) {
      const m = (lo + hi) / 2;
      if ((potential(m, h, j) - E) * s > 0) lo = m;
      else hi = m;
    }
    return (lo + hi) / 2;
  };
  let out = 2 * r0;
  while (potential(out, h, j) < E) out *= 2;
  // inside the well U rises to a peak (at the inner round orbit) before J2 takes over
  const peak = (3 * j) / (h * h + Math.sqrt(h ** 4 - 6 * j));
  let inn = Math.max(peak, 0.1 * r0);
  if (potential(inn, h, j) < E) inn = peak;
  return { rp: solve(inn, r0), ra: solve(out, r0) };
}

/** Angle turned in one loop, by Gauss-Chebyshev quadrature of h / (r^2 r'). */
export function loopAngle(rp: number, ra: number, h: number, j: number, n = 400): number {
  const E = potential(rp, h, j);
  const m = (rp + ra) / 2;
  const d = (ra - rp) / 2;
  let sum = 0;
  for (let k = 0; k < n; k++) {
    const x = Math.cos(((k + 0.5) * Math.PI) / n);
    const r = m + d * x;
    // 2(E - U) = (ra - r)(r - rp) * g(r); the square-root ends are absorbed by the weights
    sum += (h / (r * r)) * Math.sqrt((d * d * (1 - x * x)) / (2 * (E - potential(r, h, j))));
  }
  return (2 * Math.PI * sum) / n;
}

const N = 720;

/** One loop from periapsis to periapsis; every later loop is the same one, turned. */
export class Rosette {
  /** time for one loop */
  period = 0;
  /** angle turned in one loop, rad */
  turn = 0;
  readonly r = new Float64Array(N + 1);
  readonly v = new Float64Array(N + 1);
  readonly th = new Float64Array(N + 1);

  constructor(
    readonly h: number,
    readonly rp: number,
    readonly ra: number,
    readonly j: number,
  ) {
    const f = (_t: number, y: Float64Array, dy: Float64Array) => {
      dy[0] = y[1]!;
      dy[1] = pull(y[0]!, h, j);
      dy[2] = h / (y[0]! * y[0]!);
    };
    const s = new Dop853(f, 0, [rp, 0, 0], { rtol: 1e-12, atol: 1e-13 });
    const y = new Float64Array(3);
    // find the return to periapsis: r' goes from negative to positive
    let end = 0;
    const guess = 2 * Math.PI * Math.sqrt(((rp + ra) / 2) ** 3);
    while (s.t < 3 * guess) {
      const before = s.y[1]!;
      const t0 = s.t;
      s.step(3 * guess);
      if (before < 0 && s.y[1]! >= 0) {
        let lo = t0;
        let hi = s.t;
        for (let k = 0; k < 60; k++) {
          const m = (lo + hi) / 2;
          s.dense.evaluate(m, y);
          if (y[1]! < 0) lo = m;
          else hi = m;
        }
        end = (lo + hi) / 2;
        s.dense.evaluate(end, y);
        this.turn = y[2]!;
        break;
      }
    }
    this.period = end;
    const u = new Dop853(f, 0, [rp, 0, 0], { rtol: 1e-12, atol: 1e-13 });
    for (let k = 0; k <= N; k++) {
      const t = (k / N) * end;
      while (u.t < t) u.step(3 * guess);
      if (k === 0) y.set([rp, 0, 0]);
      else u.dense.evaluate(t, y);
      this.r[k] = y[0]!;
      this.v[k] = y[1]!;
      this.th[k] = y[2]!;
    }
  }

  /** Radius, radial speed and longitude at time t, by cubic Hermite between the samples. */
  at(t: number): { r: number; v: number; th: number } {
    const loops = Math.floor(t / this.period);
    const x = (t / this.period - loops) * N;
    const k = Math.min(N - 1, Math.floor(x));
    const f = x - k;
    const dt = this.period / N;
    const [a, b, c, d] = [(1 + 2 * f) * (1 - f) ** 2, f * (1 - f) ** 2 * dt, f * f * (3 - 2 * f), f * f * (f - 1) * dt];
    const r0 = this.r[k]!;
    const r1 = this.r[k + 1]!;
    const v0 = this.v[k]!;
    const v1 = this.v[k + 1]!;
    return {
      r: a * r0 + b * v0 + c * r1 + d * v1,
      v: a * v0 + b * pull(r0, this.h, this.j) + c * v1 + d * pull(r1, this.h, this.j),
      th: a * this.th[k]! + (b * this.h) / r0 ** 2 + c * this.th[k + 1]! + (d * this.h) / r1 ** 2 + loops * this.turn,
    };
  }

  /** Time since periapsis at which the loop passes (r, sign of v). */
  timeAt(r: number, v: number): number {
    let best = 0;
    let err = Infinity;
    const sv = 1 / (Math.max(...this.v) || 1);
    const sr = 1 / (this.ra - this.rp || 1);
    for (let k = 0; k < N; k++) {
      const e = ((this.r[k]! - r) * sr) ** 2 + ((this.v[k]! - v) * sv) ** 2;
      if (e < err) {
        err = e;
        best = k;
      }
    }
    return (best / N) * this.period;
  }
}

/** Turn of the ellipse per loop to first order in J2, rad: 3 pi J2 (R/p)^2. */
export const firstOrderTurn = (p: number, j: number) => (3 * Math.PI * j) / (p * p);

/**
 * Apsidal precession of a nearly round equatorial orbit of size a (km), degrees a day, from
 * J2, J4 and J6: n minus the radial frequency.
 */
export function apsidalRate(a: number): number {
  const q = (SATURN.rRef / a) ** 2;
  const [c2, c4, c6] = [1.5 * SATURN.j2 * q, -(15 / 8) * SATURN.j4 * q * q, (35 / 16) * SATURN.j6 * q ** 3];
  const n0 = Math.sqrt(SATURN.gm / a ** 3);
  const n = n0 * Math.sqrt(1 + c2 + c4 + c6);
  const kappa = n0 * Math.sqrt(1 - c2 - 3 * c4 - 5 * c6);
  return ((n - kappa) * DAY * 180) / Math.PI;
}
