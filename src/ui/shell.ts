import type { App } from '../app/App';
import type { Chapter } from '../app/types';
import { h, icon, ICONS, setText } from './dom';
import type { Binding } from './widgets';

export interface Part {
  name: string;
  steps: Chapter[];
}

/** The left panel: one step at a time, with Previous and Next always at the bottom. */
export class BriefingPanel {
  readonly root: HTMLElement;
  /** on a phone the title stands above the picture */
  readonly head: HTMLElement;
  private readonly counters = [h('div', { class: 'chapter-counter' }), h('div', { class: 'chapter-counter' })];
  private readonly titles = [h('h2', { class: 'chapter-title', tabindex: -1 }), h('h2', { class: 'chapter-title' })];
  private readonly body = h('div', { class: 'chapter-body' });
  private readonly action = h('p', { class: 'action' });
  private readonly controls = h('div', { class: 'chapter-controls' });
  private readonly readoutHead = h('div', { class: 'readout-head' }, 'Right now');
  private readonly readout = h('dl', { class: 'readout' });
  private readonly lead = h('p', { class: 'lead' });
  private readonly source = h('div', { class: 'source' });
  private readonly deeperBody = h('div', { class: 'deeper-body' });
  private readonly deeper = h('details', { class: 'deeper' }, h('summary', {}, 'Go deeper'), this.deeperBody);
  private readonly prev = h('button', { type: 'button', class: 'btn', onclick: () => this.go(this.app.chapterIndex - 1) }, icon(ICONS.chevronLeft), 'Previous');
  private readonly next = h('button', { type: 'button', class: 'btn btn-next', onclick: () => this.go(this.app.chapterIndex + 1) }, 'Next', icon(ICONS.chevronRight));
  private readonly count = h('span', { class: 'nav-count' });
  private readonly list: HTMLButtonElement[] = [];
  private readonly toc: HTMLDetailsElement;
  private readonly scroll: HTMLElement;
  private readonly wide = window.matchMedia('(min-width: 961px)');
  private bindings: Binding[] = [];
  private rowEls: { dt: HTMLElement; dd: HTMLElement; key: string }[] = [];

  constructor(
    private readonly app: App,
    parts: readonly Part[],
    private readonly mapSlot: HTMLElement,
    private readonly announce: (text: string) => void,
    /** called when the step or its open section changes */
    private readonly moved: (id: string, deeper: boolean, push: boolean) => void,
  ) {
    let k = 0;
    this.toc = h(
      'details',
      { class: 'toc' },
      h('summary', {}, 'All steps'),
      ...parts.flatMap((p) => [
        h('div', { class: 'toc-part' }, p.name),
        h(
          'ol',
          { start: k + 1 },
          ...p.steps.map((c) => {
            const i = k++;
            const b = h('button', { type: 'button', onclick: () => this.go(i) }, h('span', {}, String(i + 1)), c.title);
            this.list.push(b);
            return h('li', {}, b);
          }),
        ),
      ]),
    );
    this.head = h('div', { class: 'step-head' }, this.counters[1], this.titles[1]);
    this.scroll = h(
      'div',
      { class: 'briefing-scroll' },
      h('div', { class: 'step-title' }, this.counters[0], this.titles[0]),
      this.body,
      this.action,
      this.controls,
      this.readoutHead,
      this.readout,
      this.lead,
      this.deeper,
      this.toc,
    );
    this.root = h(
      'section',
      { class: 'briefing', role: 'tabpanel', id: 'panel-briefing', 'aria-labelledby': 'tab-briefing' },
      this.scroll,
      h('nav', { class: 'step-nav', 'aria-label': 'Steps' }, this.prev, this.count, this.next),
    );
    this.deeper.addEventListener('toggle', () => this.moved(this.app.chapter!.id, this.deeper.open, false));
    this.wide.addEventListener('change', () => this.place());
    app.subscribe(() => this.refresh());
  }

  get isDeep(): boolean {
    return this.deeper.open;
  }

