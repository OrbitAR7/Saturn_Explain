import * as THREE from 'three';
import { SUN } from './saturnBody';

const NOISE = /* glsl */ `
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 hash3(vec3 p) { return vec3(hash(p), hash(p + 19.7), hash(p + 41.3)); }
float noise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5; float h = 0.0; for (int i = 0; i < 6; i++) { h += a * noise(p); p = p * 2.07 + 11.3; a *= 0.5; } return h; }
// deep cups pressed close together, like a sponge: depth in x, dark floor in y
vec2 pits(vec3 p, float s) {
  p += 0.22 / s * (vec3(noise(p * s * 1.7), noise(p * s * 1.7 + 7.0), noise(p * s * 1.7 + 13.0)) - 0.5);
  vec3 q = p * s; vec3 c = floor(q); vec2 h = vec2(0.0);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
    vec3 g = c + vec3(float(i), float(j), float(k)); vec3 r = hash3(g);
    float size = 0.42 + 0.34 * r.y;
    float a = length(q - g - 0.15 - 0.7 * r.zxy) / size;
    if (a > 1.0) continue;
    // steep under the rim, rounded at the bottom
    float cup = 1.0 - smoothstep(0.25, 1.0, a);
    h.x = max(h.x, size * cup * (0.45 + 0.55 * r.z));
    h.y = max(h.y, (1.0 - smoothstep(0.22, 0.75, a)) * (0.4 + 0.6 * fract(r.x * 5.7)));
  }
  return h;
}
// the big bite on one side, 120 km across on the real moon
float bite(vec3 n) { float d = distance(n, normalize(vec3(0.25, 0.80, 0.55))); return 1.0 - smoothstep(0.25, 0.72, d); }
float height(vec3 n) {
  return 0.16 * (fbm(n * 1.9) - 0.5) - 0.15 * bite(n) - 0.10 * pits(n, 3.2).x;
}`;

const BAKE = /* glsl */ `
varying vec3 vO;
${NOISE}
float fine(vec3 n) { return height(n) - 0.062 * pits(n + 3.0, 6.5).x - 0.030 * pits(n + 8.0, 13.0).x - 0.008 * pits(n + 15.0, 27.0).x + 0.005 * (fbm(n * 22.0) - 0.5); }
void main() {
  vec3 n = normalize(vO);
  vec3 a = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0)));
  vec3 b = cross(n, a);
  float e = 0.0022;
  float h0 = fine(n);
  float ha = (fine(normalize(n + e * a)) - h0) / e;
  float hb = (fine(normalize(n + e * b)) - h0) / e;
  float dark = clamp(max(0.45 * pits(n, 3.2).y, max(0.62 * pits(n + 3.0, 6.5).y, 0.6 * pits(n + 8.0, 13.0).y)) + 0.35 * bite(n) + 0.5 * (fbm(n * 3.0 + 9.0) - 0.5), 0.0, 1.0);
  gl_FragColor = vec4(normalize(n - 1.7 * (ha * a + hb * b)), dark);
}`;

const BAKE_VS = 'varying vec3 vO; void main(){ vO = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

const VS = /* glsl */ `
varying vec3 vO;
varying vec3 vN;
varying vec3 vW;
uniform vec3 axes;
${NOISE}
void main() {
  vec3 n = normalize(position);
  vO = n;
  // the true ellipsoid, then bumps of our own
  vec3 p = n * axes * (1.0 + height(n));
  vN = n;
  vW = (modelMatrix * vec4(p, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const FS = /* glsl */ `
varying vec3 vO;
varying vec3 vN;
varying vec3 vW;
uniform vec3 sun;
uniform mat3 turn;
uniform vec3 axes;
uniform vec3 tint;
uniform samplerCube surface;
void main() {
  vec4 t = textureCube(surface, vO);
  // a sphere's normals become an ellipsoid's when divided by the axes
  vec3 N = turn * normalize(t.xyz * axes.x / axes);
  vec3 S = turn * normalize(vN * axes.x / axes);
  vec3 V = normalize(cameraPosition - vW);
  float mu0 = max(dot(N, sun), 0.0);
  float mu = max(dot(N, V), 0.05);
  // dusty, airless ground: no dark edge, a sharp night line
  float lit = (0.85 * mu0 + 0.3 * mu0 / (mu0 + mu)) * smoothstep(-0.05, 0.12, dot(S, sun));
  vec3 col = mix(vec3(0.47, 0.385, 0.30), vec3(0.085, 0.06, 0.045), t.a) * tint;
  gl_FragColor = vec4(col * (0.80 * lit + 0.012), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

let baked: THREE.WebGLCubeRenderTarget | null = null;

function bake(renderer: THREE.WebGLRenderer): THREE.CubeTexture {
  if (baked) return baked.texture;
  baked = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const mat = new THREE.ShaderMaterial({ vertexShader: BAKE_VS, fragmentShader: BAKE, side: THREE.DoubleSide, toneMapped: false });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), mat);
  const scene = new THREE.Scene();
  scene.add(shell);
  new THREE.CubeCamera(0.1, 10, baked).update(renderer, scene);
  mat.dispose();
  shell.geometry.dispose();
  return baked.texture;
}

/**
 * Hyperion: an ellipsoid with the real moon's three half-lengths (long axis x, middle y, short z),
 * with invented pits and bumps in the style of the real, sponge-like surface.
 */
export function makeHyperion(axes: THREE.Vector3, renderer: THREE.WebGLRenderer, tint = '#ffffff'): THREE.Mesh {
  const uniforms = { sun: { value: SUN.clone() }, turn: { value: new THREE.Matrix3() }, axes: { value: axes }, tint: { value: new THREE.Color(tint) }, surface: { value: bake(renderer) } };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 120), new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: FS }));
  mesh.frustumCulled = false;
  mesh.onBeforeRender = () => {
    uniforms.turn.value.setFromMatrix4(mesh.matrixWorld);
  };
  return mesh;
}
