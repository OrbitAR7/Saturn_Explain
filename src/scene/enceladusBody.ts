import * as THREE from 'three';
import { SUN } from './saturnBody';

const VS = /* glsl */ `
varying vec3 vO;
varying vec3 vN;
varying vec3 vW;
void main() {
  vO = position;
  vW = (modelMatrix * vec4(position, 1.0)).xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/** Surface shape and ice colour, worked out per direction: normal in rgb, blue ice in alpha. */
const BAKE = /* glsl */ `
varying vec3 vO;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
vec3 hash3(vec3 p) { return vec3(hash(p), hash(p + 19.7), hash(p + 41.3)); }
float noise(vec3 p) {
  vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5; float h = 0.0; for (int i = 0; i < 6; i++) { h += a * noise(p); p = p * 2.07 + 11.3; a *= 0.5; } return h; }
// craters around scattered points: most are old and nearly filled in, a few are fresh
float craters(vec3 p, float s, float keep) {
  p += 0.10 / s * vec3(noise(p * s * 2.0), noise(p * s * 2.0 + 7.0), noise(p * s * 2.0 + 13.0));
  vec3 q = p * s; vec3 c = floor(q); float h = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
    vec3 g = c + vec3(float(i), float(j), float(k)); vec3 r = hash3(g);
    if (r.x > keep) continue;
    float size = 0.10 + 0.34 * r.z * r.z * r.z;
    float a = length(q - g - 0.2 - 0.6 * r.yzx) / size;
    if (a > 1.8) continue;
    float fresh = 0.15 + 0.85 * pow(fract(r.y * 7.3), 3.0);
    float bowl = a < 1.0 ? a * a * (2.0 - a * a) - 1.0 : 0.0;
    float rim = exp(-(a - 1.0) * (a - 1.0) * (a < 1.0 ? 60.0 : 9.0));
    h += size * fresh * (0.30 * bowl + 0.055 * rim);
  }
  return h / s;
}
// one long fracture along a great or small circle, fading out at both ends
float fault(vec3 n, vec3 wander, vec3 r1, vec3 r2, float width) {
  vec3 axis = normalize(r1 - 0.5);
  float d = dot(n + wander, axis) - 0.8 * (r2.x - 0.5);
  vec3 mid = normalize(r2 - 0.5);
  float reach = smoothstep(0.1 + 0.5 * r1.z, 0.75 + 0.2 * r1.z, dot(n, mid) + 0.35);
  float w = width * (0.5 + 1.2 * r2.z);
  float x = d / w;
  return reach * (exp(-x * x) - 0.28 * exp(-pow(abs(x) - 2.0, 2.0)));
}
float faults(vec3 n) {
  vec3 wander = 0.05 * (vec3(noise(n * 3.0), noise(n * 3.0 + 9.0), noise(n * 3.0 + 21.0)) - 0.5) + 0.012 * (vec3(noise(n * 13.0), noise(n * 13.0 + 5.0), noise(n * 13.0 + 17.0)) - 0.5);
  float h = 0.0;
  for (int k = 0; k < 34; k++) { vec3 g = vec3(float(k), 3.0, 8.0); h += fault(n, wander, hash3(g), hash3(g + 50.0), k < 9 ? 0.009 : 0.004) * (k < 9 ? 1.0 : 0.5); }
  return h;
}
// the four long fissures at the south pole
float stripes(vec3 n) {
  if (n.y > -0.75) return 0.0;
  vec2 p = n.xz; p = mat2(0.8, 0.6, -0.6, 0.8) * p;
  p.x += 0.05 * sin(p.y * 9.0) + 0.05 * (noise(n * 8.0) - 0.5);
  float d = abs(fract(p.x / 0.17 + 0.5) - 0.5) * 0.17;
  float inside = smoothstep(0.42, 0.34, abs(p.x)) * smoothstep(0.42, 0.3, abs(p.y));
  return smoothstep(0.022, 0.0, d) * inside;
}
// bands of close, parallel wrinkles on the young plains
float wrinkles(vec3 n) {
  vec3 q = n + 0.09 * (vec3(fbm(n * 2.5), fbm(n * 2.5 + 4.0), fbm(n * 2.5 + 8.0)) - 0.5);
  float a = noise(vec3(dot(q, vec3(0.55, 0.2, -0.8)) * 62.0, dot(q, vec3(0.2, 1.0, 0.3)) * 5.0, 1.0));
  float b = noise(vec3(dot(q, vec3(0.9, 0.15, 0.4)) * 54.0, dot(q, vec3(-0.1, 1.0, 0.2)) * 5.0, 6.0));
  return mix(a, b, smoothstep(0.42, 0.58, noise(n * 1.9 + 3.0)));
}
float old(vec3 n) { return smoothstep(0.38, 0.62, 0.5 + 0.42 * n.y + 0.55 * (fbm(n * 1.7 + 2.0) - 0.5)); }
float height(vec3 n) {
  // cratered north, young wrinkled south
  float o = old(n);
  float h = mix(0.12, 1.0, o) * (craters(n, 3.0, 0.5) + craters(n + 3.0, 6.0, 0.6) + craters(n + 7.0, 13.0, 0.65) + craters(n + 12.0, 27.0, 0.7) + craters(n + 17.0, 55.0, 0.7));
  h += (1.0 - 0.85 * o) * 0.0045 * wrinkles(n);
  h -= 0.0036 * faults(n) * (1.0 - 0.45 * o);
  h += 0.016 * (fbm(n * 3.0) - 0.5) + 0.0035 * (fbm(n * 26.0) - 0.5);
  return h - 0.010 * stripes(n);
}
void main() {
  vec3 n = normalize(vO);
  // slope of the surface from three heights, along two directions on the sphere
  vec3 a = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0)));
  vec3 b = cross(n, a);
  float e = 0.0016;
  float h0 = height(n);
  float ha = (height(normalize(n + e * a)) - h0) / e;
  float hb = (height(normalize(n + e * b)) - h0) / e;
  float blue = clamp(0.35 * max(faults(n), 0.0) + 0.7 * stripes(n) + 0.5 * (fbm(n * 2.2 + 30.0) - 0.45), 0.0, 1.0);
  gl_FragColor = vec4(normalize(n - 2.3 * (ha * a + hb * b)), blue);
}`;

/** The moon itself: the baked surface, lit by the Sun and faintly by Saturn. */
const LIT = /* glsl */ `
varying vec3 vO;
varying vec3 vN;
varying vec3 vW;
uniform vec3 sun;
uniform mat3 turn;
uniform vec3 saturn;
uniform samplerCube surface;
void main() {
  vec4 t = textureCube(surface, vO);
  vec3 bump = turn * normalize(t.xyz);
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float mu0 = max(dot(bump, sun), 0.0);
  float mu = max(dot(bump, V), 0.05);
  // airless ground sends light back the way it came: flatter than a matt ball, no dark edge
  float lit = (0.78 * mu0 + 0.36 * mu0 / (mu0 + mu)) * smoothstep(-0.03, 0.08, dot(N, sun));
  vec3 col = mix(vec3(0.80, 0.80, 0.785), vec3(0.50, 0.60, 0.66), t.a);
  vec3 back = vec3(0.050, 0.045, 0.036) * max(0.0, 0.35 + 0.65 * dot(bump, saturn));
  gl_FragColor = vec4(col * (0.70 * lit + back), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

let baked: THREE.WebGLCubeRenderTarget | null = null;

/** Draws the surface once into the six sides of a cube; it is far too slow to work out every frame. */
function bake(renderer: THREE.WebGLRenderer): THREE.CubeTexture {
  if (baked) return baked.texture;
  baked = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: BAKE, side: THREE.DoubleSide, toneMapped: false });
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), mat);
  const scene = new THREE.Scene();
  scene.add(shell);
  const cube = new THREE.CubeCamera(0.1, 10, baked);
  cube.update(renderer, scene);
  mat.dispose();
  shell.geometry.dispose();
  return baked.texture;
}