  /** Moves to step i. */
  go(i: number, deeper = false, push = true): void {
    const c = this.app.chapters[i];
    if (!c) return;
    this.app.goTo(i);
    this.show(deeper);
    this.moved(c.id, deeper, push);
    this.announce(`Step ${i + 1} of ${this.app.chapters.length}: ${c.title}`);
    this.scroll.scrollTop = 0;
    // on a phone the whole page scrolls
    window.scrollTo(0, 0);
    if (deeper) this.deeper.scrollIntoView({ block: 'start' });
  }

  show(deeper = false): void {
    const c = this.app.chapter!;
    const i = this.app.chapterIndex;
    const total = this.app.chapters.length;
    for (const e of this.counters) setText(e, `Step ${i + 1} of ${total}`);
    for (const e of this.titles) setText(e, c.title);
    setText(this.count, `${i + 1} of ${total}`);
    this.prev.disabled = i === 0;
    this.next.disabled = i === total - 1;
    this.body.replaceChildren(
      ...c.body.map((html) => {
        const p = h(html.startsWith('<table') ? 'div' : 'p');
        p.innerHTML = html;
        return p;
      }),
    );
    this.action.innerHTML = c.action;
    setText(this.lead, c.lead);
    this.lead.hidden = !c.lead;
    this.bindings = [];
    this.controls.replaceChildren(...c.controls(this.app, this.bindings));
    this.mapSlot.hidden = !c.graph;
    this.mapSlot.replaceChildren(...(c.graph ? [c.graph.root] : []));
    this.place();
    this.source.replaceChildren(
      h('p', {}, h('b', {}, 'Limits. '), c.limits),
      h('p', {}, h('b', {}, 'Sources. '), ...c.sources.flatMap((s, k) => [k ? ' · ' : '', h('a', { href: s.href, target: '_blank', rel: 'noopener' }, s.text)])),
    );
    this.deeper.open = deeper;
    this.deeperBody.replaceChildren(...c.deeper(this.app, this.bindings), this.source);
    this.list.forEach((b, k) => (k === i ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current')));
    this.rowEls = [];
    this.refresh();
  }

  /** On a wide screen the graph lies over the picture; on a phone it follows the text that explains it. */
  private place(): void {
    if (!this.wide.matches) this.controls.after(this.mapSlot);
    else if (this.mapSlot.parentElement !== this.root.closest('#app')) this.root.closest('#app')?.append(this.mapSlot);
  }

  private refresh(): void {
    const c = this.app.chapter;
    if (!c) return;
    for (const b of this.bindings) b();
    const rows = c.readout(this.app);
    this.readoutHead.hidden = rows.length === 0;
    const keys = rows.map((r) => r.label + '|' + (r.color ?? ''));
    if (keys.length !== this.rowEls.length || keys.some((k, i) => this.rowEls[i]!.key !== k)) {
      this.rowEls = rows.map((r, i) => ({
        dt: h('dt', {}, r.color ? h('i', { class: 'swatch', style: `--c:${r.color}` }) : null, h('span', {}, r.label)),
        dd: h('dd', {}, r.value),
        key: keys[i]!,
      }));
      this.readout.replaceChildren(...this.rowEls.flatMap((e) => [e.dt, e.dd]));
    } else rows.forEach((r, i) => setText(this.rowEls[i]!.dd, r.value));
  }
}

/** Top bar: name, frame, clock, play or pause, and rate. */
export class TopBar {
  readonly root: HTMLElement;
  constructor(app: App, restart: () => void) {
    const frame = h('span', { class: 'topbar-frame' });
    const label = h('span', { class: 'clock-label' });
    const value = h('span', {});
    const play = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Play or pause (Space)', onclick: () => app.togglePlay() });
    this.root = h(
      'header',
      { class: 'topbar' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }), h('h1', { class: 'brand-name' }, 'Saturn Explain')),
      h('div', { class: 'topbar-meta' }, frame),
      h(
        'div',
        { class: 'topbar-clock' },
        h('div', { class: 'clock', role: 'timer', 'aria-label': 'Simulated time' }, label, value),
        play,
        h('button', { class: 'btn compact', type: 'button', title: 'Restart this step (R)', 'aria-label': 'Restart this step', onclick: restart }, icon(ICONS.reset, 14), h('span', { class: 'wide-only' }, 'Restart')),
      ),
    );
    let playing: boolean | null = null;
    app.subscribe(() => {
      const c = app.chapter;
      if (!c) return;
      setText(frame, c.frameName());
      const k = c.clock(app);
      setText(label, k.label);
      setText(value, k.value);
      if (playing !== app.playing) {
        playing = app.playing;
        play.replaceChildren(icon(app.playing ? ICONS.pause : ICONS.play));
        play.setAttribute('aria-pressed', String(!app.playing));
      }
    });
  }
}

