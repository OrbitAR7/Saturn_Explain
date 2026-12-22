import { describe, expect, it } from 'vitest';
import fixture from './fixtures/two_moons.json';
import { averagedRates, curveThrough, daAt, dR, level, MU, N_DAY, R, SEPARATRIX, SEPARATRIX_KM, SHARE_E, SHARE_J, TADPOLE_PERIOD_DAYS } from '../src/physics/coorbital';
import { Dop853 } from '../src/physics/dop853';
import { A_MEAN, EPOCH_MS } from '../src/physics/saturn';
import { Track } from '../src/physics/track';
import { conserved, gravity, MoonRun, realState, rhs, roundState, TU, TU_PER_DAY } from '../src/physics/twoMoons';

const DEG = Math.PI / 180;
const gap = (phi: number) => Math.min(phi, 2 * Math.PI - phi) / DEG;

/** Days and sizes of the closest approaches in a daily run. */
function swaps(run: Float64Array, step: 1 | -1 = 1): { ms: number; gap: number }[] {
  const out: { ms: number; gap: number }[] = [];
  const n = run.length / 3;
  for (let k = 0; k < n; k++) {
    if (gap(run[3 * k]!) > 8) continue;
    let best = k;
    for (; k < n && gap(run[3 * k]!) <= 8; k++) if (gap(run[3 * k]!) < gap(run[3 * best]!)) best = k;
    out.push({ ms: EPOCH_MS + step * best * 864e5, gap: gap(run[3 * best]!) });
  }
  return out;
}

describe('the full equations', () => {
  it('have a force that is the gradient of the potential used for the energy', () => {
    const p = [90000, -50000, 40000];
    // energy of a lone test point: differences of `conserved` with both moons far apart are too
    // coarse, so rebuild the potential here from the zonal harmonics
    const U = (x: number, y: number, z: number) => {
      const d = Math.hypot(x, y, z);
      const s = z / d;
      const q = (60330 / d) ** 2;
      const P2 = (3 * s ** 2 - 1) / 2;
      const P4 = (35 * s ** 4 - 30 * s ** 2 + 3) / 8;
      const P6 = (231 * s ** 6 - 315 * s ** 4 + 105 * s ** 2 - 5) / 16;
      return (3.793120706585872e7 * TU * TU * (1 - 1.629084747205768e-2 * q * P2 + 9.33697720871845e-4 * q * q * P4 - 9.643662444877887e-5 * q ** 3 * P6)) / d;
    };
    const a = gravity(p[0]!, p[1]!, p[2]!, new Float64Array(3));
    const h = 20;
    for (let k = 0; k < 3; k++) {
      const at = (m: number) => U(p[0]! + (k === 0 ? m * h : 0), p[1]! + (k === 1 ? m * h : 0), p[2]! + (k === 2 ? m * h : 0));
      const g = (8 * (at(1) - at(-1)) - (at(2) - at(-2))) / (12 * h);
      expect(Math.abs(a[k]! - g) / Math.hypot(...a)).toBeLessThan(1e-9);
    }
  });

  it('keep energy and polar angular momentum through a swap', () => {
    const y0 = realState();
    const a = conserved(y0);
    const s = new Dop853(rhs, 0, y0, { rtol: 1e-12, atol: 1e-9 });
    s.integrateTo(1100 * TU_PER_DAY);
    const b = conserved(s.y);
    expect(Math.abs(b.energy / a.energy - 1)).toBeLessThan(1e-10);
    expect(Math.abs(b.lz / a.lz - 1)).toBeLessThan(1e-10);
  });

  it.each(['real', 'tadpole', 'horseshoe'] as const)('match SciPy over 1,500 days (%s)', (name) => {
    const ref = fixture[name];
    const y0 = name === 'real' ? realState() : name === 'tadpole' ? roundState(75 * DEG, 0) : roundState(Math.PI, 70);
    const s = new Dop853(rhs, 0, y0, { rtol: 1e-12, atol: 1e-9 });
    let worst = 0;
    ref.days.forEach((d, i) => {
      if (d > 0) s.integrateTo(d * TU_PER_DAY);
      const r = ref.states[i]!;
      for (const o of [0, 6]) worst = Math.max(worst, Math.hypot(s.y[o]! - r[o]!, s.y[o + 1]! - r[o + 1]!, s.y[o + 2]! - r[o + 2]!));
    });
    // km, after some 2,000 orbits (2 billion km travelled)
    expect(worst).toBeLessThan(2);
  });
});

