import * as THREE from 'three';
import { RINGS, SATURN } from '../physics/saturn';

/** Scene units: 1 unit = 1,000 km, y along Saturn's pole. */
export const KM = 1e-3;

/** Direction to the Sun. Illustrative: 19 degrees above the rings (the real angle swings between +27 and -27). */
export const SUN = new THREE.Vector3(-0.72, 0.335, 0.62).normalize();

const R_IN = 66000;
const R_OUT = 141200;
const RING_N = 4096;

function noise1(seed: number): (x: number) => number {
  const h = (i: number) => {
    const s = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  return (x) => {
    const i = Math.floor(x);
    const f = x - i;
    const u = f * f * (3 - 2 * f);
    return h(i) * (1 - u) + h(i + 1) * u;
  };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const step = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Optical depth and colour against radius. The edges, gaps and typical depths are the
 * measured ones (NSSDC); the fine ringlets are seeded noise.
 */
function ringProfile(): THREE.DataTexture {
  const n1 = noise1(1);
  const n2 = noise1(2);
  const n3 = noise1(3);
  const data = new Uint8Array(RING_N * 4);
  for (let i = 0; i < RING_N; i++) {
    const r = R_IN + ((i + 0.5) / RING_N) * (R_OUT - R_IN);
    const fine = 0.5 * n1(r / 95) + 0.3 * n2(r / 260) + 0.2 * n3(r / 38);
    const broad = 0.6 * n2(r / 1900 + 7) + 0.4 * n1(r / 620 + 3);
    let tau = 0;
    let c = [0.7, 0.62, 0.52];
    if (r < RINGS.cIn) {
      tau = 0.012 * step(RINGS.dIn, RINGS.cIn, r);
      c = [0.5, 0.47, 0.44];
    } else if (r < RINGS.bIn) {
      const f = (r - RINGS.cIn) / (RINGS.bIn - RINGS.cIn);
      tau = lerp(0.06, 0.16, f) + 0.09 * fine * fine;
      // plateaus
      if (n2(r / 700 + 40) > 0.72) tau += 0.2;
      const m = lerp(0.34, 0.52, f);
      c = [m * 1.04, m * 0.95, m * 0.84];
    } else if (r < RINGS.bOut) {
      const f = (r - RINGS.bIn) / (RINGS.bOut - RINGS.bIn);
      tau = lerp(0.75, 1.9, step(0.1, 0.45, f)) + 1.1 * (fine - 0.5) + 0.7 * (broad - 0.5);
      tau = Math.max(0.45, tau);
      const m = 0.56 + 0.4 * broad + 0.24 * (fine - 0.5);
      c = [m, m * lerp(0.84, 0.9, f), m * lerp(0.64, 0.76, f)];
    } else if (r < RINGS.aIn) {
      tau = 0.05 + 0.08 * fine;
      if (r < RINGS.bOut + 350) tau = 0.004; // Huygens gap
      if (n1(r / 420 + 11) > 0.8) tau *= 0.2;
      c = [0.52, 0.48, 0.43];
    } else if (r < RINGS.aOut) {
      const f = (r - RINGS.aIn) / (RINGS.aOut - RINGS.aIn);
      tau = lerp(0.85, 0.5, step(0, 0.35, f)) + 0.22 * (fine - 0.5) + 0.1 * (broad - 0.5);
      const m = 0.68 + 0.1 * broad + 0.08 * (fine - 0.5);
      c = [m, m * 0.91, m * 0.81];
      if (Math.abs(r - RINGS.encke) < 163) tau = 0; // 325 km wide
      if (Math.abs(r - RINGS.keeler) < 21) tau = 0.1;
    }
    // the ice is only faintly tinted
    const grey = 0.34 * c[0]! + 0.5 * c[1]! + 0.16 * c[2]!;
    c = c.map((v) => lerp(v, grey, 0.35));
    data[4 * i] = 255 * Math.min(1, c[0]!);
    data[4 * i + 1] = 255 * Math.min(1, c[1]!);
    data[4 * i + 2] = 255 * Math.min(1, c[2]!);
    data[4 * i + 3] = 255 * Math.min(1, Math.sqrt(Math.max(0, tau) / 3));
  }
  const t = new THREE.DataTexture(data, RING_N, 1, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 16;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Cloud bands against latitude: pale butterscotch with little contrast, as in natural colour, greyer towards the poles. */
function bandTexture(): THREE.DataTexture {
  const stops: [number, number, number, number][] = [
    // sin(latitude), r, g, b
    [-1, 0.6, 0.6, 0.57],
    [-0.9, 0.66, 0.64, 0.58],
    [-0.76, 0.73, 0.69, 0.59],
    [-0.6, 0.79, 0.73, 0.6],
    [-0.48, 0.75, 0.68, 0.55],
    [-0.35, 0.82, 0.75, 0.6],
    [-0.23, 0.79, 0.7, 0.55],
    [-0.12, 0.87, 0.79, 0.63],
    [0, 0.9, 0.83, 0.68],
    [0.11, 0.87, 0.79, 0.62],
    [0.22, 0.78, 0.69, 0.53],
    [0.33, 0.82, 0.74, 0.59],
    [0.47, 0.74, 0.67, 0.54],
    [0.61, 0.77, 0.71, 0.58],
    [0.76, 0.69, 0.66, 0.56],
    [0.9, 0.61, 0.61, 0.55],
    [0.97, 0.54, 0.56, 0.53],
    [1, 0.49, 0.52, 0.51],
  ];
  const n = 1024;
  const a = noise1(21);
  const b = noise1(22);
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const s = -1 + (2 * (i + 0.5)) / n;
    let k = 0;
    while (k < stops.length - 2 && s > stops[k + 1]![0]) k++;
    const p = stops[k]!;
    const q = stops[k + 1]!;
    const f = step(p[0], q[0], s);
    const w = 1 + 0.06 * (a(s * 26 + 60) - 0.5) + 0.022 * (b(s * 90 + 200) - 0.5);
    for (let c = 0; c < 3; c++) data[4 * i + c] = 255 * Math.min(1, lerp(p[c + 1]!, q[c + 1]!, f) * w);
    data[4 * i + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, 1, THREE.RGBAFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

const COMMON = /* glsl */ `
uniform vec3 sun;
uniform vec3 eye;
uniform sampler2D ringMap;
const float RIN = ${(R_IN * KM).toFixed(4)};
const float ROUT = ${(R_OUT * KM).toFixed(4)};
const vec3 AX = vec3(${(SATURN.rEq * KM).toFixed(4)}, ${(SATURN.rPol * KM).toFixed(4)}, ${(SATURN.rEq * KM).toFixed(4)});
float ringTau(float r) {
  if (r < RIN || r > ROUT) return 0.0;
  float a = texture2D(ringMap, vec2((r - RIN) / (ROUT - RIN), 0.5)).a;
  return 3.0 * a * a;
}`;

const BODY_VS = /* glsl */ `
uniform vec3 eye;
varying vec3 vP;
varying vec3 vN;
varying vec3 vV;
varying vec3 vO;
void main() {
  // everything is worked out in Saturn's own axes, so the planet can be moved, tilted and scaled
  vP = position;
  vO = position;
  vN = normal;
  vV = eye - position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const BODY_FS = /* glsl */ `
varying vec3 vP;
varying vec3 vN;
varying vec3 vV;
varying vec3 vO;
uniform sampler2D bands;
${COMMON}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec3 n = normalize(vN);
  vec3 v = normalize(vV);
  float s = clamp(vO.y / AX.y, -1.0, 1.0);
  // the bands' edges wander a little; built on x and z so there is no seam
  vec2 q = normalize(vO.xz + 1e-6);
  float slow = vnoise(vec2(q.x * 2.0 + 5.0, q.y * 2.0 + s * 9.0)) - 0.5;
  float w = vnoise(vec2(q.x * 5.0 + q.y * 3.0, s * 34.0 + 0.8 * slow)) + 0.5 * vnoise(vec2(q.y * 13.0 - q.x * 6.0, s * 80.0 + slow)) - 0.75;
  vec3 col = texture2D(bands, vec2(0.5 + 0.5 * (s + 0.005 * w + 0.004 * slow), 0.5)).rgb;
  col *= 1.0 + 0.028 * w;
  // the film-like tone curve takes some colour away; put it back
  col = mix(vec3(dot(col, vec3(0.3, 0.55, 0.15))), col, 1.38);
  float mu0 = dot(n, sun);
  float mu = max(dot(n, v), 0.0);
  // a deep, hazy atmosphere: light fades softly into the night side
  float lit = smoothstep(-0.09, 0.3, mu0) * (0.1 + 0.9 * max(mu0, 0.0));
  // the rings' shadow; some light still reaches in through the haze, a little bluer
  float t = -vP.y / sun.y;
  float dark = 0.0;
  if (t > 0.0) dark = 1.0 - exp(-ringTau(length(vP.xz + sun.xz * t)) / abs(sun.y));
  lit *= 1.0 - 0.86 * dark;
  col = mix(col, col * vec3(0.84, 0.96, 1.14), 0.7 * dark);
  col *= lit * (0.5 + 0.5 * pow(mu, 0.5));
  col += vec3(0.80, 0.76, 0.66) * 0.07 * pow(1.0 - mu, 3.0) * smoothstep(-0.05, 0.5, mu0);
  // ringshine keeps the night side from going black
  col += vec3(0.010, 0.0095, 0.0085) * (1.0 - smoothstep(-0.2, 0.3, mu0)) * (0.3 + mu);
  gl_FragColor = vec4(col * 1.25, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RING_VS = /* glsl */ `
varying vec3 vP;
void main() {
  vP = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const RING_FS = /* glsl */ `
varying vec3 vP;
${COMMON}
void main() {
  float r = length(vP.xz);
  float u = (r - RIN) / (ROUT - RIN);
  vec4 s = texture2D(ringMap, vec2(clamp(u, 0.0, 1.0), 0.5));
  if (r < RIN || r > ROUT) discard;
  float tau = 3.0 * s.a * s.a;
  // the thin F ring
  // (kept at least a pixel or so wide, and fainter to match)
  float w = max(0.16, 0.9 * fwidth(r));
  float f = exp(-pow((r - ${(RINGS.f * KM).toFixed(4)}) / w, 2.0));
  tau += 0.10 * f * 0.16 / w;
  vec3 v = normalize(eye - vP);
  float mu = max(abs(v.y), 0.03);
  float mu0 = abs(sun.y);
  float alpha = 1.0 - exp(-tau / mu);
  bool same = v.y * sun.y > 0.0;
  // single scattering off the lit face, or through to the unlit one
  float lit = same
    ? (1.0 - exp(-tau * (1.0 / mu + 1.0 / mu0)))
    : 1.5 * tau * exp(-tau / mu0) + 0.05 * alpha;
  vec3 col = s.rgb;
  // Saturn's shadow: does the ray to the Sun meet the spheroid?
  vec3 p = vP / AX;
  vec3 d = sun / AX;
  float a = dot(d, d); float b = dot(p, d); float c = dot(p, p) - 1.0;
  float near2 = c - b * b / a;            // < 0 where the ray passes inside
  float shade = b < 0.0 ? smoothstep(-0.012, 0.012, near2) : 1.0;
  lit *= mix(0.025, 1.0, shade);
  // forward scattering brightens the rings a little towards the Sun
  float phase = 0.92 + 0.25 * pow(max(dot(-v, sun), 0.0), 3.0);
  col *= lit * phase * 1.15;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb, alpha);
}`;

/**
 * Saturn as an oblate spheroid with its rings, each casting its shadow on the other. `light`
 * must be called after the group is moved, turned or scaled, and `look` before each frame.
 */
export class SaturnBody extends THREE.Group {
  private readonly shared = { sun: { value: SUN.clone() }, eye: { value: new THREE.Vector3() }, ringMap: { value: ringProfile() } };

  constructor() {
    super();
    this.add(...saturnMeshes(this.shared));
  }

  light(sun = SUN): void {
    this.shared.sun.value.copy(sun).applyQuaternion(turn.copy(this.quaternion).invert());
  }

  look(camera: THREE.Camera): void {
    this.worldToLocal(this.shared.eye.value.copy(camera.position));
  }
}

const turn = new THREE.Quaternion();

function saturnMeshes(shared: Record<string, THREE.IUniform>): THREE.Mesh[] {
  const geo = new THREE.SphereGeometry(1, 192, 128);
  geo.scale(SATURN.rEq * KM, SATURN.rPol * KM, SATURN.rEq * KM);
  // normals of the spheroid, not of the sphere it was made from
  const p = geo.attributes.position!;
  const nrm = geo.attributes.normal!;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i) / SATURN.rEq ** 2, p.getY(i) / SATURN.rPol ** 2, p.getZ(i) / SATURN.rEq ** 2).normalize();
    nrm.setXYZ(i, v.x, v.y, v.z);
  }
  const body = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { ...shared, bands: { value: bandTexture() } }, vertexShader: BODY_VS, fragmentShader: BODY_FS }));
  body.name = 'saturn';
  const ringGeo = new THREE.RingGeometry(R_IN * KM, R_OUT * KM, 256, 1);
  ringGeo.rotateX(-Math.PI / 2);
  const rings = new THREE.Mesh(
    ringGeo,
    new THREE.ShaderMaterial({ uniforms: shared, vertexShader: RING_VS, fragmentShader: RING_FS, side: THREE.DoubleSide, transparent: true, depthWrite: false }),
  );
  rings.name = 'rings';
  rings.renderOrder = 1;
  return [body, rings];
}

/**
 * A small battered moon: a triaxial body with the measured radii (km), covered in seeded
 * bumps and craters. The relief is invented.
 */
export function makeMoon(radii: readonly number[], seed: number, tint: THREE.ColorRepresentation): THREE.Mesh {
  let s = seed;
  const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const dir = () => {
    const z = 2 * rnd() - 1;
    const t = 2 * Math.PI * rnd();
    const q = Math.sqrt(1 - z * z);
    return new THREE.Vector3(q * Math.cos(t), z, q * Math.sin(t));
  };
  const lumps = Array.from({ length: 22 }, () => ({ d: dir(), k: 0.8 + 2.4 * rnd(), a: 0.045 * (rnd() - 0.45), p: 6.28 * rnd() }));
  const craters = Array.from({ length: 210 }, () => ({ d: dir(), r: 0.045 + 0.4 * rnd() ** 7 })).map((c) => ({ ...c, cos: Math.cos(1.5 * c.r) }));
  const geo = new THREE.IcosahedronGeometry(1, 32);
  const pos = geo.attributes.position!;
  const col = new Float32Array(pos.count * 3);
  const base = new THREE.Color(0.62, 0.6, 0.57).lerp(new THREE.Color(tint), 0.16);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let h = 1;
    let shade = 1;
    for (const l of lumps) h += l.a * Math.sin(l.k * v.dot(l.d) * 2 + l.p);
    for (const c of craters) {
      const dot = v.dot(c.d);
      if (dot < c.cos) continue;
      const a = Math.acos(Math.min(1, dot)) / c.r;
      const bowl = a < 1 ? 0.15 * c.r * (a * a - 1) : 0;
      const rim = 0.035 * c.r * Math.exp(-(((a - 1) / 0.18) ** 2));
      h += bowl + rim;
      if (a < 1) shade *= 0.93 + 0.07 * a;
      else shade *= 1 + 0.06 * (1.5 - a);
    }
    pos.setXYZ(i, v.x * h, v.y * h, v.z * h);
    col.set([base.r * shade, base.g * shade, base.b * shade], 3 * i);
  }
  geo.scale(radii[0]! * KM, radii[2]! * KM, radii[1]! * KM);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // normals from the icosahedron's unshared triangles would be faceted; average them by position
  smoothNormals(geo);
  return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }));
}

function smoothNormals(geo: THREE.BufferGeometry): void {
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  const p = geo.attributes.position!;
  const n = geo.attributes.normal!;
  const sum = new Map<string, [number, number, number]>();
  const key = (i: number) => `${p.getX(i).toFixed(5)},${p.getY(i).toFixed(5)},${p.getZ(i).toFixed(5)}`;
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    const t = sum.get(k) ?? [0, 0, 0];
    t[0] += n.getX(i);
    t[1] += n.getY(i);
    t[2] += n.getZ(i);
    sum.set(k, t);
  }
  for (let i = 0; i < p.count; i++) {
    const t = sum.get(key(i))!;
    const l = Math.hypot(...t) || 1;
    n.setXYZ(i, t[0] / l, t[1] / l, t[2] / l);
  }
}
