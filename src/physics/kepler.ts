/** Two-body motion: Kepler's equation, conversions, and the velocity circle. */

export type Vec3 = [number, number, number];

/** Eccentric anomaly from mean anomaly (rad), Newton with a safe start. */
export function eccentricAnomaly(M: number, e: number): number {
  const k = Math.round(M / (2 * Math.PI));
  const m = M - 2 * Math.PI * k;
  let E = m + (e > 0.8 ? Math.sign(m) * 0.85 * e : e * Math.sin(m));
  for (let i = 0; i < 60; i++) {
    const d = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    // a step longer than 1 rad only happens far from the root at high e
    E -= Math.max(-1, Math.min(1, d));
    if (Math.abs(d) < 1e-15) break;
  }
  return E + 2 * Math.PI * k;
}

/** Radius (in units of a) and true anomaly at mean anomaly M. */
export function radiusAnomaly(M: number, e: number): { r: number; f: number } {
  const E = eccentricAnomaly(M, e);
  return { r: 1 - e * Math.cos(E), f: E + 2 * Math.atan2(e * Math.sin(E), 1 + Math.sqrt(1 - e * e) - e * Math.cos(E)) };
}

/**
 * A planar orbit about a point mass, stored as its conserved quantities: angular momentum h
 * and the eccentricity vector (ex, ey), which points at periapsis.
 */
export interface Planar {
  gm: number;
  h: number;
  ex: number;
  ey: number;
}

export function planarFrom(gm: number, x: number, y: number, u: number, v: number): Planar {
  const h = x * v - y * u;
  const r = Math.hypot(x, y);
  return { gm, h, ex: (v * h) / gm - x / r, ey: (-u * h) / gm - y / r };
}

/**
 * The velocity circle (hodograph). At longitude th the velocity is
 *   v = (GM/h) * [ (-sin th, cos th) + (-ey, ex) ],
 * so it lies on a circle of radius GM/h centred at (GM/h)(-ey, ex).
 */
export function circleOf(o: Planar): { radius: number; cx: number; cy: number } {
  const k = o.gm / o.h;
  return { radius: Math.abs(k), cx: -k * o.ey, cy: k * o.ex };
}

/** Position and velocity at true longitude th. */
export function planarAt(o: Planar, th: number): { x: number; y: number; u: number; v: number; r: number } {
  const c = Math.cos(th);
  const s = Math.sin(th);
  const r = (o.h * o.h) / o.gm / (1 + o.ex * c + o.ey * s);
  const k = o.gm / o.h;
  return { x: r * c, y: r * s, u: k * (-s - o.ey), v: k * (c + o.ex), r };
}

export const eccentricity = (o: Planar) => Math.hypot(o.ex, o.ey);
export const semiMajor = (o: Planar) => (o.h * o.h) / o.gm / (1 - o.ex * o.ex - o.ey * o.ey);
export const periapsis = (o: Planar) => (o.h * o.h) / o.gm / (1 + eccentricity(o));

/** True longitude after moving on by dt from true longitude th (closed orbits, either way round). */
export function planarAdvance(o: Planar, th: number, dt: number): number {
  if (o.h < 0) return -planarAdvance({ gm: o.gm, h: -o.h, ex: o.ex, ey: -o.ey }, -th, dt);
  const e = eccentricity(o);
  const w = Math.atan2(o.ey, o.ex);
  const n = Math.sqrt(o.gm / semiMajor(o) ** 3);
  const f = th - w;
  const b = Math.sqrt((1 - e) / (1 + e));
  const E = 2 * Math.atan(b * Math.tan(f / 2));
  const M = E - e * Math.sin(E) + n * dt;
  return w + radiusAnomaly(M, e).f;
}

/** Time for one round of an orbit of size a, s. */
export const roundTrip = (gm: number, a: number) => 2 * Math.PI * Math.sqrt(a ** 3 / gm);

/** Distance and radial speed of an orbit of size a and eccentricity e at angle f past its closest point. */
export function radial(gm: number, a: number, e: number, f: number): { r: number; vr: number } {
  const p = a * (1 - e * e);
  return { r: p / (1 + e * Math.cos(f)), vr: Math.sqrt(gm / p) * e * Math.sin(f) };
}

