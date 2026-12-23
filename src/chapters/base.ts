import * as THREE from 'three';
import type { App } from '../app/App';
import type { Chapter, Rate, ReadoutRow, SourceLink } from '../app/types';
import { prefersReducedMotion } from '../scene/Scene';
import { h, setText } from '../ui/dom';
import { num } from '../ui/format';
import { segmented, type Binding } from '../ui/widgets';

export const DEG = Math.PI / 180;

type Drawable = THREE.Object3D | { object: THREE.Object3D; dispose(): void };

/** What every step shares: its objects on the stage, the scale note, the event card and the clock. */
export abstract class ChapterBase implements Chapter {
  abstract id: string;
  abstract title: string;
  abstract body: string[];
  abstract action: string;
  abstract lead: string;
  abstract rates: Rate[];
  abstract sources: SourceLink[];
  abstract limits: string;
  cameraViews = [{ label: 'Reset view', go: () => this.frameView() }];

  protected app: App | null = null;
  /** the point is under the visitor's finger */
  protected held = false;
  private lastScale = 1;
  private objects: Drawable[] = [];
  protected readonly badge = h('div', { class: 'overlay scale-badge' });
  private readonly badgeText = h('span', {});
  private readonly card = h('div', { class: 'swap-card', role: 'status' });
  private readonly cardTitle = h('div', { class: 'swap-title' });
  private readonly cardText = h('div', { class: 'swap-text' });
  private cardUntil = -1;
  private readonly refresh: (() => void)[] = [];

  constructor() {
    this.badge.append(this.badgeText);
    this.card.append(this.cardTitle, this.cardText);
  }

  /** A row of buttons; each shows as pressed while `active` holds. */
  protected buttons(name: string, ...items: [text: string, on: () => void, active: () => boolean][]): HTMLElement {
    return h(
      'div',
      { class: 'map-buttons', role: 'group', 'aria-label': name },
      ...items.map(([text, on, active]) => {
        const b = h('button', { type: 'button', class: 'btn compact', onclick: () => (on(), this.app?.notify()) }, text);
        this.refresh.push(() => b.setAttribute('aria-pressed', String(active())));
        return b;
      }),
    );
  }

  /** Sets up the scene; `add` puts objects on the stage and takes them away again on exit. */
  protected abstract build(app: App, add: <T extends Drawable>(o: T) => T): void;
  protected abstract update(app: App, dt: number): void;
  /** Points the camera at the current view again. */
  protected abstract frameView(duration?: number): void;
  protected leave(): void {}
  /** Sets the first scene going. */
  protected abstract begin(app: App): void;
  abstract readout(app: App): ReadoutRow[];
  abstract describe(app: App): string;
  abstract deeper(app: App, b: Binding[]): HTMLElement[];

  protected speeds(app: App, b: Binding[]): HTMLElement {
    return segmented('Speed of the clock', this.rates.map((r) => [r.days, r.label] as [number, string]), () => app.rate, (v) => app.setRate(v), b);
  }

  clock(app: App): { label: string; value: string } {
    const hours = app.day * 24;
    return { label: 'Time ', value: hours < 48 ? `${num(hours)} h` : app.day < 100 ? `${num(Math.floor(app.day))} d ${num(Math.floor(hours % 24))} h` : app.day < 800 ? `${num(app.day)} days` : `${num(app.day / 365.25)} years` };
  }

  frameName(): string {
    // while something is held or has ended the clock stands still; keep showing its usual speed
    this.lastScale = this.rateScale() || this.lastScale;
    const hours = this.app!.rate * this.lastScale * 24;
    const say = (v: number, unit: string) => `${num(v, v < 10 && Math.abs(v - Math.round(v)) > 0.05 ? 1 : 0)} ${unit}`;
    return `One second here is ${hours < 48 ? say(hours, 'hours') : hours < 24 * 400 ? say(hours / 24, 'days') : say(hours / 24 / 365.25, 'years')} at Saturn`;
  }

