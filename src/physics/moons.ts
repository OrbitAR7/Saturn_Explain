/**
 * Constants for the chapters beyond Janus and Epimetheus. Lengths in km, GM in km^3/s^2,
 * angles in degrees, periods in days.
 *
 * JPL-SATS   JPL Solar System Dynamics, planetary satellite mean elements and physical
 *            parameters (ssd.jpl.nasa.gov/sats), epoch 2000-01-01.5 TDB.
 * JPL-PLAN   JPL, approximate positions of the planets, table 1 (1800 to 2050).
 * JPL-CONST  JPL astrodynamic parameters (DE440).
 * IESS       Iess et al. (2014), Science 344, 78: Enceladus's gravity from Cassini.
 * WPM        Wisdom, Peale & Mignard (1984), Icarus 58, 137.
 * NSSDC      NASA NSSDCA Saturnian satellite fact sheet.
 */

/** Mean distance (km), time for one round (days) and mean radius (km): JPL-SATS (SAT441). */
export const ROUND_MOONS = {
  Mimas: { a: 186000, period: 0.942422, radius: 198.2 },
  Enceladus: { a: 238400, period: 1.370218, radius: 252.1 },
  Tethys: { a: 295000, period: 1.887802, radius: 531.1 },
  Dione: { a: 377700, period: 2.736916, radius: 561.4 },
  Rhea: { a: 527200, period: 4.517503, radius: 763.5 },
  Titan: { a: 1221900, period: 15.945448, radius: 2574.8 },
} as const;

/** GM, radius and orbit: JPL-SATS. J2 and C22: IESS, taken with the mean radius as reference. */
export const ENCELADUS = {
  gm: 7.21037,
  radius: 252.1,
  a: 238400,
  period: 1.370218,
  j2: 5435.2e-6,
  c22: 1549.8e-6,
} as const;

/** JPL-SATS (SAT456), ecliptic of J2000. */
export const KIVIUQ = { a: 11307400, e: 0.275, w: 91.8, M: 183.2, i: 48.0, node: 352.7, period: 448.9076 } as const;
export const IJIRAQ = { a: 11344700, e: 0.293, w: 68.6, M: 83.4, i: 49.2, node: 152.5, period: 451.1201 } as const;

/** Saturn's orbit about the Sun at J2000, with its longitude of perihelion and mean longitude: JPL-PLAN. */
export const SATURN_ORBIT = { a: 9.53667594 * 149597870.7, e: 0.05386179, i: 2.48599187, node: 113.66242448, peri: 92.59887831, L: 49.95424423 } as const;
/** JPL-CONST */
export const GM_SUN = 1.32712440041279419e11;
/** Saturn's equator against its orbit, degrees: NSSDC Saturn fact sheet. */
export const OBLIQUITY = 26.73;

export const HYPERION = {
  /** JPL-SATS */
  a: 1481500,
  period: 21.276658,
  /** eccentricity used by WPM; JPL-SATS gives 0.105 */
  e: 0.1,
  /** WPM: principal moments over the largest one, from Voyager 2 images */
  A: 0.5956,
  B: 0.8595,
  /** half-lengths, km: NSSDC */
  radii: [180, 133, 103],
} as const;

/** Apsidal precession periods, years, and mean elements: JPL-SATS (SAT415). */
export const PROMETHEUS = { a: 139400, period: 0.615878, apsis: 0.357 } as const;
export const PANDORA = { a: 141700, period: 0.631369, apsis: 0.379 } as const;

/** Saturn's north pole on the sky at J2000, degrees (IAU, from the JPL planetary constants file) */
export const POLE = { ra: 40.589, dec: 83.537 };