describe('the real moons', () => {
  const ahead = new MoonRun({ real: true }).next(2600);
  const back = new MoonRun({ real: true }).next(900, -1);
  const found = [...swaps(back, -1), ...swaps(ahead)];

  it('swap in January 2006, 2010 and 2014, as Cassini saw', () => {
    // El Moutamid et al. (2016), Icarus 279, 125: "January 2006, January 2010 and January 2014"
    expect(found.map((s) => new Date(s.ms).toISOString().slice(0, 7))).toEqual(['2006-01', '2010-01', '2014-01']);
  });

  it('give the app the same swaps, dated by the crossing of the two orbits', () => {
    const t = new Track();
    for (let d = 0; d < 2600; d += 50) t.append(d, ahead.slice(3 * d, 3 * (d + 50)));
    expect(t.swaps.map((s) => s.inner)).toEqual(['epimetheus', 'janus']);
    t.swaps.forEach((s, i) => expect(Math.abs(EPOCH_MS + s.day * 864e5 - found[i + 1]!.ms) / 864e5).toBeLessThan(3));
    // interpolation returns the samples, and the shared longitude advances at the mean motion
    expect(t.at(1234).phi).toBeCloseTo(ahead[3 * 1234]!, 12);
    expect((t.at(2500).lon - t.at(100).lon) / 2400 / N_DAY).toBeCloseTo(1, 5);
  });

  it('jump by the published 21 km (Janus) and 76 km (Epimetheus)', () => {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = 0; k < 2600; k++) {
      lo = Math.min(lo, ahead[3 * k + 1]!);
      hi = Math.max(hi, ahead[3 * k + 1]!);
    }
    expect(Math.abs((hi - lo) * SHARE_J - 21)).toBeLessThan(1);
    expect(Math.abs((hi - lo) * SHARE_E - 76)).toBeLessThan(2);
  });

  it('stay on one level curve of the averaged Hamiltonian', () => {
    const levels: number[] = [];
    for (let k = 0; k < 2600; k++) levels.push(level(ahead[3 * k]!, ahead[3 * k + 1]!));
    const mean = levels.reduce((a, b) => a + b) / levels.length;
    const rms = Math.sqrt(levels.reduce((a, b) => a + (b - mean) ** 2, 0) / levels.length);
    expect(mean).toBeGreaterThan(SEPARATRIX);
    expect(rms / mean).toBeLessThan(0.02);
    // closest approach: 5.4 degrees in the full run
    const c = curveThrough(Math.PI, daAt(mean, Math.PI));
    expect(Math.abs(c.phiMin / DEG - found[1]!.gap)).toBeLessThan(0.25);
  });
});

describe('the averaged Hamiltonian', () => {
  it('has its balance points at 60, 180 and 300 degrees', () => {
    for (const p of [60, 180, 300]) expect(Math.abs(dR(p * DEG))).toBeLessThan(1e-14);
    expect(R(60 * DEG)).toBeCloseTo(0.5, 14);
    expect(R(Math.PI)).toBeCloseTo(SEPARATRIX, 14);
    // tadpoles reach a sqrt(8 mu / 3) at their widest
    expect(SEPARATRIX_KM).toBeCloseTo(A_MEAN * Math.sqrt((8 * MU) / 3), 9);
  });

  it('is conserved by its own equations of motion', () => {
    for (const [phi, da] of [[Math.PI, 49], [40 * DEG, 0], [300 * DEG, 10]] as const) {
      const s = new Dop853((_t, y, dy) => ([dy[0], dy[1]] = averagedRates(y[0]!, y[1]!)), 0, [phi, da], { rtol: 1e-11, atol: 1e-11 });
      s.integrateTo(4000);
      expect(level(s.y[0]!, s.y[1]!) / level(phi, da) - 1).toBeCloseTo(0, 8);
    }
  });

  it('gives the full equations’ small tadpole period', () => {
    const n = 9000;
    const run = new MoonRun({ real: false, phi: 62 * DEG, da: 0 }).next(n);
    // upward crossings of 60 degrees
    const up: number[] = [];
    for (let k = 1; k < n; k++) {
      const a = run[3 * k - 3]! / DEG - 60;
      const b = run[3 * k]! / DEG - 60;
      if (a < 0 && b >= 0) up.push(k - 1 + a / (a - b));
    }
    expect(up.length).toBeGreaterThan(1);
    const period = (up[up.length - 1]! - up[0]!) / (up.length - 1);
    expect(Math.abs(period / TADPOLE_PERIOD_DAYS - 1)).toBeLessThan(0.01);
  });

  it('gives the full equations’ time between swaps', () => {
    const real = curveThrough(Math.PI, 0.1);
    expect(real.kind).toBe('horseshoe');
    for (const da of [35, 49, 70]) {
      const n = 2600;
      const run = new MoonRun({ real: false, phi: Math.PI, da }).next(n);
      const s = new Dop853((_t, y, dy) => ([dy[0], dy[1]] = averagedRates(y[0]!, y[1]!)), 0, [Math.PI, da], { rtol: 1e-10, atol: 1e-10 });
      const cross = (at: (k: number) => number) => {
        for (let k = 30; k < n; k++) if (at(k - 1) < Math.PI && at(k) >= Math.PI) return k;
        return NaN;
      };
      const full = cross((k) => run[3 * k]!);
      const seen: number[] = [Math.PI];
      const mean = cross((k) => {
        while (seen.length <= k) {
          s.integrateTo(seen.length);
          seen.push(s.y[0]!);
        }
        return seen[k]!;
      });
      expect(Math.abs(full / mean - 1)).toBeLessThan(0.02);
    }
  });

  it('draws closed curves through the chosen point', () => {
    for (const [phi, da] of [[100, 60], [200, -30], [80, 5], [290, -8]] as const) {
      const c = curveThrough(phi * DEG, da);
      const lev = level(phi * DEG, da);
      for (let i = 0; i < c.phi.length; i++) expect(Math.abs(level(c.phi[i]!, c.da[i]!) - lev)).toBeLessThan(1e-6);
      expect(phi * DEG).toBeGreaterThanOrEqual(c.phiMin);
      expect(phi * DEG).toBeLessThanOrEqual(c.phiMax);
    }
    expect(N_DAY).toBeCloseTo((2 * Math.PI) / 0.6946, 2);
  });
});
