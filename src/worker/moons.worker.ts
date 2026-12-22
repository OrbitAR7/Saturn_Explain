import { MoonRun } from '../physics/twoMoons';

export type Start = { real: true } | { real: false; phi: number; da: number };
export type ToWorker = { type: 'start'; id: number; start: Start } | { type: 'extend'; id: number; day: number };
export interface Chunk {
  id: number;
  /** first day in the chunk */
  day: number;
  data: Float64Array;
}

const DAYS = 50;
let run: MoonRun | null = null;
let id = -1;
let target = 0;
let pumping = false;

function pump(): void {
  if (!run || run.day >= target) {
    pumping = false;
    return;
  }
  pumping = true;
  const day = run.day;
  const data = run.next(DAYS);
  postMessage({ id, day, data } satisfies Chunk, { transfer: [data.buffer] });
  // yield, so that a new start can replace this run
  setTimeout(pump, 0);
}

onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  if (m.type === 'start') {
    id = m.id;
    run = new MoonRun(m.start);
    target = DAYS;
  } else if (m.id === id) target = Math.max(target, m.day);
  if (!pumping) pump();
};
