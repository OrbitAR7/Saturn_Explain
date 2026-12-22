import { A_MEAN, DAY, GM_EPIMETHEUS, GM_JANUS, SATURN } from './saturn';

/**
 * The averaged co-orbital problem: two moons on nearly the same circular orbit.
 *
 *   phi  how far Janus is ahead of Epimetheus along the orbit (rad)
 *   x    difference of their orbit sizes over the mean one, (a_J - a_E) / a
 *
 * One orbit's average of their pull leaves a Hamiltonian with one degree of freedom,
 *
 *   H = -n K,   K = (3/4) x^2 + 2 mu R(phi),   R(phi) = 1 / (2 |sin(phi/2)|) - cos(phi),
 *   phi' = dH/dx = -(3/2) n x,   x' = -dH/dphi = 2 n mu R'(phi),
 *
 * with mu = (m_J + m_E) / M. K is constant along a motion, so the curves K = const are the
 * orbits. See Yoder, Colombo, Synnott & Yoder (1983), Icarus 53, 431, and Murray & Dermott,
 * Solar System Dynamics (1999), chapter 3.
 */
export const MU = (GM_JANUS + GM_EPIMETHEUS) / SATURN.gm;
/** Each moon's share of a change in the separation (the lighter one moves more). */
export const SHARE_J = GM_EPIMETHEUS / (GM_JANUS + GM_EPIMETHEUS);
export const SHARE_E = GM_JANUS / (GM_JANUS + GM_EPIMETHEUS);

const TAU = 2 * Math.PI;

/** Mean motion of a circular equatorial orbit of radius a, rad/s, with Saturn's J2, J4, J6. */
export function meanMotion(a: number, gmMoon = 0): number {
  return Math.sqrt(((SATURN.gm + gmMoon) * oblateness(a)) / (a * a * a));
}

/** Radial gravity in the equator plane over the point-mass value. */
export function oblateness(a: number): number {
  const q = (SATURN.rRef / a) ** 2;
  return 1 + 1.5 * SATURN.j2 * q - (15 / 8) * SATURN.j4 * q * q + (35 / 16) * SATURN.j6 * q * q * q;
}

/** Mean motion of the shared orbit, rad/day. */
export const N_DAY = meanMotion(A_MEAN) * DAY;

export function R(phi: number): number {
  return 1 / (2 * Math.abs(Math.sin(phi / 2))) - Math.cos(phi);
}

export function dR(phi: number): number {
  const s = Math.sin(phi / 2);
  return Math.sin(phi) - (Math.sign(s) * Math.cos(phi / 2)) / (4 * s * s);
}

/** The conserved quantity, scaled so that the two tadpole centres are at 0.5 and L3 is at 1.5. */
export function level(phi: number, da: number): number {
  const x = da / A_MEAN;
  return (0.375 * x * x) / MU + R(phi);
}

/** The level of the separatrix, through phi = 180 degrees. */
export const SEPARATRIX = 1.5;

/** |a_J - a_E| in km on a level curve at phi, or NaN where the curve does not reach. */
export function daAt(lev: number, phi: number): number {
  const v = (lev - R(phi)) * MU / 0.375;
  return v < 0 ? NaN : A_MEAN * Math.sqrt(v);
}

/** Widest separation of the tadpole region, km, at phi = 60 or 300 degrees. */
export const SEPARATRIX_KM = daAt(SEPARATRIX, Math.PI / 3);

function bisect(f: (x: number) => number, a: number, b: number): number {
  let fa = f(a);
  for (let i = 0; i < 80; i++) {
    const m = 0.5 * (a + b);
    const fm = f(m);
    if (fa > 0 === fm > 0) {
      a = m;
      fa = fm;
    } else b = m;
  }
  return 0.5 * (a + b);
}

export interface Curve {
  kind: 'horseshoe' | 'tadpole';
  phiMin: number;
  phiMax: number;
  /** closed loop, n points: phi (rad) */
  phi: Float64Array;
  /** and a_J - a_E (km) */
  da: Float64Array;
}

/** The level curve through (phi, da), as a closed loop of 2m points. */
export function curveThrough(phi: number, da: number, m = 240): Curve {
  phi = ((phi % TAU) + TAU) % TAU;
  const lev = level(phi, da);
  const f = (p: number) => R(p) - lev;
  const third = Math.PI / 3;
  let lo: number;
  let hi: number;
  const kind = lev > SEPARATRIX ? 'horseshoe' : 'tadpole';
  if (kind === 'horseshoe') {
    lo = bisect(f, 1e-6, third);
    hi = TAU - lo;
  } else {
    lo = lev <= 0.5 ? third : bisect(f, 1e-6, third);
    hi = lev <= 0.5 ? third : bisect(f, third, Math.PI);
    if (phi > Math.PI) [lo, hi] = [TAU - hi, TAU - lo];
  }
  const P = new Float64Array(2 * m);
  const D = new Float64Array(2 * m);
  for (let i = 0; i < 2 * m; i++) {
    // cosine spacing packs points at the two turns, where the curve is steep
    const c = Math.cos((Math.PI * i) / m);
    const p = 0.5 * (lo + hi) + 0.5 * (hi - lo) * c;
    P[i] = p;
    const v = daAt(lev, p);
    D[i] = (i <= m ? 1 : -1) * (Number.isNaN(v) ? 0 : v);
  }
  D[0] = D[m] = 0;
  return { kind, phiMin: lo, phiMax: hi, phi: P, da: D };
}

/** Rates of the averaged motion: d(phi)/dt in rad/day and d(da)/dt in km/day. */
export function averagedRates(phi: number, da: number): [number, number] {
  return [-1.5 * N_DAY * (da / A_MEAN), 2 * N_DAY * MU * dR(phi) * A_MEAN];
}

/** Small tadpole librations: period in days, 2 pi / (n sqrt(27 mu / 4)). */
export const TADPOLE_PERIOD_DAYS = TAU / (N_DAY * Math.sqrt((27 / 4) * MU));
