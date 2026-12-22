import { describe, expect, it } from 'vitest';
import fixture from './fixtures/chapters.json';
import { circleOf, eccentricAnomaly, eccentricity, planarAdvance, planarAt, planarFrom, semiMajor, toElements, toState } from '../src/physics/kepler';
import { SATURN } from '../src/physics/saturn';

const GM = SATURN.gm;

describe('two-body motion', () => {
  const ref = fixture.two_body;
  const [x0, y0, u0, v0] = ref.states[0]! as [number, number, number, number];
  const orbit = planarFrom(GM, x0, y0, u0, v0);

  it('matches SciPy over ten days', () => {
    ref.t.forEach((t, k) => {
      const p = planarAt(orbit, planarAdvance(orbit, 0, t));
      const r = ref.states[k]!;
      expect(Math.hypot(p.x - r[0]!, p.y - r[1]!)).toBeLessThan(1e-3); // km
      expect(Math.hypot(p.u - r[2]!, p.v - r[3]!)).toBeLessThan(1e-8); // km/s
    });
  });

  it('runs the other way round as a mirror image', () => {
    const back = planarFrom(GM, x0, -y0, u0, -v0);
    const a = planarAt(orbit, planarAdvance(orbit, 0.4, 5e4));
    const b = planarAt(back, planarAdvance(back, -0.4, 5e4));
    expect(back.h).toBeCloseTo(-orbit.h, 3);
    expect(b.x).toBeCloseTo(a.x, 4);
    expect(b.y).toBeCloseTo(-a.y, 4);
    expect(b.v).toBeCloseTo(-a.v, 9);
  });

  it('has a velocity that traces a circle, also in the SciPy run', () => {
    const c = circleOf(orbit);
    for (const r of ref.states) expect(Math.hypot(r[2]! - c.cx, r[3]! - c.cy) / c.radius).toBeCloseTo(1, 10);
    // the centre sits e radii from zero speed
    expect(Math.hypot(c.cx, c.cy) / c.radius).toBeCloseTo(eccentricity(orbit), 12);
  });

  it('moves its velocity by equal arcs for equal angles around Saturn', () => {
    const c = circleOf(orbit);
    const step = (2 * Math.PI) / 24;
    for (let k = 0; k < 24; k++) {
      const a = planarAt(orbit, k * step);
      const b = planarAt(orbit, (k + 1) * step);
      expect(Math.hypot(b.u - a.u, b.v - a.v)).toBeCloseTo(2 * c.radius * Math.sin(step / 2), 10);
    }
  });

  it('puts the circles of every orbit with one energy through the same two points', () => {
    const vc = Math.sqrt(GM / semiMajor(orbit));
    for (const e of [0, 0.3, 0.6, 0.9]) {
      const h = Math.sqrt(GM * semiMajor(orbit) * (1 - e * e));
      const c = circleOf({ gm: GM, h, ex: e, ey: 0 });
      for (const s of [-1, 1]) expect(Math.hypot(s * vc - c.cx, c.cy) / c.radius).toBeCloseTo(1, 12);
    }
  });

  it('solves Kepler’s equation and converts elements both ways', () => {
    for (const e of [0, 0.1, 0.5, 0.9, 0.99])
      for (let M = -3; M <= 9; M += 0.37) {
        const E = eccentricAnomaly(M, e);
        expect(E - e * Math.sin(E)).toBeCloseTo(M, 12);
      }
    const o = { a: 5, e: 0.4, i: 1.1, w: 2.2, node: -0.7, M: 0.9 };
    const b = toElements(3, toState(3, o));
    for (const k of ['a', 'e', 'i', 'w', 'node', 'M'] as const) expect(b[k]).toBeCloseTo(o[k], 11);
  });
});
