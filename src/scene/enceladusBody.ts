import * as THREE from 'three';
import { SUN } from './saturnBody';

const VS = /* glsl */ `
varying vec3 vO;
varying vec3 vN;
void main() {
  vO = position;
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
// craters: a bowl with a rim around scattered points
float craters(vec3 p, float s, float keep) {
  vec3 q = p * s; vec3 c = floor(q); float h = 0.0;
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) for (int k = -1; k <= 1; k++) {
    vec3 g = c + vec3(float(i), float(j), float(k)); vec3 r = hash3(g);
    if (r.x * 0.7 + r.y * 0.3 > keep) continue;
    float a = length(q - g - 0.2 - 0.6 * r) / (0.16 + 0.26 * r.z * r.z);
    h += a < 1.0 ? 0.5 * (a * a - 1.0) + 0.16 : 0.16 * exp(-14.0 * (a - 1.0) * (a - 1.0));
  }
  return h / s;
}
// thin grooves where a warped noise crosses its middle value
float cracks(vec3 p, float s, float w) {
  vec3 q = p * vec3(1.0, 0.3, 1.0) * s + 0.45 * vec3(noise(p * s * 0.7), noise(p * s * 0.7 + 9.0), noise(p * s * 0.7 + 21.0));
  float n = abs(noise(q) - 0.5);
  return smoothstep(w, 0.0, n);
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
float height(vec3 n) {
  // old cratered north, young smooth south
  float old = smoothstep(-0.35, 0.35, n.y + 0.35 * (noise(n * 2.3) - 0.5));
  float h = old * (craters(n, 4.0, 0.55) + craters(n + 3.0, 9.0, 0.6) + 0.8 * craters(n + 7.0, 20.0, 0.6));
  h -= 0.010 * cracks(n + 5.0, 3.0, 0.05) * (1.0 - 0.6 * old);
  h -= 0.006 * cracks(n + 11.0, 7.0, 0.07);
  h += 0.004 * noise(n * 40.0) + 0.012 * noise(n * 9.0);
  return h - 0.016 * stripes(n);
}
void main() {
  vec3 n = normalize(vO);
  // slope of the surface from three heights, along two directions on the sphere
  vec3 a = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0)));
  vec3 b = cross(n, a);
  float e = 0.003;
  float h0 = height(n);
  float ha = (height(normalize(n + e * a)) - h0) / e;
  float hb = (height(normalize(n + e * b)) - h0) / e;
  float blue = clamp(0.5 * cracks(n + 5.0, 3.0, 0.05) + 0.9 * stripes(n), 0.0, 1.0);
  gl_FragColor = vec4(normalize(n - 0.9 * (ha * a + hb * b)), blue);
}`;

/** The moon itself: the baked surface, lit by the Sun and faintly by Saturn. */
const LIT = /* glsl */ `
varying vec3 vO;
varying vec3 vN;
uniform vec3 sun;
uniform mat3 turn;
uniform vec3 saturn;
uniform samplerCube surface;
void main() {
  vec4 t = textureCube(surface, vO);
  vec3 bump = turn * normalize(t.xyz);
  vec3 N = normalize(vN);
  float mu0 = dot(N, sun);
  float lit = max(dot(bump, sun), 0.0) * smoothstep(-0.04, 0.10, mu0);
  vec3 col = mix(vec3(0.83, 0.86, 0.89), vec3(0.36, 0.60, 0.74), t.a);
  vec3 back = vec3(0.085, 0.066, 0.042) * max(0.0, 0.35 + 0.65 * dot(bump, saturn));
  gl_FragColor = vec4(col * (1.0 * lit + back), 1.0);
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
          float a = s * 0.34 * exp(-3.2 * d) * smoothstep(0.0, 0.05, d) * smoothstep(0.5, 0.2, abs(x)) * smoothstep(1.0, 0.7, d);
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
