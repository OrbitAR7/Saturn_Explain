import * as THREE from 'three';
import type { App } from '../app/App';
import type { ReadoutRow, SourceLink } from '../app/types';
import { ChapterBase } from '../chapters/base';
import { INK } from '../map/MapCanvas';
import { DAY, SATURN } from '../physics/saturn';
import { h } from '../ui/dom';
import { num } from '../ui/format';
import type { Binding } from '../ui/widgets';

export const GM = SATURN.gm;
export const PROBE = INK.dot;
export const PATH = '#94b3c4';

export const SATURN_SOURCE: SourceLink = { text: 'Saturn’s mass: Cooper et al. 2015', href: 'https://arxiv.org/abs/1406.6492' };
export const SIZE_SOURCE: SourceLink = { text: 'Saturn’s size: NASA fact sheet', href: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/saturnfact.html' };
export const MOON_SOURCE: SourceLink = { text: 'Moons’ orbits and sizes: JPL', href: 'https://ssd.jpl.nasa.gov/sats/elem/' };

/** The orbit of steps 3 to 7: one round takes exactly three days. Its size, km, and usual eccentricity. */
export const SIZE = Math.cbrt(GM * ((3 * DAY) / (2 * Math.PI)) ** 2);
export const OVAL = 0.55;

/** "412,000 km" */
export const farKm = (km: number) => `${num(Math.round(km / 1000) * 1000)} km`;
export const speedText = (v: number) => `${num(v, 1)} km/s`;

/** A step with a scene of its own. */
export abstract class Step extends ChapterBase {
  /** simulated days per second */
  abstract pace: number;

  get rates() {
    return [0.3, 1, 3].map((k, i) => ({ days: this.pace * k, label: ['Slow', 'Normal', 'Fast'][i]! }));
  }

  deeper(app: App, b: Binding[]): HTMLElement[] {
    return [...this.more(app, b), this.speeds(app, b)];
  }

  /** What an expert wants to know, and extra controls. */
  protected abstract more(app: App, b: Binding[]): HTMLElement[];
  protected abstract open(app: App): void;

  protected begin(app: App): void {
    app.rate = this.pace;
    this.open(app);
    this.play();
  }

  readout(): ReadoutRow[] {
    return [];
  }
}

export const para = (html: string, cls?: string): HTMLElement => {
  const p = h('p', { class: cls });
  p.innerHTML = html;
  return p;
};

export const table = (head: string[], rows: string[][]): HTMLElement =>
  h('table', { class: 'plain' }, h('thead', {}, h('tr', {}, ...head.map((t) => h('th', {}, t)))), h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((t) => h('td', {}, t))))));

/** Points of an arrow from base to tip, its head lying in the plane with this normal. Returns how many. */
export function arrow(base: THREE.Vector3, tip: THREE.Vector3, normal: THREE.Vector3, head: number, out: Float32Array): number {
  const along = new THREE.Vector3().subVectors(tip, base);
  const len = Math.min(head, 0.5 * along.length());
  along.normalize();
  const side = new THREE.Vector3().crossVectors(normal, along);
  const back = tip.clone().addScaledVector(along, -len);
  const pts = [base, tip, back.clone().addScaledVector(side, 0.45 * len), tip, back.addScaledVector(side, -0.45 * len)];
  pts.forEach((p, i) => p.toArray(out, 3 * i));
  return pts.length;
}
