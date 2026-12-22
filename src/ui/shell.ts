import type { App } from '../app/App';
import { isChapter, type Chapter, type ReadoutRow } from '../app/types';
import { h, icon, ICONS, setText } from './dom';
import type { Binding } from './widgets';

const TAG_TEXT = { live: 'LIVE', pre: 'PRECOMPUTED' } as const;
const TAG_TITLE = {
  live: 'Computed in your browser now',
  pre: 'Computed beforehand; the source is named in the row or the chapter',
} as const;

function tag(row: ReadoutRow): HTMLElement | null {
  if (!row.tag) return null;
  const title = row.source ? `${TAG_TITLE[row.tag]}. Source: ${row.source}` : TAG_TITLE[row.tag];
  return h('span', { class: `tag ${row.tag}`, title, 'aria-label': `${TAG_TEXT[row.tag]}: ${title}` }, TAG_TEXT[row.tag]);
}

/** The left panel: chapters, a short text, scenes, live values and sources. */
export class BriefingPanel {
  readonly root: HTMLElement;
  private readonly counter = h('div', { class: 'chapter-counter' });
  private readonly title = h('h2', { class: 'chapter-title', tabindex: -1 });
  private readonly body = h('div', { class: 'chapter-body' });
  private readonly beats = h('div', { class: 'beats', role: 'group', 'aria-label': 'Scenes in this chapter' });
  private readonly controls = h('div', { class: 'chapter-controls' });
  private readonly readoutHead = h('div', { class: 'readout-head' }, 'Right now');
  private readonly readout = h('dl', { class: 'readout' });
  private readonly extras = h('div');
  private readonly source = h('div', { class: 'source' });
  private readonly strip: HTMLElement;
  private readonly scroll: HTMLElement;
  private bindings: Binding[] = [];
  private rowEls: { dt: HTMLElement; dd: HTMLElement; key: string }[] = [];

  constructor(
    private readonly app: App,
    private readonly mapSlot: HTMLElement,
    private readonly announce: (text: string) => void,
  ) {
    this.strip = h(
      'nav',
      { class: 'strip', 'aria-label': 'Chapters' },
      ...app.chapters.map((c, i) => {
        const ok = isChapter(c);
        return h(
          'button',
          { type: 'button', disabled: !ok, title: `${i + 1}. ${c.title}${ok ? '' : ' (coming)'}`, 'aria-label': `Chapter ${i + 1}: ${c.title}${ok ? '' : ', coming'}`, onclick: () => this.go(i) },
          icon(c.glyph, 22),
          h('span', {}, String(i + 1)),
        );
      }),
    );
    this.scroll = h('div', { class: 'briefing-scroll' }, this.strip, this.counter, this.title, this.body, this.beats, this.controls, this.readoutHead, this.readout, this.extras, this.source);
    this.root = h('section', { class: 'briefing', role: 'tabpanel', id: 'panel-briefing', 'aria-labelledby': 'tab-briefing' }, this.scroll);
    app.subscribe(() => this.refresh());
  }

  /** Moves to the nearest built chapter in the direction of i. */
  go(i: number): void {
    const c = this.app.chapters[i];
    if (!c || !isChapter(c)) return;
    this.app.goTo(i);
    this.show();
    this.announce(`Chapter ${i + 1} of ${this.app.chapters.length}: ${c.title}`);
    this.scroll.scrollTop = 0;
  }

