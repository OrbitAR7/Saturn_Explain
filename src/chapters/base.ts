import * as THREE from 'three';
import type { App } from '../app/App';
import type { Beat, Chapter, Rate, ReadoutRow, SourceLink } from '../app/types';
import { prefersReducedMotion } from '../scene/Scene';
import { h, setText } from '../ui/dom';
import type { Binding } from '../ui/widgets';

export const DEG = Math.PI / 180;

type Drawable = THREE.Object3D | { object: THREE.Object3D; dispose(): void };

/** What every chapter shares: its objects on the stage, the scale note, the event card and the map's buttons. */
export abstract class ChapterBase implements Chapter {
  abstract id: string;
  abstract title: string;
  abstract glyph: readonly string[];
  abstract body: string[];
  abstract beats: Beat[];
  abstract rates: Rate[];
  abstract sources: SourceLink[];
  abstract limits: string;
  abstract map: { root: HTMLElement };
  abstract cameraViews: { label: string; go: () => void }[];

  protected app: App | null = null;
  protected beatId: string | null = null;
  /** the point is under the visitor's finger */
  protected held = false;
  private objects: Drawable[] = [];
  private readonly badge = h('div', { class: 'overlay scale-badge' });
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

  /** Buttons under the map; each shows as pressed while `active` holds. */
  protected buttons(...items: [text: string, on: () => void, active: () => boolean][]): HTMLElement {
    return h(
      'div',
      { class: 'map-buttons', role: 'group', 'aria-label': 'Starting points' },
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
  abstract beat(id: string): void;
  abstract readout(app: App): ReadoutRow[];
  abstract describe(app: App): string;
  abstract clock(app: App): { label: string; value: string };
  abstract frameName(): string;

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
    this.beat(this.beats[0]!.id);
    app.playing = !prefersReducedMotion();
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
    this.leave();
  }

  frame(app: App, dt: number): void {
    this.update(app, dt);
    if (this.cardUntil > 0 && performance.now() > this.cardUntil) this.hideCard();
    for (const f of this.refresh) f();
  }

  activeBeat(): string | null {
    return this.beatId;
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

  /** Camera distance at which a sphere of this radius around the target fits beside the map. */
  protected fit(radius: number): number {
    const s = this.app!.scene;
    const tan = Math.tan((s.camera.fov * Math.PI) / 360);
    return radius / Math.sin(Math.atan(tan * Math.min(1, s.freeAspect)));
  }

  /** Flies the camera to azimuth and height angle (rad) at a distance from a target. */
  protected flyTo(az: number, up: number, dist: number, target = ORIGIN, duration = 1.8): void {
    const p = new THREE.Vector3(Math.sin(az) * Math.cos(up), Math.sin(up), Math.cos(az) * Math.cos(up)).multiplyScalar(dist).add(target);
    this.app!.scene.flyTo(p, target, duration);
  }
}

const ORIGIN = new THREE.Vector3();

/** A card in the panel comparing the chapter with something measured. */
export function checkCard(title: string, text: string, head: [string, string], rows: [string | HTMLElement, string | HTMLElement][]): HTMLElement {
  return h(
    'div',
    { class: 'check-card' },
    h('div', { class: 'check-title' }, title),
    h('p', {}, text),
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, head[0]), h('th', {}, head[1]))), h('tbody', {}, ...rows.map(([a, b]) => h('tr', {}, h('td', {}, a), h('td', {}, b))))),
  );
}