/** Of the orbits of size a, the one that is at distance r with radial speed vr: its e, and where on it. */
export function shapeFrom(gm: number, a: number, r: number, vr: number): { e: number; f: number } {
  // speed from the size, sideways speed from what is left, and angular momentum from that
  const side = Math.max(0, gm * (2 / r - 1 / a) - vr * vr);
  const p = (r * r * side) / gm;
  const e = Math.sqrt(Math.max(0, 1 - p / a));
  return { e, f: Math.atan2(vr * Math.sqrt(p / gm), p / r - 1) };
}

export interface Orbit {
  a: number;
  e: number;
  i: number;
  /** argument of periapsis, from the ascending node */
  w: number;
  node: number;
  /** mean anomaly */
  M: number;
}

/** Unit vectors in the orbit plane: towards periapsis (p) and 90 degrees ahead (q). */
export function planeAxes(i: number, w: number, node: number): { p: Vec3; q: Vec3; n: Vec3 } {
  const [cw, sw, cn, sn, ci, si] = [Math.cos(w), Math.sin(w), Math.cos(node), Math.sin(node), Math.cos(i), Math.sin(i)];
  return {
    p: [cn * cw - sn * sw * ci, sn * cw + cn * sw * ci, sw * si],
    q: [-cn * sw - sn * cw * ci, -sn * sw + cn * cw * ci, cw * si],
    n: [sn * si, -cn * si, ci],
  };
}

/** Cartesian state [x y z u v w] from elements (rad). */
export function toState(gm: number, o: Orbit): number[] {
  const { p, q } = planeAxes(o.i, o.w, o.node);
  const E = eccentricAnomaly(o.M, o.e);
  const b = Math.sqrt(1 - o.e * o.e);
  const x = o.a * (Math.cos(E) - o.e);
  const y = o.a * b * Math.sin(E);
  const k = Math.sqrt(gm / o.a) / (1 - o.e * Math.cos(E));
  const u = -k * Math.sin(E);
  const v = k * b * Math.cos(E);
  return [0, 1, 2].map((j) => x * p[j]! + y * q[j]!).concat([0, 1, 2].map((j) => u * p[j]! + v * q[j]!));
}

/** Elements from a Cartesian state; the node of an untilted orbit is put on the x axis. */
export function toElements(gm: number, s: ArrayLike<number>): Orbit {
  const [x, y, z, u, v, w] = [s[0]!, s[1]!, s[2]!, s[3]!, s[4]!, s[5]!];
  const h: Vec3 = [y * w - z * v, z * u - x * w, x * v - y * u];
  const H = Math.hypot(...h);
  const r = Math.hypot(x, y, z);
  const v2 = u * u + v * v + w * w;
  const e: Vec3 = [(v * h[2] - w * h[1]) / gm - x / r, (w * h[0] - u * h[2]) / gm - y / r, (u * h[1] - v * h[0]) / gm - z / r];
  const ec = Math.hypot(...e);
  const a = 1 / (2 / r - v2 / gm);
  const flat = Math.hypot(h[0], h[1]) < 1e-12 * H;
  const node = flat ? 0 : Math.atan2(h[0], -h[1]);
  const i = Math.atan2(Math.hypot(h[0], h[1]), h[2]);
  const { p, q } = planeAxes(i, 0, node);
  const wp = ec < 1e-14 ? 0 : Math.atan2(e[0] * q[0] + e[1] * q[1] + e[2] * q[2], e[0] * p[0] + e[1] * p[1] + e[2] * p[2]);
  const rv = x * u + y * v + z * w;
  const E = ec < 1e-14 ? 0 : Math.atan2(rv / Math.sqrt(gm * a), 1 - r / a);
  const M = ec < 1e-14 ? Math.atan2(x * q[0] + y * q[1] + z * q[2], x * p[0] + y * p[1] + z * p[2]) : E - ec * Math.sin(E);
  return { a, e: ec, i, w: wp, node, M };
}
