import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Labels } from './labels';
import { setLineResolution } from './lines';
import { SaturnBody, SUN } from './saturnBody';

export function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

interface Flight {
  fromPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toPos: THREE.Vector3;
  toTarget: THREE.Vector3;
  start: number;
  duration: number;
}

/** The three.js stage: renderer, camera and controls, stars, Saturn and its rings. */
export class Scene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.5, 20000);
  readonly controls: OrbitControls;
  readonly labels: Labels;
  readonly world = new THREE.Group();
  readonly saturn = new SaturnBody();
  width = 1;
  height = 1;
  /** pixels on the right that a panel covers; the picture is centred in what is left */
  private insetRight = 0;
  /** pixels at the bottom that a note covers */
  private insetBottom = 0;
  private flight: Flight | null = null;
  /** called after a real change of shape, so a chapter can refit its view */
  onResize: (() => void) | null = null;

  constructor(private readonly container: HTMLElement) {
    const small = window.matchMedia?.('(max-width: 960px)').matches ?? false;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.35;
    this.renderer.setClearColor(0x08090a);
    const canvas = this.renderer.domElement;
    canvas.setAttribute('tabindex', '0');
    container.append(canvas);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.zoomSpeed = 0.8;
    // on phones one finger scrolls the page when it moves vertically
    if (small) canvas.style.touchAction = 'pan-y';
    this.controls.addEventListener('start', () => (this.flight = null));

    this.labels = new Labels(container);
    const sun = new THREE.DirectionalLight(0xfffaf2, 3.2);
    sun.position.copy(SUN).multiplyScalar(1000);
    this.scene.add(this.world, makeStars(small ? 2500 : 6000), sun, new THREE.HemisphereLight(0xe8e4dc, 0x2a2b2d, 0.35));
    this.world.add(this.saturn);

    new ResizeObserver(() => this.resize()).observe(container);
    this.resize();
  }

  /** Puts Saturn somewhere, and sets how near and far the camera may go. Each chapter calls this first. */
  setStage(o: { position?: THREE.Vector3; scale?: number; tilt?: THREE.Quaternion; near: number; far: number }): void {
    this.saturn.position.copy(o.position ?? ZERO);
    this.saturn.scale.setScalar(o.scale ?? 1);
    this.saturn.quaternion.copy(o.tilt ?? LEVEL);
    this.saturn.updateMatrixWorld(true);
    this.saturn.light();
    this.controls.minDistance = o.near;
    this.controls.maxDistance = o.far;
  }

  setInset(right: number): void {
    if (right === this.insetRight) return;
    this.insetRight = right;
    this.resize();
    this.onResize?.();
  }

  setInsetBottom(bottom: number): void {
    this.insetBottom = bottom;
    this.resize();
  }

  /** The share of the stage's height that no note covers. */
  get freeHeight(): number {
    return Math.max(0.5, 1 - this.insetBottom / this.height);
  }

  /** Width over height of the part of the stage that no panel covers. */
  get freeAspect(): number {
    return Math.max(0.3, (this.width - this.insetRight) / this.height);
  }

  resize(): void {
    const old = this.freeAspect;
    const w = (this.width = this.container.clientWidth || 1);
    const h = (this.height = this.container.clientHeight || 1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (this.insetRight > 0 || this.insetBottom > 0) this.camera.setViewOffset(w, h, this.insetRight / 2, this.insetBottom / 2, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio();
    setLineResolution(w * pr, h * pr);
    // small changes (a phone's address bar) should not undo the visitor's own view
    if (Math.abs(this.freeAspect / old - 1) > 0.08) this.onResize?.();
  }

  /** Eased camera flight around the target; instant when the user prefers reduced motion. */
  flyTo(position: THREE.Vector3, target: THREE.Vector3, duration = 1.8): void {
    if (prefersReducedMotion() || duration <= 0) {
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.flight = null;
      return;
    }
    this.flight = { fromPos: this.camera.position.clone(), fromTarget: this.controls.target.clone(), toPos: position.clone(), toTarget: target.clone(), start: performance.now(), duration: duration * 1000 };
  }

  render(): void {
    const f = this.flight;
    if (f) {
      const a = Math.min(1, (performance.now() - f.start) / f.duration);
      const e = a < 0.5 ? 4 * a * a * a : 1 - (-2 * a + 2) ** 3 / 2;
      this.controls.target.lerpVectors(f.fromTarget, f.toTarget, e);
      // swing around Saturn's axis instead of cutting through the planet
      sphA.setFromVector3(f.fromPos);
      sphB.setFromVector3(f.toPos);
      let dth = sphB.theta - sphA.theta;
      dth -= 2 * Math.PI * Math.round(dth / (2 * Math.PI));
      sphA.radius += (sphB.radius - sphA.radius) * e;
      sphA.phi += (sphB.phi - sphA.phi) * e;
      sphA.theta += dth * e;
      this.camera.position.setFromSpherical(sphA);
      if (a >= 1) this.flight = null;
    }
    this.controls.update();
    this.saturn.look(this.camera);
    this.renderer.render(this.scene, this.camera);
    this.labels.update(this.camera, this.width, this.height, this.insetRight, this.insetBottom);
  }
}

const ZERO = new THREE.Vector3();
const LEVEL = new THREE.Quaternion();
const sphA = new THREE.Spherical();
const sphB = new THREE.Spherical();

/** Decorative: a seeded random sky, denser along a tilted band. */
function makeStars(n: number): THREE.Points {
  let seed = 20040701;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const tilt = new THREE.Matrix4().makeRotationX(0.9).multiply(new THREE.Matrix4().makeRotationZ(-0.5));
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const th = rnd() * Math.PI * 2;
    const z = rnd() < 0.4 ? (rnd() + rnd() - 1) * 0.28 : rnd() * 2 - 1;
    const r = Math.sqrt(1 - z * z);
    v.set(r * Math.cos(th), z, r * Math.sin(th)).applyMatrix4(tilt).multiplyScalar(9000);
    pos.set([v.x, v.y, v.z], i * 3);
    const m = rnd() ** 4;
    size[i] = 1 + 2.4 * m;
    const t = rnd();
    const c = t < 0.35 ? [1, 0.92, 0.84] : t < 0.75 ? [1, 0.98, 0.95] : [0.88, 0.93, 1];
    const b = 0.16 + 0.6 * m;
    col.set([c[0]! * b, c[1]! * b, c[2]! * b], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const pr = Math.min(window.devicePixelRatio, 2);
  const pts = new THREE.Points(
    g,
    new THREE.ShaderMaterial({
      vertexShader: `attribute float size; varying vec3 vC; void main(){ vC = color; gl_PointSize = size * ${pr.toFixed(2)}; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 vC; void main(){ float a = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(vC * a, a); }`,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  pts.frustumCulled = false;
  pts.renderOrder = -10;
  pts.onBeforeRender = (_r, _s, cam) => pts.position.copy(cam.position);
  return pts;
}
