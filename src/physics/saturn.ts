/**
 * Constants, each with its source. Lengths in km, GM in km^3/s^2.
 *
 * COOPER  Cooper, Renner, Murray & Evans (2015), AJ 149, 27 (arXiv:1406.6492), Tables 3, 5
 *         and 6: Saturn's gravity (from JPL SAT351), and the moons' masses and state vectors
 *         fitted to Cassini images.
 * NSSDC   NASA NSSDCA Saturn, ring and satellite fact sheets.
 */

/** COOPER Table 3. J2's exponent is misprinted there as E-0; the value is 1.629e-2. */
export const SATURN = {
  gm: 3.793120706585872e7,
  /** reference radius of the zonal harmonics */
  rRef: 60330,
  j2: 1.629084747205768e-2,
  j4: -9.33697720871845e-4,
  j6: 9.643662444877887e-5,
  /** north pole in the ICRF at the fit epoch, degrees */
  poleRa: 40.5955,
  poleDec: 83.53812,
  /** 1-bar radii, NSSDC */
  rEq: 60268,
  rPol: 54364,
} as const;

/** COOPER Table 6. */
export const GM_JANUS = 126.51e-3;
export const GM_EPIMETHEUS = 35.11e-3;

/** Mean semimajor axis shared by the two moons, km (Jacobson et al. 2008, quoted by El Moutamid et al. 2016). */
export const A_MEAN = 151451.6;

/** Principal radii, km (NSSDC). */
export const RADII = { janus: [102, 93, 76], epimetheus: [65, 57, 53] } as const;

/** COOPER Table 5: planetocentric ICRF states at 2007 June 1, 00:01:05.184 TDB, km and km/s. */
export const EPOCH_MS = Date.UTC(2007, 5, 1);
export const STATE_JANUS = [0.117969400691064e6, 0.925426967020695e5, -0.173829056177225e5, -0.990085822183523e1, 0.124533083800756e2, -0.803656578358153e-1];
export const STATE_EPIMETHEUS = [0.188797545005757e5, -0.149365181703202e6, 0.103158087510301e5, 0.157497527566054e2, 0.174499934532077e1, -0.148701850883106e1];

/** Ring edges, km (NSSDC ring fact sheet). */
export const RINGS = {
  dIn: 66900,
  cIn: 74658,
  bIn: 91975,
  bOut: 117507,
  aIn: 122340,
  encke: 133410,
  keeler: 136487,
  aOut: 136780,
  f: 139826,
} as const;

export const DAY = 86400;
export const YEAR = 365.25;
