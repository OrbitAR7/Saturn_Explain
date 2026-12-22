import { prefersReducedMotion, Scene } from '../scene/Scene';
import { isChapter, type Chapter, type ChapterInfo } from './types';

type Listener = () => void;

/** Application state: the clock, the current chapter and the scene. */
export class App {
  readonly scene: Scene;
  readonly chapters: ChapterInfo[] = [];
  chapterIndex = -1;
  /** simulated time since the chapter's start, days */
  day = 0;
  rate = 60;
  playing = !prefersReducedMotion();
  /** set by a chapter while a worker computes ahead */
  dayLimit = Infinity;
  private readonly listeners: Listener[] = [];
  private last = 0;
  private uiTimer = 0;
  readonly frameTimes: number[] = [];

  constructor(stage: HTMLElement) {
    this.scene = new Scene(stage);
  }

  get chapter(): Chapter | null {
    const c = this.chapters[this.chapterIndex];
    return c && isChapter(c) ? c : null;
  }

  subscribe(fn: Listener): void {
    this.listeners.push(fn);
  }

  /** Refreshes the UI now (controls call this after a change). */
  notify(): void {
    for (const f of this.listeners) f();
  }

  setRate(days: number): void {
    this.rate = days;
    this.chapter?.setRate?.(days);
    this.playing = true;
    this.notify();
  }

  togglePlay(): void {
    this.playing = !this.playing;
    this.notify();
  }

  goTo(index: number): void {
    const next = this.chapters[index];
    if (!next || !isChapter(next)) return;
    this.chapter?.exit(this);
    this.scene.labels.clear();
    this.chapterIndex = index;
    this.dayLimit = Infinity;
    next.enter(this);
    this.notify();
  }

  start(): void {
    const loop = (now: number) => {
      const real = this.last ? (now - this.last) / 1000 : 0;
      const dt = Math.min(0.1, real);
      this.last = now;
      const c = this.chapter;
      if (this.playing && dt > 0 && c) this.day = Math.max(this.day, Math.min(this.dayLimit, this.day + this.rate * dt * c.rateScale()));
      c?.frame(this, dt);
      this.scene.render();
      this.frameTimes.push(real);
      if (this.frameTimes.length > 240) this.frameTimes.shift();
      this.uiTimer += dt;
      if (this.uiTimer > 0.15) {
        this.uiTimer = 0;
        this.notify();
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}
