import { lifetime, type Field, type Setup } from '../physics/enceladus';

export interface Job {
  id: number;
  setup: Setup;
  field: Field;
  /** the map runs from -extent to extent both ways */
  extent: number;
  /** runs longer than this count as staying up, days */
  horizon: number;
}
export interface Grid {
  id: number;
  n: number;
  /** days to impact, row by row from the bottom; NaN where the orbit starts underground, Infinity if it stays up */
  days: Float32Array;
}

/** Coarse first, then finer; each grid contains the one before it. */
const SIZES = [17, 33, 65, 129];
let current = -1;

onmessage = (e: MessageEvent<Job>) => {
  const job = e.data;
  current = job.id;
  void run(job);
};

async function run({ id, setup, field, extent, horizon }: Job): Promise<void> {
  const ground = 1 - 252.1 / setup.a;
  let last: { n: number; days: Float32Array } | null = null;
  for (const n of SIZES) {
    const days = new Float32Array(n * n);
    let t0 = performance.now();
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const x = extent * ((2 * i) / (n - 1) - 1);
        const y = extent * ((2 * j) / (n - 1) - 1);
        const k = j * n + i;
        // every other point of the finer grid has already been flown
        if (last && i % 2 === 0 && j % 2 === 0) days[k] = last.days[(j / 2) * last.n + i / 2]!;
        else days[k] = Math.hypot(x, y) > ground ? NaN : lifetime(x, y, setup, field, horizon, 1e-6);
        if (performance.now() - t0 > 12) {
          // let a new job in
          await new Promise((r) => setTimeout(r, 0));
          if (current !== id) return;
          t0 = performance.now();
        }
      }
    last = { n, days };
    postMessage({ id, n, days } satisfies Grid);
  }
}