/**
 * Enceladus as a sphere of the given radius. The cratered north, the smooth south and the four
 * fissures at the south pole are the real moon's broad features; the details are invented.
 */
export function makeEnceladus(radius: number, renderer: THREE.WebGLRenderer): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const uniforms = { sun: { value: SUN.clone() }, saturn: { value: new THREE.Vector3(1, 0, 0) }, turn: { value: new THREE.Matrix3() }, surface: { value: bake(renderer) } };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 128, 96), new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: LIT }));
  mesh.onBeforeRender = () => {
    uniforms.turn.value.setFromMatrix4(mesh.matrixWorld);
    // Saturn is always on the same side of the moon
    uniforms.saturn.value.set(-1, 0, 0).applyMatrix3(uniforms.turn.value);
  };
  return mesh;
}

/** The jets of water ice from the south pole: faint streaks that always face the viewer. */
export function makePlume(radius: number): THREE.Mesh {
  const g = new THREE.PlaneGeometry(1.5 * radius, 1.3 * radius);
  g.translate(0, -1.62 * radius, 0);
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      vertexShader: 'varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vU;
        void main(){
          float d = 1.0 - vU.y; float x = vU.x - 0.5; float s = 0.0;
          for (int i = 0; i < 6; i++) { float k = float(i) - 2.5; float c = k * (0.035 + 0.09 * d); float w = 0.010 + 0.085 * d; s += exp(-pow((x - c) / w, 2.0)) * (0.7 + 0.3 * sin(float(i) * 2.4)); }
          float a = s * 0.26 * exp(-3.2 * d) * smoothstep(0.0, 0.05, d) * smoothstep(0.5, 0.2, abs(x)) * smoothstep(1.0, 0.7, d);
          gl_FragColor = vec4(vec3(0.75, 0.88, 1.0) * a, a);
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  m.onBeforeRender = (_r, _s, cam) => {
    m.rotation.y = Math.atan2(cam.position.x, cam.position.z);
    m.updateMatrixWorld();
  };
  m.renderOrder = 2;
  return m;
}