/** Overlays on the stage: camera views and a text description of the scene. */
export class StageOverlays {
  constructor(app: App, stage: HTMLElement) {
    const bar = h('div', { class: 'overlay camera-bar segmented compact', role: 'group', 'aria-label': 'Camera views' });
    const text = h('p', { class: 'sr-only', id: 'scene-description' });
    const canvas = app.scene.renderer.domElement;
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', '3D view of Saturn, its rings and moons');
    canvas.setAttribute('aria-describedby', 'scene-description');
    stage.append(bar, text);
    let shown = -1;
    let last = -1e9;
    app.subscribe(() => {
      const c = app.chapter;
      if (!c) return;
      if (shown !== app.chapterIndex) {
        shown = app.chapterIndex;
        bar.replaceChildren(...c.cameraViews.map((v) => h('button', { type: 'button', onclick: v.go }, v.label)));
      }
      const now = performance.now();
      if (now - last > 2000) {
        last = now;
        setText(text, c.describe(app));
      }
    });
  }
}

/** The second tab. */
export function aboutPanel(): HTMLElement {
  const div = h('div', { class: 'about-scroll' });
  div.innerHTML = `
  <h3>What this is</h3>
  <p>A guided tour of orbits around Saturn, for people who have never studied them. It follows one question through 18 short steps, with one extra at the end: what keeps an orbit the way it is, and what can change it? Every step has a “Go deeper” section with the proper terms, the equations, more controls and the sources.</p>
  <p>Inspired by a celestial mechanics course I took at UT Austin.</p>
  <h3>What is computed</h3>
  <p>The orbits, the maps and the values under “Right now” are computed in your browser as you watch, the two slowest jobs in a background thread. The tests compare the results with SciPy, with quantities that must stay constant and with published values. What each step leaves out is written at the end of its “Go deeper”.</p>
  <h3>The pictures</h3>
  <p>Enceladus wears a <a href="https://science.nasa.gov/photojournal/color-maps-of-enceladus-2014/" target="_blank" rel="noopener">map made from Cassini images</a>, shown in grey (NASA/JPL-Caltech/Space Science Institute/Lunar and Planetary Institute). Its small shadows come from the photos. Saturn, its rings and the other moons are drawn by code. The ring edges and gaps, Saturn's flattening and the moons' overall shapes are the measured ones. The cloud bands, fine ringlets and the other moons' craters are invented. The sunlight comes from one fixed direction, 19.4° above the rings, and does not follow the date. Only the step “The Sun trades tilt for shape” and its map can move the Sun, at their slowest speed. The stars are random.</p>
  <h3>Keys</h3>
  <ul>
    <li><kbd>Space</kbd> play or pause</li>
    <li><kbd>←</kbd> <kbd>→</kbd> previous or next step</li>
    <li><kbd>[</kbd> <kbd>]</kbd> slower or faster</li>
    <li><kbd>R</kbd> restart the step</li>
    <li>On the map: drag the point, or use the arrow keys.</li>
    <li>In the 3D view: drag to turn, scroll or pinch to zoom.</li>
  </ul>
  <h3>Credits</h3>
  <p><a href="https://threejs.org" target="_blank" rel="noopener">three.js</a> (MIT), IBM Plex Sans (SIL Open Font License), Lucide icons (ISC).</p>
  <p>By Hamoud Alshammari.</p>`;
  return h('section', { class: 'about', role: 'tabpanel', id: 'panel-about', 'aria-labelledby': 'tab-about', hidden: true }, div);
}
