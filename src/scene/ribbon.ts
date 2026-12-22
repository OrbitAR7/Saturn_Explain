import * as THREE from 'three';

const VS = /* glsl */ `
attribute vec4 tint;
attribute float across;
varying vec4 vT;
varying float vA;
void main() {
  vT = tint;
  vA = across;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FS = /* glsl */ `
varying vec4 vT;
varying float vA;
uniform float core;
void main() {
  float d = abs(vA);
  float a = vT.a * (exp(-5.0 * d * d) * 0.55 + core * smoothstep(0.34, 0.16, d));
  a *= smoothstep(1.0, 0.8, d);
  gl_FragColor = vec4(vT.rgb, min(a, 1.0));
  #include <colorspace_fragment>
}`;

/**
 * A soft glowing band lying in the ring plane, along points that can change every frame.
 * One strip of triangles, so nothing overlaps itself and the colour stays true.
 */
export class Ribbon {
  readonly object: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly pos: THREE.BufferAttribute;
  private readonly tint: THREE.BufferAttribute;
  private readonly geo = new THREE.BufferGeometry();

  constructor(private readonly capacity: number, core: number) {
    const across = new Float32Array(capacity * 2);
    const index = new Uint16Array((capacity - 1) * 6);
    for (let i = 0; i < capacity; i++) across.set([-1, 1], 2 * i);
    for (let i = 0; i < capacity - 1; i++) index.set([2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 2, 2 * i + 1, 2 * i + 3], 6 * i);
    this.pos = new THREE.BufferAttribute(new Float32Array(capacity * 6), 3).setUsage(THREE.DynamicDrawUsage);
    this.tint = new THREE.BufferAttribute(new Float32Array(capacity * 8), 4).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.pos);
    this.geo.setAttribute('tint', this.tint);
    this.geo.setAttribute('across', new THREE.BufferAttribute(across, 1));
    this.geo.setIndex(new THREE.BufferAttribute(index, 1));
    this.object = new THREE.Mesh(
      this.geo,
      new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { core: { value: core } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    );
    this.object.frustumCulled = false;
  }

  /** n points (xyz), with a half-width (scene units) and an opacity for each. */
  set(pts: ArrayLike<number>, n: number, color: THREE.Color, width: (i: number) => number, alpha: (i: number) => number): void {
    n = Math.min(n, this.capacity);
    const p = this.pos.array as Float32Array;
    const t = this.tint.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const a = 3 * Math.max(0, i - 1);
      const b = 3 * Math.min(n - 1, i + 1);
      let nx = pts[b + 2]! - pts[a + 2]!;
      let nz = -(pts[b]! - pts[a]!);
      const w = width(i) / (Math.hypot(nx, nz) || 1);
      nx *= w;
      nz *= w;
      const x = pts[3 * i]!;
      const y = pts[3 * i + 1]!;
      const z = pts[3 * i + 2]!;
      p.set([x - nx, y, z - nz, x + nx, y, z + nz], 6 * i);
      const o = alpha(i);
      t.set([color.r, color.g, color.b, o, color.r, color.g, color.b, o], 8 * i);
    }
    this.geo.setDrawRange(0, Math.max(0, n - 1) * 6);
    this.pos.needsUpdate = this.tint.needsUpdate = true;
  }

  dispose(): void {
    this.geo.dispose();
    this.object.material.dispose();
  }
}
