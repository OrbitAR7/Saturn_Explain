import type { App } from '../app/App';
import type { ReadoutRow } from '../app/types';
import type { MapCanvas } from '../map/MapCanvas';
import { para } from '../steps/step';
import { h, setText } from '../ui/dom';
import type { Binding } from '../ui/widgets';
import { ChapterBase } from './base';

/** What one step says. Two steps share a scene: the first only watches it, the second adds its map. */
export interface Words {
  id: string;
  title: string;
  body: string[];
  action: string;
  lead: string;
  /** the scene it opens with */
  scene: string;
  /** whether the map is on show */
  graph: boolean;
  /** first paragraphs under Go deeper; one that starts with = is a formula */
  notes: string[];
}

/** A scene with a map, told in one or two steps. */
export abstract class Told extends ChapterBase {
  protected beatId: string | null = null;
  /** other scenes, under Go deeper */
  protected abstract readonly scenes: { id: string; label: string }[];
  protected abstract readonly views: { label: string; go: () => void }[];
  protected abstract readonly map: MapCanvas;
  /** buttons that put the map's point somewhere */
  protected readonly starts: HTMLElement | null = null;

  constructor(protected readonly words: Words) {
    super();
  }

  get id() {
    return this.words.id;
  }
  get title() {
    return this.words.title;
  }
  get body() {
    return this.words.body;
  }
  get action() {
    return this.words.action;
  }
  get lead() {
    return this.words.lead;
  }
  get graph() {
    return this.words.graph ? this.map : null;
  }

  /** Changes to one of the scenes. */
  protected abstract beat(id: string): void;
  protected activeBeat(): string | null {
    return this.beatId;
  }
  /** Extra controls, more live values and comparisons, all under Go deeper. */
  protected knobs(_app: App, _b: Binding[]): HTMLElement[] {
    return [];
  }
  protected values(): ReadoutRow[] {
    return [];
  }
  protected checks(_app: App, _b: Binding[]): HTMLElement[] {
    return [];
  }

  protected begin(): void {
    this.beat(this.words.scene);
  }

  deeper(app: App, b: Binding[]): HTMLElement[] {
    const row = (name: string, el: HTMLElement) => h('div', { class: 'field' }, h('span', { class: 'field-label' }, name), el);
    const button = (label: string, go: () => void) => h('button', { type: 'button', class: 'btn compact', onclick: () => (go(), app.notify()) }, label);
    const scenes = this.scenes.map((s) => {
      const e = button(s.label, () => this.beat(s.id));
      b.push(() => e.setAttribute('aria-pressed', String(this.activeBeat() === s.id)));
      return e;
    });
    const out = [
      ...this.words.notes.map((t) => (t.startsWith('=') ? para(t.slice(1), 'formula') : para(t))),
      row('Other scenes', h('div', { class: 'map-buttons' }, ...scenes)),
      ...this.knobs(app, b),
    ];
    if (this.words.graph && this.starts) out.push(row('Places on the map', this.starts));
    out.push(row('Camera', h('div', { class: 'map-buttons' }, ...this.views.map((v) => button(v.label, v.go)))), this.speeds(app, b));
    const all = this.values().map((r) => {
      const dd = h('dd', {});
      return { dd, dt: h('dt', {}, r.label) };
    });
    if (all.length) {
      b.push(() => this.values().forEach((r, i) => setText(all[i]!.dd, r.value)));
      out.push(row('More values', h('dl', { class: 'readout' }, ...all.flatMap((a) => [a.dt, a.dd]))));
    }
    return [...out, ...this.checks(app, b)];
  }
}
