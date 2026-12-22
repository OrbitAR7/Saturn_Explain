import { describe, expect, it } from 'vitest';
import fixture from './fixtures/chapters.json';
import { Dop853 } from '../src/physics/dop853';
import { DAYS, ellipse, fly, jacobi, lifetime, RE, REAL_FIELD, rhsFor, ROUND_FIELD, startState } from '../src/physics/enceladus';
import { DAY } from '../src/physics/saturn';

const DEG = Math.PI / 180;
const cases = ['enceladus_round_field', 'enceladus_real_field', 'enceladus_oval', 'enceladus_low'] as const;

describe('a spacecraft around Enceladus', () => {
  it.each(cases)('matches SciPy (%s)', (name) => {
    const c = fixture[name];
    const field = { j2: c.j2, c22: c.c22 };
    const setup = { a: c.a, tilt: c.tilt * DEG };
    const s = new Dop853(rhsFor(field), 0, startState(c.x, c.y, setup), { rtol: 1e-12, atol: 1e-13 });
    c.t.forEach((t, k) => {
      if (t > 0) s.integrateTo(t / DAY / DAYS);
      const r = c.states[k]!;
      expect(Math.hypot(...[0, 1, 2].map((q) => s.y[q]! * RE - r[q]!))).toBeLessThan(1e-3); // km
    });
    const flown = fly(c.x, c.y, setup, field, 6);
    if (c.impact === null) expect(flown.impact).toBe(Infinity);
    else {
      expect(Math.abs(flown.impact - c.impact) * DAY).toBeLessThan(0.1); // seconds
      expect(Math.abs(lifetime(c.x, c.y, setup, field, 6) - c.impact) * DAY).toBeLessThan(20);
      expect(Math.hypot(flown.end![0]!, flown.end![1]!, flown.end![2]!)).toBeCloseTo(1, 9);
    }
  });

  it('hits the ground 2.8 days after a round start at 300 km and 65 degrees, with no unevenness', () => {
    expect(lifetime(0, 0, { a: 300, tilt: 65 * DEG }, ROUND_FIELD, 10)).toBeCloseTo(2.8, 1);
  });

  it('stays up at low tilt, both ways round', () => {
    for (const tilt of [30, 150]) expect(lifetime(0, 0, { a: 300, tilt: tilt * DEG }, REAL_FIELD, 60)).toBe(Infinity);
  });

  it('has starts at 65 degrees that last longer than the best on the map’s grid', () => {
    const setup = { a: 300, tilt: 65 * DEG };
    const rim = 1 - RE / 300;
    // the start the app picks from its 65 by 65 grid, and one from a finer search
    const picked = lifetime(0.375 * rim, -0.1875 * rim, setup, REAL_FIELD, 40, 1e-11);
    const finer = [1e-11, 1e-12].map((tol) => lifetime(-0.02126641, 0.06055156, setup, REAL_FIELD, 40, tol));
    expect(picked).toBeCloseTo(10.5, 1);
    for (const d of finer) expect(d).toBeGreaterThan(19);
    expect(finer[0]).toBeCloseTo(finer[1]!, 2);
  });

  it('keeps the Jacobi constant', () => {
    const f = fly(0.02, 0.01, { a: 300, tilt: 30 * DEG }, REAL_FIELD, 20, 1 / 240);
    const c0 = jacobi(f.states.subarray(0, 6), REAL_FIELD);
    for (let k = 0; k < f.n; k += 37) expect(jacobi(f.states.subarray(6 * k, 6 * k + 6), REAL_FIELD) / c0).toBeCloseTo(1, 8);
  });

  it('starts where the map says', () => {
    for (const [x, y] of [[0.05, 0.08], [-0.1, 0.02], [0.03, -0.11]] as const) {
      const o = ellipse(startState(x, y, { a: 310, tilt: 70 * DEG }));
      expect(o.a * RE).toBeCloseTo(310, 8);
      expect(o.e * Math.cos(o.w)).toBeCloseTo(x, 10);
      expect(o.e * Math.sin(o.w)).toBeCloseTo(y, 10);
      expect(Math.sqrt(1 - o.e ** 2) * Math.cos(o.i)).toBeCloseTo(Math.cos(70 * DEG), 10);
    }
  });
});
