import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './styles/app.css';

import { App } from './app/App';
import { isChapter } from './app/types';
import { coorbitalChapter } from './chapters/coorbital';
import { enceladusChapter } from './chapters/enceladus';
import { GLYPHS } from './chapters/glyphs';
import { hodographChapter } from './chapters/hodograph';
import { rosetteChapter } from './chapters/rosette';
import { h, setText } from './ui/dom';
import { aboutPanel, BriefingPanel, StageOverlays, TopBar } from './ui/shell';

function webglAvailable(): boolean {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

function mount(): void {
  const root = document.getElementById('app')!;
  const stage = h('main', { class: 'stage', 'aria-label': '3D view' });
  if (!webglAvailable()) {
    root.append(h('div', { class: 'loading' }, 'Saturn Explain needs WebGL 2, which this browser does not provide.'));
    return;
  }
  root.append(stage);
  const app = new App(stage);
  app.chapters.push(
    hodographChapter(),
    rosetteChapter(),
    enceladusChapter(),
    coorbitalChapter(),
    { id: 'kozai', title: 'Tilt for shape', glyph: GLYPHS.kozai },
    { id: 'hyperion', title: 'Hyperion', glyph: GLYPHS.hyperion },
  );

  const live = h('div', { class: 'sr-only', 'aria-live': 'polite', role: 'status' });
  const announce = (text: string) => {
    setText(live, '');
    setTimeout(() => setText(live, text), 50);
  };
  const mapSlot = h('div', { class: 'map-slot' });
  const briefing = new BriefingPanel(app, mapSlot, announce);
  const about = aboutPanel();
  const mk = (id: string, text: string, on: boolean) =>
    h('button', { class: 'tab', role: 'tab', id: `tab-${id}`, 'aria-controls': `panel-${id}`, 'aria-selected': String(on), tabindex: on ? 0 : -1, type: 'button' }, text);
  const tabs = { briefing: mk('briefing', 'Chapter', true), about: mk('about', 'About', false) };
  const showTab = (key: keyof typeof tabs) => {
    for (const k of ['briefing', 'about'] as const) {
      tabs[k].setAttribute('aria-selected', String(k === key));
      tabs[k].tabIndex = k === key ? 0 : -1;
    }
    briefing.root.hidden = key !== 'briefing';
    about.hidden = key !== 'about';
  };
  tabs.briefing.addEventListener('click', () => showTab('briefing'));
  tabs.about.addEventListener('click', () => showTab('about'));
  const tablist = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Panels' }, tabs.briefing, tabs.about);
  tablist.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const next = about.hidden ? 'about' : 'briefing';
    showTab(next);
    tabs[next].focus();
    e.preventDefault();
  });
  const left = h('aside', { class: 'left-panel', 'aria-label': 'Chapter text' }, tablist, briefing.root, about);
  new StageOverlays(app, stage);
  const restart = () => {
    app.goTo(app.chapterIndex);
    briefing.show();
  };
  const top = new TopBar(app, restart);
  root.prepend(top.root, left);
  root.append(mapSlot, live);

  // on wide screens the map floats over the stage; keep the picture centred beside it
  const wide = window.matchMedia('(min-width: 961px)');
  const inset = () => app.scene.setInset(wide.matches ? mapSlot.offsetWidth + 14 : 0);
  new ResizeObserver(inset).observe(mapSlot);
  wide.addEventListener('change', inset);

  window.addEventListener('keydown', (e) => {
    const el = e.target as HTMLElement;
    if (el.closest('input, select, textarea, [role="tablist"]') || e.metaKey || e.ctrlKey || e.altKey) return;
    const free = !el.closest('button, a');
    if (e.key === ' ' && free) {
      app.togglePlay();
      e.preventDefault();
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && el === document.body) {
      briefing.go(app.chapterIndex + (e.key === 'ArrowRight' ? 1 : -1));
    } else if (e.key === '[' || e.key === ']') {
      const rates = app.chapter!.rates;
      const i = Math.max(0, rates.findIndex((r) => r.days === app.rate));
      app.setRate(rates[Math.max(0, Math.min(rates.length - 1, i + (e.key === ']' ? 1 : -1)))]!.days);
    } else if (e.key === 'r' || e.key === 'R') restart();
  });

  const wanted = Number(new URLSearchParams(location.search).get('chapter')) - 1;
  const first = app.chapters.findIndex(isChapter);
  app.goTo(app.chapters[wanted] && isChapter(app.chapters[wanted]) ? wanted : first);
  briefing.show();
  inset();
  app.start();
  if (import.meta.env.DEV) (window as unknown as { app: App }).app = app;
}

mount();
