import { describe, expect, it } from 'vitest';
import fixture from './fixtures/chapters.json';
import { Dop853 } from '../src/physics/dop853';
import { REGULAR, SEA } from '../src/map/spinSeeds';
import { apart, lean, MOM, onMap, rhs, section, Spin, start, TAU, W0 } from '../src/physics/hyperion';

const PI = Math.PI;

function matrix(q: ArrayLike<number>): number[] {
  const [w, a, b, c] = [q[0]!, q[1]!, q[2]!, q[3]!];
  return [1 - 2 * (b * b + c * c), 2 * (a * b - w * c), 2 * (a * c + w * b), 2 * (a * b + w * c), 1 - 2 * (a * a + c * c), 2 * (b * c - w * a), 2 * (a * c - w * b), 2 * (b * c + w * a), 1 - 2 * (a * a + b * b)];
}

describe('Hyperion’s rotation', () => {
  it('uses the published asphericity', () => {
    expect(W0).toBeCloseTo(0.89, 2);
  });

  it.each(['hyperion_calm', 'hyperion_chaotic', 'hyperion_free'] as const)('matches SciPy, which uses a rotation matrix (%s)', (name) => {
    const c = fixture[name];
    const s = new Spin(start(c.th, c.p, c.tilt), 0, 1e-12);
    c.matrix.forEach((m, k) => {
      const y = s.to(k * TAU);
      const r = matrix(y);
      for (let q = 0; q < 9; q++) expect(Math.abs(r[q]! - m[q]!)).toBeLessThan(2e-6);
      for (let q = 0; q < 3; q++) expect(Math.abs(y[4 + q]! - c.spin[k]![q]!)).toBeLessThan(2e-6);
    });
  });

  it('gives the same section points from the flat map and the full rotation', () => {
    const s = new Spin(start(0.2, 2.7), 0, 1e-12);
    const p = Float64Array.from([0.2, 2.7]);
    for (let k = 1; k <= 20; k++) {
      section(p[0]!, p[1]!, p);
      const m = onMap(s.to(k * TAU));
      expect(Math.abs(Math.sin(m.th - p[0]!))).toBeLessThan(1e-4);
      expect(m.p).toBeCloseTo(p[1]!, 4);
    }
  });

  it('keeps the rotation’s energy constant on a round orbit', () => {
    // in the frame that turns with the orbit: E = kinetic - Lz + (3/2) n.I.n
    const E = (t: number, y: Float64Array) => {
      const m = matrix(y);
      const w = [y[4]!, y[5]!, y[6]!];
      const I = [MOM.A, MOM.B, MOM.C];
      const u = [0, 1, 2].map((k) => m[k]! * Math.cos(t) + m[3 + k]! * Math.sin(t));
      return I.reduce((s, i, k) => s + 0.5 * i * w[k]! ** 2 + 1.5 * i * u[k]! ** 2 - i * w[k]! * m[6 + k]!, 0);
    };
    const y0 = start(1.1, 1.3, 0.4);
    const s = new Dop853((t, y, d) => rhs(t, y, d, 0), 0, y0, { rtol: 1e-12, atol: 1e-12 });
    const e0 = E(0, y0);
    for (let k = 1; k <= 10; k++) {
      s.integrateTo(k * 5);
      expect(E(s.t, s.y)).toBeCloseTo(e0, 9);
    }
  });

  it('has one chaotic sea from about half a turn to two turns per orbit, with calm motion above it', () => {
    const span = (th: number, p: number) => {
      const s = Float64Array.from([th, p]);
      let [lo, hi] = [p, p];
      for (let k = 0; k < 4000; k++) {
        section(s[0]!, s[1]!, s);
        lo = Math.min(lo, s[1]!);
        hi = Math.max(hi, s[1]!);
      }
      return [lo, hi] as const;
    };
    const sea = span(PI / 2, 1);
    expect(sea[0]).toBeLessThan(0.5);
    expect(sea[1]).toBeGreaterThan(2);
    const above = span(0.2, 3.3);
    expect(above[1] - above[0]).toBeLessThan(0.5);
  });

  it('draws as regular only starts that stay in a narrow range of spin rates', () => {
    const range = ([th, p]: readonly [number, number]) => {
      const s = Float64Array.from([th, p]);
      let [lo, hi] = [p, p];
      for (let k = 0; k < 5000; k++) {
        section(s[0]!, s[1]!, s);
        lo = Math.min(lo, s[1]!);
        hi = Math.max(hi, s[1]!);
      }
      return hi - lo;
    };
    for (const seed of REGULAR) expect(range(seed), `start ${seed.join(', ')}`).toBeLessThan(0.65);
    expect(range(SEA)).toBeGreaterThan(2);
    // starts at the edge of the sea that look regular at first
    for (const seed of [[0, 2.42], [0, 2.47], [PI / 2, 1.9]] as const) expect(range(seed)).toBeGreaterThan(2);
  });

  /** Largest lean reached from a start tipped by a thousandth of a radian. */
  const worstLean = (th: number, p: number, orbits: number) => {
    const s = new Spin(start(th, p, 1e-3));
    let w = 0;
    for (let k = 1; k <= orbits * 8; k++) w = Math.max(w, lean(s.to((k * TAU) / 8)));
    return w;
  };

  it('tips over from the once-per-orbit state but not from twice-per-orbit, as published', () => {
    expect(worstLean(0, 0.552, 60)).toBeGreaterThan(PI / 2);
    expect(worstLean(0, 2.3, 400)).toBeLessThan(0.01);
  });

  it('forgets its start with an e-folding time of about two orbits, as published', () => {
    // follow two rotations a hair apart, pulling the second back in after every orbit
    const eps = 1e-7;
    let a = Float64Array.from(start(PI / 2, 1, 0.1));
    const b = Float64Array.from(a);
    b[4]! += eps;
    let sum = 0;
    const N = 400;
    for (let k = 0; k < N; k++) {
      const p = new Spin(a, 0, 1e-10).to(TAU);
      const q = new Spin(b, 0, 1e-10).to(TAU);
      const same = p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]! + p[3]! * q[3]! < 0 ? -1 : 1;
      const diff = Array.from(p, (v, j) => (j < 4 ? same * q[j]! : q[j]!) - v);
      const d = Math.hypot(...diff);
      sum += Math.log(d / eps);
      a = Float64Array.from(p);
      diff.forEach((v, j) => (b[j] = p[j]! + (v * eps) / d));
    }
    const orbits = N / sum;
    // the paper finds exponents "near 0.1", an e-folding time of order 10, or two orbits
    expect(orbits).toBeGreaterThan(0.8);
    expect(orbits).toBeLessThan(3);
    expect(apart(a, b)).toBeLessThan(1e-5);
  });
});