  enter(app: App): void {
    this.app = app;
    this.held = false;
    app.day = 0;
    this.build(app, (o) => {
      this.objects.push(o);
      app.scene.world.add(o instanceof THREE.Object3D ? o : o.object);
      return o;
    });
    app.scene.renderer.domElement.parentElement!.append(this.badge, this.card);
    app.scene.onResize = () => this.frameView(0);
    this.hideCard();
    app.playing = !prefersReducedMotion();
    this.begin(app);
    // on a narrow screen the note is as wide as the picture: keep the picture above it
    app.scene.setInsetBottom(app.scene.width < 600 ? this.badge.offsetHeight + 12 : 0);
    this.frameView(0);
  }

  exit(app: App): void {
    for (const o of this.objects) {
      app.scene.world.remove(o instanceof THREE.Object3D ? o : o.object);
      if (!(o instanceof THREE.Object3D)) o.dispose();
      // frees the graphics memory; a shape used again later is simply sent again
      else if (o instanceof THREE.Mesh || o instanceof THREE.Line) (o.geometry as THREE.BufferGeometry).dispose();
    }
    this.objects = [];
    this.badge.remove();
    this.card.remove();
    app.scene.onResize = null;
    app.scene.setInsetBottom(0);
    this.leave();
  }

  frame(app: App, dt: number): void {
    this.update(app, dt);
    if (this.cardUntil > 0 && performance.now() > this.cardUntil) this.hideCard();
    for (const f of this.refresh) f();
  }

  controls(_app: App, _b: Binding[]): HTMLElement[] {
    return [];
  }

  rateScale(): number {
    return this.held ? 0 : 1;
  }

  /** The note on what is drawn larger than life. */
  protected note(text: string): void {
    setText(this.badgeText, text);
  }

  /** Shows the event card for some seconds, or until hidden. */
  protected showCard(title: string, text: string, seconds = Infinity): void {
    setText(this.cardTitle, title);
    setText(this.cardText, text);
    this.card.classList.add('on');
    this.cardUntil = seconds === Infinity ? 0 : performance.now() + 1000 * seconds;
  }

  protected hideCard(): void {
    this.card.classList.remove('on');
    this.cardUntil = -1;
  }

  /** Starts playing again after a visitor's choice, unless motion is unwelcome. */
  protected play(): void {
    this.app!.playing = !prefersReducedMotion();
  }

  /** Camera distance at which a sphere of this radius around the target fits beside the graph. */
  protected fit(radius: number): number {
    const s = this.app!.scene;
    const tan = Math.tan((s.camera.fov * Math.PI) / 360);
    return radius / Math.sin(Math.atan(tan * Math.min(s.freeHeight, s.freeAspect)));
  }

  /** The same for a box of this half-width and half-height. */
  protected fitBox(halfW: number, halfH: number): number {
    const s = this.app!.scene;
    const tan = Math.tan((s.camera.fov * Math.PI) / 360);
    return Math.max(halfH / (tan * s.freeHeight), halfW / (tan * s.freeAspect));
  }

  /** Flies the camera to azimuth and height angle (rad) at a distance from a target. */
  protected flyTo(az: number, up: number, dist: number, target = ORIGIN, duration = 1.8): void {
    const p = new THREE.Vector3(Math.sin(az) * Math.cos(up), Math.sin(up), Math.cos(az) * Math.cos(up)).multiplyScalar(dist).add(target);
    this.app!.scene.flyTo(p, target, duration);
  }
}

const ORIGIN = new THREE.Vector3();

/** A card comparing what is computed here with something measured. */
export function checkCard(title: string, text: string, head: [string, string], rows: [string | HTMLElement, string | HTMLElement][]): HTMLElement {
  return h(
    'div',
    { class: 'check-card' },
    h('div', { class: 'check-title' }, title),
    h('p', {}, text),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, head[0]), h('th', {}, head[1]))), h('tbody', {}, ...rows.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b))))),
  );
}
