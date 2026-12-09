// The player character other people see: an armoured operator with a plate carrier,
// helmet and visor, backpack, knee pads and boots. Faces +Z. The held gun is added
// to `gun` by RemotePlayer so everyone sees the real weapon (and its skin).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Parts } from './Robots';
import { patternTexture, shade, type SkinColors } from './skins';

export interface OperatorParts extends Parts {
  elbowL: THREE.Group;
  elbowR: THREE.Group;
  /** the fabric under the armour: takes the camo pattern */
  suit: THREE.MeshStandardMaterial;
  /** team-colour light strips */
  team: THREE.MeshStandardMaterial;
  pack: THREE.Group;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
function rbox(w: number, h: number, d: number, r = 0.25) {
  const key = `${w}|${h}|${d}|${r}`;
  let g = geoCache.get(key);
  if (!g) {
    const rad = Math.min(w, h, d) * r;
    g = rad > 0.004 ? new RoundedBoxGeometry(w, h, d, 2, rad) : new THREE.BoxGeometry(w, h, d);
    geoCache.set(key, g);
  }
  return g;
}

export function buildOperatorModel(root: THREE.Group, armorColor: number, teamColor: number): OperatorParts {
  const suit = new THREE.MeshStandardMaterial({ color: 0x4a5236, roughness: 0.92, metalness: 0 });
  const armor = new THREE.MeshStandardMaterial({ color: armorColor, roughness: 0.55, metalness: 0.25 });
  const joint = new THREE.MeshStandardMaterial({ color: 0x1e2126, roughness: 0.6, metalness: 0.5 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.95 });
  const webbing = new THREE.MeshStandardMaterial({ color: 0x2c2f26, roughness: 0.95 });
  const visor = new THREE.MeshStandardMaterial({ color: 0x02080c, emissive: teamColor, emissiveIntensity: 4, roughness: 0.15, metalness: 0.6 });
  const core = new THREE.MeshStandardMaterial({ color: 0x02080c, emissive: teamColor, emissiveIntensity: 3 });
  const team = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: teamColor, emissiveIntensity: 1.6 });
  const B = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D, r = 0.25) => {
    const mesh = new THREE.Mesh(rbox(w, h, d, r), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    p.add(mesh);
    return mesh;
  };

  // ---------------------------------------------------------------- hips and legs
  const hips = new THREE.Group();
  hips.position.y = 0.95;
  root.add(hips);
  B(0.36, 0.16, 0.24, suit, 0, 0, 0, hips);
  B(0.4, 0.06, 0.27, webbing, 0, 0.06, 0, hips, 0.1); // belt
  B(0.08, 0.05, 0.03, joint, 0, 0.06, 0.14, hips, 0.2); // buckle
  for (const s of [-1, 1]) B(0.08, 0.1, 0.07, webbing, 0.17 * s, 0.02, 0.1, hips); // belt pouches
  B(0.07, 0.16, 0.1, rubber, 0.22, -0.08, -0.02, hips); // holster
  const leg = (side: number) => {
    const L = new THREE.Group();
    L.position.set(0.11 * side, -0.05, 0);
    hips.add(L);
    B(0.16, 0.44, 0.18, suit, 0, -0.21, 0, L, 0.35);
    B(0.12, 0.24, 0.05, armor, 0, -0.16, 0.09, L); // thigh plate
    B(0.07, 0.12, 0.08, webbing, 0.09 * side, -0.2, 0, L); // thigh pocket
    const K = new THREE.Group();
    K.position.y = -0.44;
    L.add(K);
    B(0.13, 0.12, 0.08, armor, 0, 0, 0.07, K, 0.4); // knee pad
    B(0.14, 0.4, 0.16, suit, 0, -0.21, 0, K, 0.35);
    B(0.1, 0.22, 0.04, armor, 0, -0.18, 0.08, K); // shin guard
    B(0.16, 0.12, 0.28, rubber, 0, -0.43, 0.04, K, 0.3); // boot
    B(0.17, 0.04, 0.3, joint, 0, -0.48, 0.04, K, 0.2); // sole
    return { L, K };
  };
  const l = leg(-1);
  const r = leg(1);

  // ---------------------------------------------------------------- torso
  const torso = new THREE.Group();
  torso.position.y = 0.08;
  hips.add(torso);
  B(0.4, 0.26, 0.24, suit, 0, 0.12, 0, torso, 0.35); // abdomen
  B(0.48, 0.42, 0.3, suit, 0, 0.36, 0, torso, 0.3); // chest
  // plate carrier
  B(0.44, 0.34, 0.08, armor, 0, 0.38, 0.15, torso, 0.2);
  B(0.44, 0.34, 0.06, armor, 0, 0.38, -0.16, torso, 0.2);
  for (const s of [-1, 1]) B(0.06, 0.08, 0.26, webbing, 0.2 * s, 0.52, 0, torso, 0.2); // shoulder straps
  for (let i = -1; i <= 1; i++) {
    B(0.11, 0.13, 0.06, webbing, i * 0.13, 0.27, 0.21, torso, 0.2); // magazine pouches
    B(0.06, 0.03, 0.02, joint, i * 0.13, 0.33, 0.24, torso, 0.2);
  }
  const coreMesh = new THREE.Mesh(new THREE.CircleGeometry(0.035, 16), core);
  coreMesh.position.set(0.12, 0.47, 0.195);
  torso.add(coreMesh);
  B(0.12, 0.012, 0.012, team, -0.1, 0.47, 0.196, torso, 0); // chest light strip
  B(0.3, 0.06, 0.2, suit, 0, 0.6, 0, torso, 0.4); // collar
  // backpack
  const pack = new THREE.Group();
  pack.position.set(0, 0.38, -0.24);
  torso.add(pack);
  B(0.34, 0.4, 0.14, joint, 0, 0, 0, pack, 0.2);
  B(0.3, 0.06, 0.15, webbing, 0, 0.14, 0.005, pack, 0.2);
  B(0.24, 0.025, 0.02, team, 0, -0.06, -0.075, pack, 0); // glowing cell
  B(0.24, 0.025, 0.02, team, 0, -0.12, -0.075, pack, 0);
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.008, 0.42, 5), joint);
  ant.position.set(0.12, 0.38, 0);
  pack.add(ant);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), team);
  tip.position.set(0.12, 0.6, 0);
  pack.add(tip);

  // ---------------------------------------------------------------- head
  const head = new THREE.Group();
  head.position.y = 0.66;
  torso.add(head);
  B(0.1, 0.08, 0.1, suit, 0, 0.0, 0, head, 0.4); // neck
  B(0.24, 0.24, 0.26, armor, 0, 0.15, -0.005, head, 0.42); // helmet
  B(0.25, 0.05, 0.27, armor, 0, 0.27, -0.01, head, 0.4); // helmet brim
  B(0.21, 0.07, 0.03, visor, 0, 0.16, 0.13, head, 0.3); // visor
  B(0.17, 0.08, 0.05, joint, 0, 0.07, 0.11, head, 0.3); // faceplate
  for (const s of [-1, 1]) {
    B(0.04, 0.04, 0.012, joint, 0.045 * s, 0.07, 0.137, head, 0.2); // vents
    B(0.04, 0.09, 0.09, joint, 0.13 * s, 0.14, -0.01, head, 0.3); // ear modules
    B(0.012, 0.03, 0.012, team, 0.152 * s, 0.17, 0.02, head, 0);
  }
  B(0.05, 0.03, 0.16, joint, 0, 0.3, -0.02, head, 0.3); // top rail

  // ---------------------------------------------------------------- arms (posed holding a gun)
  const arm = (side: number) => {
    const A = new THREE.Group();
    A.position.set(0.29 * side, 0.52, 0);
    torso.add(A);
    B(0.18, 0.12, 0.2, armor, 0.02 * side, 0.03, 0, A, 0.4); // shoulder pad
    B(0.1, 0.012, 0.012, team, 0.02 * side, 0.09, 0.08, A, 0);
    B(0.11, 0.26, 0.12, suit, 0, -0.14, 0, A, 0.4); // upper arm
    const E = new THREE.Group();
    E.position.y = -0.28;
    A.add(E);
    B(0.09, 0.08, 0.09, joint, 0, 0, 0, E, 0.4); // elbow
    B(0.1, 0.24, 0.11, suit, 0, -0.12, 0, E, 0.4); // forearm
    B(0.11, 0.12, 0.06, armor, 0, -0.1, 0.04, E, 0.3); // bracer
    B(0.09, 0.09, 0.1, rubber, 0, -0.27, 0.01, E, 0.35); // glove
    return { A, E };
  };
  const al = arm(-1);
  const ar = arm(1);
  ar.A.rotation.set(-0.55, 0, -0.15);
  ar.E.rotation.set(-1.15, 0, 0);
  al.A.rotation.set(-0.95, 0, 0.55);
  al.E.rotation.set(-0.75, 0.3, 0);

  // where the held weapon goes (RemotePlayer adds the real model here)
  const gun = new THREE.Group();
  gun.position.set(0.1, 0.3, 0.3);
  torso.add(gun);
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.03, 0.55);
  gun.add(muzzle);

  return { hips, torso, head, legL: l.L, legR: r.L, kneeL: l.K, kneeR: r.K, armL: al.A, armR: ar.A, elbowL: al.E, elbowR: ar.E, gun, muzzle, armor, visor, core, suit, team, pack };
}

/** Paint an operator with a store skin (null = factory olive). Shared by remote players and the store preview. */
export function paintOperator(P: OperatorParts, c: SkinColors | null | undefined, teamColor: number) {
  const tex = patternTexture(c);
  const metal = c?.pattern === 'metal';
  // the suit carries the camo; armour plates get the same pattern a shade darker
  P.suit.map = tex;
  P.suit.color.setHex(tex ? 0xffffff : c ? shade(c.armor, 0.85) : 0x4a5236);
  P.armor.map = metal ? null : tex;
  P.armor.color.setHex(metal ? c!.armor : tex ? 0xd8d8d8 : c ? c.armor : 0x5d6743);
  P.armor.metalness = metal ? 0.95 : 0.25;
  P.armor.roughness = metal ? 0.2 : 0.55;
  P.suit.needsUpdate = P.armor.needsUpdate = true;
  const visor = c ? c.visor : teamColor;
  P.visor.emissive.setHex(visor);
  P.core.emissive.setHex(visor);
}
