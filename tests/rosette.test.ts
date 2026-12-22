import { describe, expect, it } from 'vitest';
import fixture from './fixtures/chapters.json';
import { PANDORA, PROMETHEUS } from '../src/physics/moons';
import { apsidalRate, firstOrderTurn, J2, loopAngle, momentum, potential, R, Rosette, SPEED, TIME, turning } from '../src/physics/rosette';

describe('the rosette', () => {
  it.each(fixture.rosette.map((c) => [c.mult, c] as const))('matches SciPy over 40 days (flattening times %d)', (mult, c) => {
    const j = J2 * mult;
    const [rp, ra] = [c.rp / R, c.ra / R];
    const h = momentum(rp, ra, j);
    expect(h * R * SPEED).toBeCloseTo(c.h, 4);
    const orbit = new Rosette(h, rp, ra, j);
    expect(orbit.turn).toBeCloseTo(c.turn, 9);
    expect(loopAngle(rp, ra, h, j)).toBeCloseTo(c.turn, 9);
    c.t.forEach((t, k) => {
      const p = orbit.at(t / TIME);
      const s = c.states[k]!;
      expect(Math.hypot(p.r * R * Math.cos(p.th) - s[0]!, p.r * R * Math.sin(p.th) - s[1]!)).toBeLessThan(0.5); // km
    });
  });

  it('closes on itself without flattening, and turns by 3 pi J2 (R/p)^2 when it is small', () => {
    const h0 = momentum(2, 5, 0);
    expect(new Rosette(h0, 2, 5, 0).turn).toBeCloseTo(2 * Math.PI, 10);
    const j = 1e-5;
    const h = momentum(2, 5, j);
    const p = (2 * 2 * 5) / 7;
    expect((loopAngle(2, 5, h, j) - 2 * Math.PI) / firstOrderTurn(p, j)).toBeCloseTo(1, 4);
  });

  it('stays on one level of its own energy, and finds its turning points', () => {
    const h = momentum(2.35, 5, J2);
    const o = new Rosette(h, 2.35, 5, J2);
    const E = potential(2.35, h, J2);
    for (let k = 0; k < 97; k++) {
      const p = o.at((k / 97) * 3 * o.period);
      expect((p.v ** 2 / 2 + potential(p.r, h, J2)) / E).toBeCloseTo(1, 9);
    }
    const t = turning(E, h, J2)!;
    expect(t.rp).toBeCloseTo(2.35, 10);
    expect(t.ra).toBeCloseTo(5, 10);
  });

  it('gives the measured precession of Prometheus and Pandora', () => {
    // JPL lists the periods to 0.001 year, so 0.3 per cent
    for (const m of [PROMETHEUS, PANDORA]) {
      const years = 360 / apsidalRate(m.a) / 365.25;
      expect(Math.abs(years / m.apsis - 1)).toBeLessThan(0.004);
    }
  });
});