  show(): void {
    const c = this.app.chapter as Chapter;
    const i = this.app.chapterIndex;
    setText(this.counter, `Chapter ${i + 1} of ${this.app.chapters.length}`);
    setText(this.title, c.title);
    this.body.replaceChildren(
      ...c.body.map((html) => {
        const p = h('p');
        p.innerHTML = html;
        return p;
      }),
    );
    this.bindings = [];
    this.beats.replaceChildren(
      ...c.beats.map((b) => {
        const btn = h('button', { type: 'button', class: 'btn', onclick: () => (c.beat(b.id), this.app.notify()) }, b.label);
        this.bindings.push(() => btn.setAttribute('aria-pressed', String(c.activeBeat() === b.id)));
        return btn;
      }),
    );
    this.controls.replaceChildren(...c.controls(this.app, this.bindings));
    const ex = c.extras?.(this.app, this.bindings);
    this.extras.replaceChildren(...(ex ? [ex] : []));
    this.mapSlot.replaceChildren(c.map.root);
    this.source.replaceChildren(
      h('p', {}, h('b', {}, 'Sources. '), ...c.sources.flatMap((s, k) => [k ? ' · ' : '', h('a', { href: s.href, target: '_blank', rel: 'noopener' }, s.text)])),
      h('p', {}, h('b', {}, 'Limits. '), c.limits),
    );
    [...this.strip.children].forEach((b, k) => (k === i ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    this.rowEls = [];
    this.refresh();
  }

  private refresh(): void {
    const c = this.app.chapter;
    if (!c) return;
    for (const b of this.bindings) b();
    const rows = c.readout(this.app);
    this.readoutHead.hidden = rows.length === 0;
    const keys = rows.map((r) => r.label + '|' + (r.tag ?? '') + (r.color ?? ''));
    if (keys.length !== this.rowEls.length || keys.some((k, i) => this.rowEls[i]!.key !== k)) {
      this.rowEls = rows.map((r, i) => ({
        dt: h('dt', {}, r.color ? h('i', { class: 'swatch', style: `--c:${r.color}` }) : null, h('span', {}, r.label), tag(r)),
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
    const rates = h('div', { class: 'segmented compact', role: 'group', 'aria-label': 'Speed, in simulated time per second' });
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
        rates,
        h('button', { class: 'btn compact', type: 'button', title: 'Restart this chapter (R)', 'aria-label': 'Restart this chapter', onclick: restart }, icon(ICONS.reset, 14), h('span', { class: 'wide-only' }, 'Restart')),
      ),
    );
    let playing: boolean | null = null;
    let shown = -1;
    app.subscribe(() => {
      const c = app.chapter;
      if (!c) return;
      if (shown !== app.chapterIndex) {
        shown = app.chapterIndex;
        rates.replaceChildren(...c.rates.map((r) => h('button', { type: 'button', onclick: () => app.setRate(r.days) }, r.label)));
      }
      [...rates.children].forEach((b, i) => b.setAttribute('aria-pressed', String(c.rates[i]!.days === app.rate)));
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
  <p>One planet and six ideas from orbital mechanics. Each chapter shows a motion around Saturn next to the map that governs it. Move the point on the map and the orbit changes; let the orbit run and the point moves.</p>
  <p>Inspired by a celestial mechanics course I took at UT Austin.</p>
  <h3>Live and precomputed</h3>
  <p>Values tagged <span class="tag live">LIVE</span> are computed in your browser as you watch, by an eighth-order Runge-Kutta integrator (DOP853) running in a background thread. The tests compare it with SciPy, with conserved quantities and with published observations. Anything computed beforehand is tagged <span class="tag pre">PRECOMPUTED</span>.</p>
  <h3>The pictures</h3>
  <p>Saturn, its rings and the moons are drawn by code, without photographs. The ring edges and gaps, Saturn's flattening and the moons' overall shapes are the measured ones. The cloud bands, fine ringlets and craters are invented. The sunlight comes from one fixed direction, 19.4° above the rings, and does not follow the date. The stars are random.</p>
  <h3>Keys</h3>
  <ul>
    <li><kbd>Space</kbd> play or pause</li>
    <li><kbd>[</kbd> <kbd>]</kbd> slower or faster</li>
    <li><kbd>R</kbd> restart the chapter</li>
    <li>On the map: drag the point, or use the arrow keys.</li>
    <li>In the 3D view: drag to turn, scroll or pinch to zoom.</li>
  </ul>
  <h3>Credits</h3>
  <p><a href="https://threejs.org" target="_blank" rel="noopener">three.js</a> (MIT), IBM Plex fonts (SIL Open Font License), Lucide icons (ISC).</p>
  <p>By Hamoud Alshammari.</p>`;
  return h('section', { class: 'about', role: 'tabpanel', id: 'panel-about', 'aria-labelledby': 'tab-about', hidden: true }, div);
}
