import { describe, expect, it } from 'vitest';
import fixture from './fixtures/chapters.json';
import { Dop853 } from '../src/physics/dop853';
import { toState } from '../src/physics/kepler';
import { averaged, averagedUnit, F, GMS, LEN, loop, MoonOrbitRun, onSaturnsOrbit, peak, rhs, TIME } from '../src/physics/kozai';
import { IJIRAQ, KIVIUQ } from '../src/physics/moons';
import { DAY } from '../src/physics/saturn';

const DEG = Math.PI / 180;

describe('the averaged theory', () => {
  it('has rates that follow the slope of the Hamiltonian', () => {
    const d = 1e-5;
    for (const [x, y, K, J] of [[0.3, 0.2, 0.4, 0], [-0.1, 0.5, 0.2, 0], [0.05, -0.1, 0.18, 1.4]] as const) {
      const b = Math.sqrt(1 - x * x - y * y) / 16;
      const r = averaged(x, y, K, J);
      expect(r[0]).toBeCloseTo((-b * (F(x, y + d, K, J) - F(x, y - d, K, J))) / (2 * d), 7);
      expect(r[1]).toBeCloseTo((b * (F(x + d, y, K, J) - F(x - d, y, K, J))) / (2 * d), 7);
    }
  });

  it('keeps the Hamiltonian along its curves and closes them', () => {
    const K = Math.cos(65 * DEG) ** 2;
    const l = loop(0.1, 0.3, K);
    const f0 = F(0.1, 0.3, K);
    for (let k = 0; k < l.x.length; k += 9) expect(F(l.x[k]!, l.y[k]!, K)).toBeCloseTo(f0, 7);
    expect(Math.hypot(l.x[360]! - 0.1, l.y[360]! - 0.3)).toBeLessThan(1e-7);
  });

  it('reaches e = sqrt(1 - 5/3 cos^2 i) from a round start, and only above 39.2 degrees', () => {
    for (const i of [45, 60, 80]) {
      const l = loop(1e-3, 1e-3, Math.cos(i * DEG) ** 2, 0, 6000);
      expect(Math.max(...l.x.map((x, k) => Math.hypot(x, l.y[k]!)))).toBeCloseTo(peak(i * DEG), 3);
    }
    const calm = loop(1e-3, 1e-3, Math.cos(38 * DEG) ** 2);
    expect(Math.max(...calm.x.map((x, k) => Math.hypot(x, calm.y[k]!)))).toBeLessThan(0.02);
    expect(peak(Math.acos(Math.sqrt(3 / 5)))).toBeCloseTo(0, 6);
    expect(Math.acos(Math.sqrt(3 / 5)) / DEG).toBeCloseTo(39.23, 2);
  });
});

describe('the direct run', () => {
  it('matches SciPy for Kiviuq over 60 years', () => {
    const o = onSaturnsOrbit(KIVIUQ);
    const s = new Dop853(rhs, 0, toState(GMS, { ...o, a: o.a / LEN }), { rtol: 1e-12, atol: 1e-13 });
    fixture.kiviuq.t.forEach((t, k) => {
      if (t > 0) s.integrateTo(t / DAY / TIME);
      const r = fixture.kiviuq.states[k]!;
      expect(Math.hypot(...[0, 1, 2].map((q) => s.y[q]! * LEN - r[q]!))).toBeLessThan(5); // km, on an orbit 11 million km in size
    });
  });

  it('follows the averaged curve of a tilted orbit', () => {
    // far enough inside the Sun's reach for averaging to be good: a quarter of Kiviuq's distance
    const a = KIVIUQ.a / 4;
    const i0 = 65 * DEG;
    const K = Math.cos(i0) ** 2;
    const [x, y] = [0, 0.3];
    const l = loop(x, y, K);
    const unit = averagedUnit(a);
    const run = new MoonOrbitRun({ a, e: 0.3, i: Math.acos(Math.sqrt(K / (1 - 0.09))), w: Math.PI / 2, node: 0, M: 0 }, 5);
    const n = Math.floor((l.period * unit) / 5);
    const d = run.next(n);
    let eMax = 0;
    let worstK = 0;
    let worstA = 0;
    for (let k = 0; k < n; k++) {
      const [ak, e, i] = [d[6 * k]!, d[6 * k + 1]!, d[6 * k + 2]!];
      eMax = Math.max(eMax, e);
      worstK = Math.max(worstK, Math.abs(Math.sqrt(1 - e * e) * Math.cos(i) / Math.sqrt(K) - 1));
      worstA = Math.max(worstA, Math.abs(ak / a - 1));
    }
    const want = Math.max(...l.x.map((v, k) => Math.hypot(v, l.y[k]!)));
    expect(Math.abs(eMax / want - 1)).toBeLessThan(0.02);
    expect(worstK).toBeLessThan(0.03);
    expect(worstA).toBeLessThan(0.002);
  });

  it('keeps Kiviuq and Ijiraq locked around 90 degrees, as observed', () => {
    for (const m of [KIVIUQ, IJIRAQ]) {
      const d = new MoonOrbitRun(onSaturnsOrbit(m), 2).next(1000);
      for (let k = 0; k < 1000; k++) expect(Math.sin(d[6 * k + 3]!)).toBeGreaterThan(0);
    }
  });
});
