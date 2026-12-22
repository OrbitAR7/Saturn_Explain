import { Dop853 } from './dop853';
import { toElements, toState, type Orbit } from './kepler';
import { ENCELADUS } from './moons';
import { DAY } from './saturn';

/**
 * A spacecraft close to Enceladus: Hill's equations. The frame turns with Enceladus, x points
 * away from Saturn, y along the moon's motion, z along its pole. Enceladus keeps one face to
 * Saturn, so its uneven gravity (J2 and C22) stands still in this frame.
 *
 * Units: Enceladus's radius for length, 1/n for time (n its orbital rate), so one trip around
 * Saturn takes 2 pi.
 */
export const RE = ENCELADUS.radius;
const n = (2 * Math.PI) / (ENCELADUS.period * DAY);
/** days in one time unit */
export const DAYS = 1 / (n * DAY);
export const GM = ENCELADUS.gm / (n * n * RE ** 3);

export interface Field {
  j2: number;
  c22: number;
}
export const REAL_FIELD: Field = { j2: ENCELADUS.j2, c22: ENCELADUS.c22 };
export const ROUND_FIELD: Field = { j2: 0, c22: 0 };

export function rhsFor(field: Field): (t: number, y: Float64Array, dy: Float64Array) => void {
  const { j2, c22 } = field;
  return (_t, y, dy) => {
    const X = y[0]!;
    const Y = y[1]!;
    const Z = y[2]!;
    const r2 = X * X + Y * Y + Z * Z;
    const i2 = 1 / r2;
    const g = GM * i2 * Math.sqrt(i2);
    const z2 = Z * Z * i2;
    const j = 1.5 * j2 * i2;
    const c = 3 * c22 * i2;
    const d = 5 * (X * X - Y * Y) * i2;
    const a = -1 + j * (5 * z2 - 1);
    dy[0] = y[3]!;
    dy[1] = y[4]!;
    dy[2] = y[5]!;
    dy[3] = 2 * y[4]! + 3 * X + g * X * (a + c * (2 - d));
    dy[4] = -2 * y[3]! + g * Y * (a + c * (-2 - d));
    dy[5] = -Z + g * Z * (-1 + j * (5 * z2 - 3) - c * d);
  };
}

/** Jacobi constant: twice the potential minus the speed squared. It never changes. */
export function jacobi(y: ArrayLike<number>, field: Field): number {
  const [X, Y, Z] = [y[0]!, y[1]!, y[2]!];
  const r2 = X * X + Y * Y + Z * Z;
  const r = Math.sqrt(r2);
  const U = (GM / r) * (1 - (field.j2 / (2 * r2)) * ((3 * Z * Z) / r2 - 1) + (3 * field.c22 * (X * X - Y * Y)) / (r2 * r2));
  return 3 * X * X - Z * Z + 2 * U - (y[3]! ** 2 + y[4]! ** 2 + y[5]! ** 2);
}

/** The ordinary ellipse the spacecraft is on at this moment, seen by an observer who does not turn. */
export function ellipse(y: ArrayLike<number>): Orbit {
  return toElements(GM, [y[0]!, y[1]!, y[2]!, y[3]! - y[1]!, y[4]! + y[0]!, y[5]!]);
}

/** What the map fixes: orbit size (km) and the tilt a round orbit would have (rad). */
export interface Setup {
  a: number;
  tilt: number;
}

/** Tilt of the orbit with eccentricity e on this map: sqrt(1 - e^2) cos i is the same everywhere. */
export function tiltAt(e: number, tilt: number): number {
  return Math.acos(Math.max(-1, Math.min(1, Math.cos(tilt) / Math.sqrt(1 - e * e))));
}

/**
 * Start for the map point (x, y) = (e cos w, e sin w): the spacecraft crosses the equator
 * going north, on the side facing away from Saturn.
 */
