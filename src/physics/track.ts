import { level, N_DAY } from './coorbital';

export interface Swap {
  day: number;
  /** closest approach, rad */
  gap: number;
  /** the moon that ends up inside */
  inner: 'janus' | 'epimetheus';
}

/**
 * The daily samples of one run as they arrive, with interpolation and the swaps found in
 * them. A swap is a change of sign of a_J - a_E, dated by its zero.
 */
export class Track {
  count = 0;
  readonly swaps: Swap[] = [];
  private phi = new Float64Array(4096);
  private da = new Float64Array(4096);
  /** mean longitude minus N_DAY * day, unwrapped */
  private lon = new Float64Array(4096);
  private side = 0;

  append(day: number, d: Float64Array): void {
    if (day !== this.count) return;
    const n = d.length / 3;
    if (this.count + n > this.phi.length) {
      const grow = (a: Float64Array) => {
        const b = new Float64Array(a.length * 2);
        b.set(a);
        return b;
      };
      this.phi = grow(this.phi);
      this.da = grow(this.da);
      this.lon = grow(this.lon);
    }
    for (let k = 0; k < n; k++) {
      const i = this.count++;
      this.phi[i] = d[3 * k]!;
      this.da[i] = d[3 * k + 1]!;
      const raw = d[3 * k + 2]! - N_DAY * i;
      const prev = i ? this.lon[i - 1]! : raw;
      this.lon[i] = raw - 2 * Math.PI * Math.round((raw - prev) / (2 * Math.PI));
      this.watch(i);
    }
  }

  private watch(i: number): void {
    const v = this.da[i]!;
    // needs 3 km on the new side, so sampling noise near zero is not counted
    const s = v > 3 ? 1 : v < -3 ? -1 : 0;
    if (s === 0 || s === this.side) return;
    if (this.side !== 0) {
      let k = i;
      while (k > 0 && this.da[k]! * s > 0) k--;
      const a = this.da[k]!;
      const b = this.da[k + 1]!;
      const p = this.phi[k]!;
      this.swaps.push({ day: k + a / (a - b), gap: Math.min(p, 2 * Math.PI - p), inner: s > 0 ? 'epimetheus' : 'janus' });
    }
    this.side = s;
  }

  /** The averaged Hamiltonian's level, averaged over the first n days. */
  meanLevel(n: number): number {
    let sum = 0;
    n = Math.min(n, this.count);
    for (let i = 0; i < n; i++) sum += level(this.phi[i]!, this.da[i]!);
    return sum / n;
  }

  at(day: number): { phi: number; da: number; lon: number } {
    const x = Math.max(0, Math.min(this.count - 1, day));
    const i = Math.min(this.count - 2, Math.floor(x));
    const f = x - i;
    const mix = (a: Float64Array) => a[i]! * (1 - f) + a[i + 1]! * f;
    return { phi: mix(this.phi), da: mix(this.da), lon: mix(this.lon) + N_DAY * day };
  }
}
