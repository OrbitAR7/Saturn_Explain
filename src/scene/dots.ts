import * as THREE from 'three';
import { RINGS, SATURN } from '../physics/saturn';
import { KM, SUN } from './saturnBody';

const FS = /* glsl */ `
varying vec4 vC;
void main() {
  float a = vC.a * smoothstep(0.5, 0.38, length(gl_PointCoord - 0.5));
  if (a < 0.01) discard;
  gl_FragColor = vec4(vC.rgb, a);
  #include <colorspace_fragment>
}`;

const pixels = () => Math.min(window.devicePixelRatio, 2);

/** Plain round dots of one size on the screen. */
export class Dots {
  readonly object: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly pos: THREE.BufferAttribute;

  constructor(capacity: number, color: THREE.ColorRepresentation, size: number) {
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(3 * capacity), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    this.object = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { color: { value: new THREE.Color(color) }, size: { value: size * pixels() } },
        vertexShader: 'uniform vec3 color; uniform float size; varying vec4 vC; void main(){ vC = vec4(color, 1.0); gl_PointSize = size; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: FS,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.object.frustumCulled = false;
    this.object.renderOrder = 4;
  }

  set(pts: ArrayLike<number>, n: number): void {
    const a = this.pos.array as Float32Array;
    for (let i = 0; i < 3 * n; i++) a[i] = pts[i]!;
    this.pos.needsUpdate = true;
    this.object.geometry.setDrawRange(0, n);
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}

/** Pieces of ring ice, each going round on its own orbit at the speed its distance asks for. */
export class RingIce {
  readonly object: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(n: number) {
    let seed = 7;
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const g = new THREE.BufferGeometry();
    const at = new Float32Array(4 * n);
    for (let i = 0; i < n; i++) {
      // in the two bright rings, none in the gap between them
      let r = 0;
      while (r === 0 || (r > RINGS.bOut && r < RINGS.aIn)) r = Math.sqrt(RINGS.bIn ** 2 + rnd() * (RINGS.aOut ** 2 - RINGS.bIn ** 2));
      // turns a day, from the distance
      const rate = Math.sqrt(SATURN.gm / r ** 3) * 86400;
      at.set([r * KM, 2 * Math.PI * rnd(), rate, rnd()], 4 * i);
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * n), 3));
    g.setAttribute('at', new THREE.BufferAttribute(at, 4));
    this.object = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { day: { value: 0 }, sun: { value: SUN }, px: { value: pixels() } },
        vertexShader: /* glsl */ `
          attribute vec4 at;
          uniform float day; uniform vec3 sun; uniform float px;
          varying vec4 vC;
          void main() {
            float th = at.y + at.z * day;
            vec3 p = vec3(at.x * cos(th), 0.0, -at.x * sin(th));
            // in Saturn's shadow?
            vec3 ax = vec3(${(SATURN.rEq * KM).toFixed(3)}, ${(SATURN.rPol * KM).toFixed(3)}, ${(SATURN.rEq * KM).toFixed(3)});
            vec3 q = p / ax; vec3 d = sun / ax;
            float b = dot(q, d);
            float near2 = dot(q, q) - 1.0 - b * b / dot(d, d);
            float lit = b < 0.0 ? smoothstep(-0.012, 0.012, near2) : 1.0;
            // pale and dark pieces, so that they show against the ring
            vec3 c = at.w < 0.5 ? vec3(0.09, 0.08, 0.07) : vec3(0.86, 0.82, 0.75);
            vC = vec4(c, (at.w < 0.5 ? 0.5 : 0.6) * lit);
            gl_PointSize = px * (1.3 + 1.1 * fract(at.w * 17.0));
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: FS,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.object.frustumCulled = false;
    this.object.renderOrder = 2;
  }

  set day(d: number) {
    this.object.material.uniforms.day!.value = d;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
