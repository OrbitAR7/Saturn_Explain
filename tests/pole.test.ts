import { expect, it } from 'vitest';
import { planeAxes } from '../src/physics/kepler';
import { OBLIQUITY, POLE, SATURN_ORBIT } from '../src/physics/moons';

it('tips Saturn’s pole from its orbit by the published 26.73 degrees', () => {
  const g = Math.PI / 180;
  const ob = 23.4393 * g;
  const [x, y, z] = [Math.cos(POLE.dec * g) * Math.cos(POLE.ra * g), Math.cos(POLE.dec * g) * Math.sin(POLE.ra * g), Math.sin(POLE.dec * g)];
  const v = [x, y * Math.cos(ob) + z * Math.sin(ob), z * Math.cos(ob) - y * Math.sin(ob)];
  const { n } = planeAxes(SATURN_ORBIT.i * g, 0, SATURN_ORBIT.node * g);
  const angle = Math.acos(v[0]! * n[0] + v[1]! * n[1] + v[2]! * n[2]) / g;
  expect(Math.abs(angle - OBLIQUITY)).toBeLessThan(0.02);
});
