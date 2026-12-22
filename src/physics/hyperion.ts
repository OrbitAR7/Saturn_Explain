import { Dop853 } from './dop853';
import { radiusAnomaly } from './kepler';
import { HYPERION } from './moons';

/**
 * Hyperion's rotation on a fixed ellipse around Saturn (Wisdom, Peale & Mignard 1984). Time
 * is the mean anomaly, so one orbit is 2 pi and spin rates are in turns per orbit; lengths
 * are in units of the orbit's semimajor axis. Longitudes are measured from periapsis.
 */
export const ECC = HYPERION.e;
export const MOM = { A: HYPERION.A, B: HYPERION.B, C: 1 } as const;
/** asphericity: w0^2 = 3 (B - A) / C */
export const W0 = Math.sqrt(3 * (MOM.B - MOM.A));
export const TAU = 2 * Math.PI;

// ----- the flat model: the spin axis held upright --------------------------------------------

const STEPS = 100;
/** (1/r^3, f) at every half step of one orbit */
const table = (() => {
  const c = new Float64Array(2 * STEPS + 1);
  const f = new Float64Array(2 * STEPS + 1);
  for (let k = 0; k <= 2 * STEPS; k++) {
    const p = radiusAnomaly((k / (2 * STEPS)) * TAU, ECC);
    c[k] = 1 / p.r ** 3;
    f[k] = p.f;
  }
  return { c, f };
})();

/** One orbit of th'' = -(w0^2 / 2r^3) sin 2(th - f), from periapsis to periapsis (RK4). */
export function section(th: number, p: number, out: Float64Array): Float64Array {
  const dt = TAU / STEPS;
  const k = -0.5 * W0 * W0;
  const { c, f } = table;
  for (let i = 0; i < 2 * STEPS; i += 2) {
    const k1 = k * c[i]! * Math.sin(2 * (th - f[i]!));
    const k2 = k * c[i + 1]! * Math.sin(2 * (th + 0.5 * dt * p - f[i + 1]!));
    const k3 = k * c[i + 1]! * Math.sin(2 * (th + 0.5 * dt * p + 0.25 * dt * dt * k1 - f[i + 1]!));
    const k4 = k * c[i + 2]! * Math.sin(2 * (th + dt * p + 0.5 * dt * dt * k2 - f[i + 2]!));
    th += dt * p + ((dt * dt) / 6) * (k1 + k2 + k3);
    p += (dt / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
  }
  out[0] = th;
  out[1] = p;
  return out;
}

// ----- free rotation in three dimensions ------------------------------------------------------

/**
 * State: quaternion [w x y z] from body to space, then the spin vector in body axes. The body's
 * x, y and z axes are its long, middle and short ones; space z is the orbit's pole.
 */
export function rhs(t: number, y: Float64Array, d: Float64Array, e: number = ECC): void {
  const { r, f } = radiusAnomaly(t, e);
  const [w, a, b, c] = [y[0]!, y[1]!, y[2]!, y[3]!];
  const [p, q, s] = [y[4]!, y[5]!, y[6]!];
  // direction to Saturn in body axes (the line has no sign, so away from Saturn does as well)
  const cx = Math.cos(f);
  const cy = Math.sin(f);
  const nx = (1 - 2 * (b * b + c * c)) * cx + 2 * (a * b + w * c) * cy;
  const ny = 2 * (a * b - w * c) * cx + (1 - 2 * (a * a + c * c)) * cy;
  const nz = 2 * (a * c + w * b) * cx + 2 * (b * c - w * a) * cy;
  const g = 3 / (r * r * r);
  d[0] = 0.5 * (-a * p - b * q - c * s);
  d[1] = 0.5 * (w * p + b * s - c * q);
  d[2] = 0.5 * (w * q + c * p - a * s);
  d[3] = 0.5 * (w * s + a * q - b * p);
  d[4] = ((MOM.B - MOM.C) / MOM.A) * (q * s - g * ny * nz);
  d[5] = ((MOM.C - MOM.A) / MOM.B) * (s * p - g * nz * nx);
  d[6] = ((MOM.A - MOM.B) / MOM.C) * (p * q - g * nx * ny);
}

/** Start at periapsis: long axis at th, spinning at rate p about the short axis, tipped by `tilt` about the long axis. */
export function start(th: number, p: number, tilt = 0): Float64Array {
  const [c, s, u, v] = [Math.cos(th / 2), Math.sin(th / 2), Math.cos(tilt / 2), Math.sin(tilt / 2)];
  // turn about z by th, then about the body's own long axis by tilt
  return Float64Array.from([c * u, c * v, s * v, s * u, 0, 0, p]);
}

/** Angle of the short axis from the orbit's pole, rad. */
export const lean = (y: ArrayLike<number>) => Math.acos(Math.max(-1, Math.min(1, 1 - 2 * (y[1]! ** 2 + y[2]! ** 2))));

/** What the map shows of a 3D state: long axis's longitude in the orbit plane, and the spin about the orbit's pole. */
export function onMap(y: ArrayLike<number>): { th: number; p: number } {
  const [w, a, b, c, p, q, s] = [y[0]!, y[1]!, y[2]!, y[3]!, y[4]!, y[5]!, y[6]!];
  return {
    th: Math.atan2(2 * (a * b + w * c), 1 - 2 * (b * b + c * c)),
    p: 2 * (a * c - w * b) * p + 2 * (b * c + w * a) * q + (1 - 2 * (a * a + b * b)) * s,
  };
}

/** Angle between two orientations, rad, not telling a body from itself turned half way about an axis. */
export function apart(y: ArrayLike<number>, z: ArrayLike<number>): number {
  const dot = Math.abs(y[0]! * z[0]! + y[1]! * z[1]! + y[2]! * z[2]! + y[3]! * z[3]!);
  return 2 * Math.acos(Math.min(1, dot));
}

/** The full rotation, run forward and read at any time inside the last step. */
export class Spin {
  readonly s: Dop853;
  readonly y = new Float64Array(7);
  constructor(y0: ArrayLike<number>, t0 = 0, rtol = 1e-10) {
    this.s = new Dop853((t, y, d) => rhs(t, y, d), t0, y0, { rtol, atol: rtol });
    this.y.set(y0);
  }

  /** Moves on to time t (never backwards) and returns the state there. */
  to(t: number): Float64Array {
    while (this.s.t < t) this.s.step(1e9);
    if (t === this.s.t) this.y.set(this.s.y);
    else if (this.s.t > 0) this.s.dense.evaluate(t, this.y);
    // the integrator keeps the quaternion's length to its tolerance; the drawing wants it exact
    const l = Math.hypot(this.y[0]!, this.y[1]!, this.y[2]!, this.y[3]!);
    for (let k = 0; k < 4; k++) this.y[k]! /= l;
    return this.y;
  }
}
