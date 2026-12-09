// Graphics helpers for the battle maps, built for speed:
// - chunked instancing, so trees/rocks/grass off-screen (or outside the shadow box) aren't drawn at all
// - wind sway and water shimmer done in the GPU's vertex/fragment shaders (no per-frame CPU work)
// - a daylight reflection map built once per map
import * as THREE from 'three';

/** One clock for every wind / water shader (updated once a frame). */
export const gfxTime = { value: 0 };

/**
 * Add instances split into square map tiles. Each tile is its own InstancedMesh with a tight bounding
 * sphere, so the camera (and the sun's shadow camera) skip every tile they can't see.
 */
export function addChunked(scene: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[], opts: { chunk?: number; cast?: boolean; receive?: boolean } = {}) {
  const size = opts.chunk ?? 100;
  const tiles = new Map<string, THREE.Matrix4[]>();
  const p = new THREE.Vector3();
  for (const m of list) {
    p.setFromMatrixPosition(m);
    const key = `${Math.floor(p.x / size)},${Math.floor(p.z / size)}`;
    let t = tiles.get(key);
    if (!t) tiles.set(key, (t = []));
    t.push(m);
  }
  const out: THREE.InstancedMesh[] = [];
  for (const t of tiles.values()) {
    const im = new THREE.InstancedMesh(geo, mat, t.length);
    t.forEach((m, i) => im.setMatrixAt(i, m));
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = opts.cast ?? true;
    im.receiveShadow = opts.receive ?? true;
    im.computeBoundingSphere();
    scene.add(im);
    out.push(im);
  }
  return out;
}

/**
 * Wind: tree crowns and grass sway a little, each one out of step with its neighbours.
 * `strength` is metres of sway at 1 m above the instance's base.
 */
export function addWind(mat: THREE.Material, strength: number, speed = 1.3) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, r) => {
    prev?.call(mat, shader, r);
    shader.uniforms.uWindT = gfxTime;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uWindT;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        vec3 wIp = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
      #else
        vec3 wIp = vec3(0.0);
      #endif
      float wPh = wIp.x * 0.071 + wIp.z * 0.053;
      float wH = max(position.y, 0.0);
      transformed.x += (sin(uWindT * ${speed.toFixed(2)} + wPh) + 0.4 * sin(uWindT * ${(speed * 2.7).toFixed(2)} + wPh * 1.7)) * ${strength.toFixed(3)} * wH;
      transformed.z += cos(uWindT * ${(speed * 0.8).toFixed(2)} + wPh * 1.3) * ${(strength * 0.6).toFixed(3)} * wH;`,
    );
  };
  mat.customProgramCacheKey = () => `wind${strength}:${speed}`;
}

/** Water: moving ripples catch the light (a few sine waves bent into the surface normal). */
export function addRipples(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWaterT = gfxTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uWaterT;\nvarying vec3 vWPos;')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec2 wq = vWPos.xz;
        vec3 rip = vec3(
          sin(wq.x * 0.31 + uWaterT * 1.3) * 0.5 + sin(wq.x * 0.83 - wq.y * 0.47 + uWaterT * 2.1) * 0.3,
          0.0,
          cos(wq.y * 0.37 + uWaterT * 1.1) * 0.5 + cos(wq.y * 0.91 + wq.x * 0.4 - uWaterT * 1.7) * 0.3);
        normal = normalize(normal + (viewMatrix * vec4(rip * 0.09, 0.0)).xyz);`,
      );
  };
  mat.customProgramCacheKey = () => 'ripples';
}

/**
 * Daylight reflection map: sky above, horizon haze, warm ground below and a bright sun.
 * Built once when the map loads; it lights shaded sides with sky blue instead of flat grey.
 */
export function daylightEnvironment(renderer: THREE.WebGLRenderer, zenith: number, horizon: number, ground: number, sun: number, sunDir: THREE.Vector3) {
  const s = new THREE.Scene();
  const geo = new THREE.SphereGeometry(50, 32, 16);
  const cz = new THREE.Color(zenith);
  const ch = new THREE.Color(horizon);
  const cg = new THREE.Color(ground);
  const pos = geo.getAttribute('position');
  const cols: number[] = [];
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50;
    if (y > 0) c.copy(ch).lerp(cz, Math.pow(y, 0.6));
    else c.copy(ch).lerp(cg, Math.min(1, -y * 3));
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const disc = new THREE.Mesh(new THREE.SphereGeometry(3.2, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(sun).multiplyScalar(14) }));
  disc.position.copy(sunDir).normalize().multiplyScalar(42);
  s.add(disc);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(s, 0.035);
  pmrem.dispose();
  geo.dispose();
  return rt;
}
