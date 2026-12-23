import { SATURN } from './saturn';

/**
 * A probe let go straight above Saturn's north pole with a sideways push, in the plane through
 * both poles. Saturn pulls as a single point; the ground is its flattened cloud top.
 * x is the way the push points, y is up along the pole. Lengths in km, time in s.
 */

const GM = SATURN.gm;

/** Distance from the centre to the cloud tops at angle th from the north pole. */
export const cloudTop = (th: number) => 1 / Math.hypot(Math.cos(th) / SATURN.rPol, Math.sin(th) / SATURN.rEq);

/** Push for a round orbit, and the least push that never comes back. */
export const roundSpeed = (r: number) => Math.sqrt(GM / r);
export const escapeSpeed = (r: number) => Math.sqrt((2 * GM) / r);

/** Distance at angle th from the start: a conic with the start as its nearest or farthest point. */
export function distanceAt(r0: number, v: number, th: number): number {
  const p = (r0 * v) ** 2 / GM;
  const d = 1 + (p / r0 - 1) * Math.cos(th);
  return d > 0 ? p / d : Infinity;
}

/** Angle from the start at which the probe meets the cloud tops, or null if it misses. */
export function impact(r0: number, v: number): number | null {
  if (v <= 0) return 0;
  const gap = (th: number) => distanceAt(r0, v, th) - cloudTop(th);
  const N = 720;
  for (let k = 1; k <= N; k++) {
    if (gap((k / N) * Math.PI) > 0) continue;
    let [lo, hi] = [((k - 1) / N) * Math.PI, (k / N) * Math.PI];
    for (let i = 0; i < 50; i++) {
      const m = (lo + hi) / 2;
      if (gap(m) > 0) lo = m;
      else hi = m;
    }
    return hi;
  }
  return null;
}

/** The least push that misses Saturn. */
export function missSpeed(r0: number): number {
  let [lo, hi] = [0, roundSpeed(r0)];
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (impact(r0, m) === null) hi = m;
    else lo = m;
  }
  return hi;
}

export type Fate = 'hits' | 'oval' | 'circle' | 'leaves';

export function fate(r0: number, v: number): Fate {
  if (impact(r0, v) !== null) return 'hits';
  if (v >= escapeSpeed(r0)) return 'leaves';
  return Math.abs((v / roundSpeed(r0)) ** 2 - 1) < 0.015 ? 'circle' : 'oval';
}

/** Farthest and nearest distance and the time for one round (all infinite where the probe leaves). */
export function rounds(r0: number, v: number): { near: number; far: number; period: number } {
  const other = distanceAt(r0, v, Math.PI);
  const a = (r0 + other) / 2;
  return { near: Math.min(r0, other), far: Math.max(r0, other), period: 2 * Math.PI * Math.sqrt(a ** 3 / GM) };
}

/** Stumpff functions c2 and c3. */
function stumpff(z: number): [number, number] {
  if (Math.abs(z) < 1e-3) return [1 / 2 - z / 24 + (z * z) / 720, 1 / 6 - z / 120 + (z * z) / 5040];
  const s = Math.sqrt(Math.abs(z));
  return z > 0 ? [(1 - Math.cos(s)) / z, (s - Math.sin(s)) / (z * s)] : [(1 - Math.cosh(s)) / z, (Math.sinh(s) - s) / (-z * s)];
}

/** Position t seconds after the start, for any push: Kepler's problem in universal variables. */
export function coast(r0: number, v: number, t: number): { x: number; y: number } {
  const k = Math.sqrt(GM);
  const alpha = 2 / r0 - (v * v) / GM;
  // time of flight grows steadily with s, so bisection inside a bracket always finds it
  const time = (s: number) => {
    const [, c3] = stumpff(alpha * s * s);
    return ((1 - alpha * r0) * s ** 3 * c3 + r0 * s) / k;
  };
  if (alpha > 0) t %= (2 * Math.PI) / (k * alpha ** 1.5);
  let hi = Math.sqrt(r0);
  while (time(hi) < t) hi *= 2;
  let lo = 0;
  let s = (lo + hi) / 2;
  for (let i = 0; i < 80 && hi - lo > 1e-13 * hi; i++) {
    const [c2] = stumpff(alpha * s * s);
    const err = time(s) - t;
    if (Math.abs(err) < 1e-7) break;
    if (err > 0) hi = s;
    else lo = s;
    const next = s - (err * k) / ((1 - alpha * r0) * s * s * c2 + r0);
    s = next > lo && next < hi ? next : (lo + hi) / 2;
  }
  const [c2, c3] = stumpff(alpha * s * s);
  return { x: v * (t - (s ** 3 * c3) / k), y: r0 - s * s * c2 };
}
