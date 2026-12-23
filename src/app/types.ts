import type { App } from './App';
import type { Binding } from '../ui/widgets';

export interface ReadoutRow {
  label: string;
  value: string;
  source?: string;
  color?: string;
}

export interface Rate {
  days: number;
  label: string;
}

export interface SourceLink {
  text: string;
  href: string;
}

export interface Chapter {
  /** also its name in the address: ?step=id */
  id: string;
  title: string;
  /** paragraphs; only <b>, <i>, <sub>, <sup> markup */
  body: string[];
  /** the one thing to do, and what to notice */
  action: string;
  /** the sentence that leads on to the next step */
  lead: string;
  /** what the closed "Go deeper" section holds, above the limits and sources */
  deeper(app: App, bindings: Binding[]): HTMLElement[];
  rates: Rate[];
  setRate?(days: number): void;
  enter(app: App): void;
  exit(app: App): void;
  /** called every animation frame with the elapsed real time in seconds */
  frame(app: App, dt: number): void;
  controls(app: App, bindings: Binding[]): HTMLElement[];
  readout(app: App): ReadoutRow[];
  /** the graph, for the steps that show one */
  graph?: { root: HTMLElement } | null;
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
