import { describe, expect, it } from 'vitest';
import { integrate } from '../src/physics/dop853';
import { cloudTop, coast, distanceAt, escapeSpeed, fate, impact, missSpeed, roundSpeed, rounds } from '../src/physics/launch';
import { planarAdvance, planarAt, radial, roundTrip, semiMajor, shapeFrom } from '../src/physics/kepler';
import { ROUND_MOONS } from '../src/physics/moons';
import { DAY, SATURN } from '../src/physics/saturn';

const GM = SATURN.gm;
const R0 = 3 * SATURN.rEq;

/** The same fall, integrated step by step from the force alone. */
const fall = (v: number, t: number) => {
  const y = integrate(
    (_t, s, d) => {
      const k = -GM / Math.hypot(s[0]!, s[1]!) ** 3;
      d.set([s[2]!, s[3]!, k * s[0]!, k * s[1]!]);
    },
    [0, R0, v, 0],
    0,
    t,
    { rtol: 1e-12, atol: 1e-9 },
  );
  return { x: y[0]!, y: y[1]! };
};

describe('a probe let go with a sideways push', () => {
  it('has the textbook speeds for a circle and for leaving', () => {
    expect(roundSpeed(R0)).toBeCloseTo(14.48, 2);
    expect(escapeSpeed(R0)).toBeCloseTo(20.48, 2);
  });

  it('follows the integrated path on ovals, circles and paths that leave', () => {
    for (const [v, t] of [[0, 1.2e4], [8, 2.5e4], [12, 1e5], [14.48, 1e5], [18, 4e5], [20.48, 4e5], [23, 4e5]] as const) {
      const a = coast(R0, v, t);
      const b = fall(v, t);
      expect(Math.hypot(a.x - b.x, a.y - b.y), `${v} km/s`).toBeLessThan(0.01); // km
    }
  });

  it('stays on the curve it is said to follow', () => {
    for (const v of [8, 12, 18, 23])
      for (const t of [5e3, 2e4]) {
        const p = coast(R0, v, t);
        expect(Math.hypot(p.x, p.y) / distanceAt(R0, v, Math.atan2(p.x, p.y))).toBeCloseTo(1, 9);
      }
  });

  it('hits Saturn when the push is too small, and only then', () => {
    const least = missSpeed(R0);
    expect(least).toBeGreaterThan(9.7);
    expect(least).toBeLessThan(10.25); // the answer for a round Saturn of its largest radius
    expect(impact(R0, least - 0.01)).not.toBeNull();
    expect(impact(R0, least + 0.01)).toBeNull();
    // at the moment of impact the probe is at the cloud tops
    const th = impact(R0, 8)!;
    expect(distanceAt(R0, 8, th)).toBeCloseTo(cloudTop(th), 3);
    expect(['hits', 'oval', 'circle', 'oval', 'leaves']).toEqual([8, 12, 14.5, 18, 21].map((v) => fate(R0, v)));
  });

  it('comes back to where it started after one round', () => {
    const { near, far, period } = rounds(R0, 18);
    expect(near).toBe(R0);
    const half = coast(R0, 18, period / 2);
    expect(-half.y / far).toBeCloseTo(1, 9);
    const back = coast(R0, 18, period * 0.999999);
    expect(Math.hypot(back.x, back.y - R0)).toBeLessThan(10);
  });
});

describe('the oval orbit of steps 3 to 7', () => {
  const a = Math.cbrt(GM * ((3 * DAY) / (2 * Math.PI)) ** 2);

  it('takes three days, whatever its shape', () => {
    expect(roundTrip(GM, a) / DAY).toBeCloseTo(3, 12);
    for (const e of [0, 0.55, 0.8]) expect(semiMajor({ gm: GM, h: Math.sqrt(GM * a * (1 - e * e)), ex: e, ey: 0 })).toBeCloseTo(a, 5);
  });

  it('sweeps equal areas in equal times', () => {
    const o = { gm: GM, h: Math.sqrt(GM * a * (1 - 0.55 ** 2)), ex: 0.55, ey: 0 };
    const areas = Array.from({ length: 24 }, (_, k) => {
      const [f0, f1] = [k, k + 1].map((q) => planarAdvance(o, 0, (q * 3 * DAY) / 24)) as [number, number];
      let sum = 0;
      const turn = (f1 - f0 + 4 * Math.PI) % (2 * Math.PI);
      for (let i = 0; i < 400; i++) sum += (planarAt(o, f0 + ((i + 0.5) / 400) * turn).r ** 2 * turn) / 800;
      return sum;
    });
    const mean = (Math.PI * a * a * Math.sqrt(1 - 0.55 ** 2)) / 24;
    for (const s of areas) expect(s / mean).toBeCloseTo(1, 5);
  });

  it('gives the same distance and radial speed as the full motion, and back', () => {
    const e = 0.55;
    const o = { gm: GM, h: Math.sqrt(GM * a * (1 - e * e)), ex: e, ey: 0 };
    for (const f of [-2.9, -1, 0.3, 2]) {
      const s = planarAt(o, f);
      const q = radial(GM, a, e, f);
      expect(q.r).toBeCloseTo(s.r, 5);
      expect(q.vr).toBeCloseTo((s.x * s.u + s.y * s.v) / s.r, 9);
      const back = shapeFrom(GM, a, q.r, q.vr);
      expect(back.e).toBeCloseTo(e, 9);
      expect(back.f).toBeCloseTo(f, 8);
    }
  });
});

describe('the moons', () => {
  it('go round in the time that their distance alone predicts', () => {
    for (const [name, m] of Object.entries(ROUND_MOONS)) {
      const t = roundTrip(GM, m.a) / DAY;
      expect(Math.abs(t / m.period - 1), name).toBeLessThan(0.006);
    }
  });

  it('let Enceladus go round twice while Dione goes round once', () => {
    expect(ROUND_MOONS.Dione.period / ROUND_MOONS.Enceladus.period).toBeCloseTo(2, 2);
  });
});
