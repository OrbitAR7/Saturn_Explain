import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import './styles/app.css';

import { App } from './app/App';
import { swapMapStep, swapStep } from './chapters/coorbital';
import { stretchMapStep, stretchStep } from './chapters/enceladus';
import { circleStep } from './chapters/hodograph';
import { tumbleMapStep, tumbleStep } from './chapters/hyperion';
import { tradeMapStep, tradeStep } from './chapters/kozai';
import { bulgeMapStep, bulgeStep } from './chapters/rosette';
import { h, setText } from './ui/dom';
import { fallingStep } from './steps/falling';
import { fourStep } from './steps/four';
import { loopsStep, loopStep } from './steps/loops';
import { missingStep } from './steps/missing';
import { raceStep } from './steps/race';
import { recapStep } from './steps/recap';
import { speedStep } from './steps/speed';
import { aboutPanel, BriefingPanel, StageOverlays, TopBar, type Part } from './ui/shell';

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
  const parts: Part[] = [
    { name: 'How an orbit works', steps: [fallingStep(), missingStep(), speedStep(), raceStep(), fourStep()] },
    { name: 'Reading a map', steps: [loopStep(), loopsStep()] },
    { name: 'What can change an orbit', steps: [bulgeStep(), bulgeMapStep(), stretchStep(), stretchMapStep(), swapStep(), swapMapStep(), tradeStep(), tradeMapStep()] },
    { name: 'When there is no pattern', steps: [tumbleStep(), tumbleMapStep()] },
    { name: 'Looking back', steps: [recapStep()] },
    { name: 'One more thing', steps: [circleStep()] },
  ];
  app.chapters.push(...parts.flatMap((p) => p.steps));

  const live = h('div', { class: 'sr-only', 'aria-live': 'polite', role: 'status' });
  const announce = (text: string) => {
    setText(live, '');
    setTimeout(() => setText(live, text), 50);
  };
  const mapSlot = h('div', { class: 'map-slot' });
  const address = (id: string, deeper: boolean, push: boolean) => {
    const to = `?step=${id}${deeper ? '&deeper' : ''}`;
    if (to !== location.search) history[push ? 'pushState' : 'replaceState'](null, '', to);
  };
  const briefing = new BriefingPanel(app, parts, mapSlot, announce, address);
  const about = aboutPanel();
  const mk = (id: string, text: string, on: boolean) =>
    h('button', { class: 'tab', role: 'tab', id: `tab-${id}`, 'aria-controls': `panel-${id}`, 'aria-selected': String(on), tabindex: on ? 0 : -1, type: 'button' }, text);
  const tabs = { briefing: mk('briefing', 'Steps', true), about: mk('about', 'About', false) };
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
  // links in the text from one step to another
  briefing.root.addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest('a[href^="?step="]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    briefing.go(app.chapters.findIndex((c) => c.id === new URLSearchParams(a.getAttribute('href')!).get('step')));
  });
  const left = h('aside', { class: 'left-panel', 'aria-label': 'Step text' }, tablist, briefing.root, about);
  new StageOverlays(app, stage);
  const restart = () => {
    app.goTo(app.chapterIndex);
    briefing.show(briefing.isDeep);
  };
  const top = new TopBar(app, restart);
  root.prepend(top.root, briefing.head, left);
  root.append(mapSlot, live);

  // on wide screens the map floats over the stage; keep the picture centred beside it
  const wide = window.matchMedia('(min-width: 961px)');
  const inset = () => app.scene.setInset(wide.matches && !mapSlot.hidden ? mapSlot.offsetWidth + 14 : 0);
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

  /** The step named in the address: ?step=falling, with &deeper to open its section. */
  const open = () => {
    const q = new URLSearchParams(location.search);
    // links from before there were steps name one of six chapters
    const old = ['circle', 'bulge-map', 'stretch-map', 'swap-map', 'trade-map', 'tumble-map'][Number(q.get('chapter')) - 1];
    const i = app.chapters.findIndex((c) => c.id === (q.get('step') ?? old));
    briefing.go(Math.max(0, i), q.has('deeper'), false);
  };
  window.addEventListener('popstate', open);
  open();
  inset();
  app.start();
  if (import.meta.env.DEV) (window as unknown as { app: App }).app = app;
}

mount();
