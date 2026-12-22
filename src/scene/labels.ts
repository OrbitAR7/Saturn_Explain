import * as THREE from 'three';

export interface LabelOptions {
  /** centred above or below the point instead of beside it */
  place?: 'above' | 'below';
  /** radius of the body the label must clear, scene units */
  radius?: () => number;
}

interface Label extends LabelOptions {
  el: HTMLElement;
  get: () => THREE.Vector3 | null;
}

/** HTML labels pinned to 3D points (projected each frame). */
export class Labels {
  readonly root: HTMLElement;
  private readonly items = new Set<Label>();
  private readonly v = new THREE.Vector3();

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'labels';
    this.root.setAttribute('aria-hidden', 'true');
    container.append(this.root);
  }

  add(text: string, get: () => THREE.Vector3 | null, cls = '', opts: LabelOptions = {}): HTMLElement {
    const el = document.createElement('div');
    el.className = `label3d ${cls}`;
    el.textContent = text;
    this.root.append(el);
    this.items.add({ el, get, ...opts });
    return el;
  }

  clear(): void {
    this.items.clear();
    this.root.replaceChildren();
  }

  /** `insetRight` is the width on the right that a panel covers, px. */
  update(camera: THREE.PerspectiveCamera, w: number, h: number, insetRight = 0): void {
    for (const it of this.items) {
      const p = it.get();
      const dist = p ? camera.position.distanceTo(p) : 0;
      if (p) this.v.copy(p).project(camera);
      if (!p || Math.abs(this.v.z) > 1 || Math.abs(this.v.x) > 1.1 || Math.abs(this.v.y) > 1.1) {
        it.el.style.display = 'none';
        continue;
      }
      it.el.style.display = '';
      const x = (this.v.x * 0.5 + 0.5) * w;
      const y = (-this.v.y * 0.5 + 0.5) * h;
      const wide = it.el.offsetWidth;
      const tall = it.el.offsetHeight;
      const clear = ((it.radius?.() ?? 0) * h) / (2 * dist * Math.tan((camera.fov * Math.PI) / 360));
      const right = w - insetRight - 6;
      let lx = x + clear + 8;
      let ly = y - tall / 2;
      if (it.place) {
        lx = Math.max(6, Math.min(right - wide, x - wide / 2));
        ly = it.place === 'above' ? y - clear - tall - 8 : y + clear + 8;
      } else if (lx + wide > right) lx = x - clear - 8 - wide;
      it.el.style.transform = `translate(${lx.toFixed(1)}px, ${ly.toFixed(1)}px)`;
    }
  }
}
