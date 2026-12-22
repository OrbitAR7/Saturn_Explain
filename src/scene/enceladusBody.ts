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

/** Where the map's own brightness averages out, 0 to 1. */
const MEAN = 0.475;

const FS = /* glsl */ `
varying vec3 vO;
varying vec3 vN;
varying vec3 vW;
uniform vec3 sun;
uniform vec3 saturn;
uniform sampler2D map;
uniform float shown;
void main() {
  vec3 o = normalize(vO);
  // The map runs east from the side facing Saturn (-x), with north at the top.
  // Two versions of the longitude jump in different places; use the one that is smooth here.
  float a = atan(o.z, -o.x) / 6.2831853;
  float b = fract(a);
  float u = fwidth(a) <= fwidth(b) ? a : b;
  float detail = shown * (texture2D(map, vec2(u, 0.5 - asin(clamp(o.y, -1.0, 1.0)) / 3.1415927)).r / ${MEAN.toFixed(3)} - 1.0);
  vec3 N = normalize(vN);
  vec3 V = normalize(cameraPosition - vW);
  float mu0 = max(dot(N, sun), 0.0);
  float mu = max(dot(N, V), 0.05);
  // airless ground sends light back the way it came: flatter than a matt ball, no dark edge
  float lit = 0.78 * mu0 + 0.36 * mu0 / (mu0 + mu);
  // slopes show more where the Sun is low
  float relief = 1.0 + 0.3 * min(sqrt(1.0 - mu0 * mu0) / max(mu0, 0.05), 3.0);
  lit *= exp(relief * detail);
  vec3 back = vec3(0.050, 0.045, 0.036) * max(0.0, 0.35 + 0.65 * dot(N, saturn)) * (1.0 + detail);
  gl_FragColor = vec4(vec3(0.80, 0.80, 0.785) * (0.70 * lit + back), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const shown = { value: 0 };
let map: THREE.Texture | null = null;

/** Cassini's map, loaded once. Until it arrives the moon is a plain ball. */
function loadMap(): THREE.Texture {
  if (map) return map;
  map = new THREE.TextureLoader().load(new URL('../assets/enceladus.webp', import.meta.url).href, () => (shown.value = 1));
  map.flipY = false;
  map.wrapS = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return map;
}

/** Enceladus as a sphere of the given radius, with Saturn towards -x and north up. */
export function makeEnceladus(radius: number): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const uniforms = { sun: { value: SUN.clone() }, saturn: { value: new THREE.Vector3(-1, 0, 0) }, map: { value: loadMap() }, shown };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 128, 96), new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader: FS }));
  // Saturn is always on the same side of the moon
  mesh.onBeforeRender = () => uniforms.saturn.value.set(-1, 0, 0).transformDirection(mesh.matrixWorld);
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