export function startState(x: number, y: number, s: Setup): Float64Array {
  const e = Math.hypot(x, y);
  const w = Math.atan2(y, x);
  // true anomaly -w puts the spacecraft on the node
  const E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(-w / 2), Math.sqrt(1 + e) * Math.cos(w / 2));
  const st = toState(GM, { a: s.a / RE, e, i: tiltAt(e, s.tilt), w, node: 0, M: E - e * Math.sin(E) });
  return Float64Array.from([st[0]!, st[1]!, st[2]!, st[3]! + st[1]!, st[4]! - st[0]!, st[5]!]);
}

const buf = new Float64Array(6);
const height = (y: Float64Array) => Math.hypot(y[0]!, y[1]!, y[2]!) - 1;

/** Finds the first moment below the surface inside the last step, or NaN. */
function impactIn(s: Dop853, t0: number): number {
  if (height(s.y) > 0) {
    // an orbit can dip under and come back within one step: look at the lowest of a few points
    if (height(s.y) > 0.25) return NaN;
    let under = NaN;
    for (let k = 1; k < 8; k++) {
      const t = t0 + ((s.t - t0) * k) / 8;
      s.dense.evaluate(t, buf);
      if (height(buf) < 0) {
        under = t;
        break;
      }
    }
    if (Number.isNaN(under)) return NaN;
    return bisect(s, t0, under);
  }
  return bisect(s, t0, s.t);
}

function bisect(s: Dop853, lo: number, hi: number): number {
  for (let k = 0; k < 50; k++) {
    const m = (lo + hi) / 2;
    s.dense.evaluate(m, buf);
    if (height(buf) > 0) lo = m;
    else hi = m;
  }
  return hi;
}

/** Days until the spacecraft hits the surface, or Infinity if it is still up after maxDays. */
export function lifetime(x: number, y: number, s: Setup, field: Field, maxDays: number, rtol = 1e-7): number {
  const y0 = startState(x, y, s);
  if (height(y0) <= 0) return 0;
  const d = new Dop853(rhsFor(field), 0, y0, { rtol, atol: rtol });
  const end = maxDays / DAYS;
  while (d.t < end) {
    const t0 = d.t;
    d.step(end);
    const hit = impactIn(d, t0);
    if (!Number.isNaN(hit)) return hit * DAYS;
  }
  return Infinity;
}

export interface Flight {
  /** days between samples */
  dt: number;
  /** x y z u v w per sample, in units of Enceladus's radius and 1/n */
  states: Float64Array;
  n: number;
  /** days to impact, or Infinity */
  impact: number;
  /** state at impact, if any */
  end: Float64Array | null;
}

/** Flies the full equations until impact or maxDays, sampled evenly. */
export function fly(x: number, y: number, s: Setup, field: Field, maxDays: number, dt = 1 / 720, rtol = 1e-11): Flight {
  const cap = Math.floor(maxDays / dt) + 1;
  const states = new Float64Array(6 * cap);
  const y0 = startState(x, y, s);
  states.set(y0);
  const d = new Dop853(rhsFor(field), 0, y0, { rtol, atol: rtol });
  const end = maxDays / DAYS;
  const step = dt / DAYS;
  let k = 1;
  if (height(y0) <= 0) return { dt, states, n: 1, impact: 0, end: y0 };
  while (k < cap && d.t < end) {
    const t0 = d.t;
    d.step(end + step);
    const hit = impactIn(d, t0);
    const stop = Number.isNaN(hit) ? d.t : hit;
    for (; k < cap && k * step <= stop; k++) {
      d.dense.evaluate(k * step, buf);
      states.set(buf, 6 * k);
    }
    if (!Number.isNaN(hit)) {
      const last = new Float64Array(6);
      d.dense.evaluate(hit, last);
      return { dt, states: states.subarray(0, 6 * k), n: k, impact: hit * DAYS, end: last };
    }
  }
  return { dt, states: states.subarray(0, 6 * k), n: k, impact: Infinity, end: null };
}
