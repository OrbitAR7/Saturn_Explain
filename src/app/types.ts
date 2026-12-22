import type { App } from './App';
import type { Binding } from '../ui/widgets';

export type Tag = 'live' | 'pre';

export interface ReadoutRow {
  label: string;
  value: string;
  /** LIVE (computed in the browser now) or PRECOMPUTED (exported beforehand) */
  tag?: Tag;
  source?: string;
  color?: string;
}

export interface Beat {
  id: string;
  label: string;
}

export interface Rate {
  days: number;
  label: string;
}

export interface SourceLink {
  text: string;
  href: string;
}

/** A chapter that is listed but not built yet. */
export interface ChapterInfo {
  id: string;
  title: string;
  /** SVG path data on a 24 by 24 grid: the shape of the chapter's map */
  glyph: readonly string[];
}

export interface Chapter extends ChapterInfo {
  /** paragraphs; only <b>, <i>, <sub>, <sup> markup */
  body: string[];
  beats: Beat[];
  activeBeat(): string | null;
  beat(id: string): void;
  rates: Rate[];
  setRate?(days: number): void;
  enter(app: App): void;
  exit(app: App): void;
  /** called every animation frame with the elapsed real time in seconds */
  frame(app: App, dt: number): void;
  controls(app: App, bindings: Binding[]): HTMLElement[];
  readout(app: App): ReadoutRow[];
  extras?(app: App, bindings: Binding[]): HTMLElement | null;
  /** the map panel */
  map: { root: HTMLElement };
  /** a text equivalent of what the scene shows now */
  describe(app: App): string;
  /** what the clock and the frame line in the top bar say */
  clock(app: App): { label: string; value: string };
  frameName(): string;
  cameraViews: { label: string; go: () => void }[];
  sources: SourceLink[];
  limits: string;
  /** multiplies the time rate (slow motion through a swap, or 0 to hold) */
  rateScale(): number;
}

export function isChapter(c: ChapterInfo): c is Chapter {
  return 'enter' in c;
}
