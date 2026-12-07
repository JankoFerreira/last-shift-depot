// What other players see when you wear store armour: a vest on the torso, a helmet on the head.
import * as THREE from 'three';
import type { OperatorParts } from './OperatorModel';

const mat = (color: number, rough = 0.6, metal = 0.2, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });

function box(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D, plate = false) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  if (plate) mesh.userData.plate = true;
  parent.add(mesh);
  return mesh;
}

export interface GearMeshes {
  /** everything added, so it can be removed */
  all: THREE.Object3D[];
  /** the hard plates: hidden once they're broken */
  plates: THREE.Object3D[];
}

/** Vest: k = kevlar, p = plate carrier, j = juggernaut. */
export function addVest(P: OperatorParts, code: string): GearMeshes {
  const all: THREE.Object3D[] = [];
  const plates: THREE.Object3D[] = [];
  const g = new THREE.Group();
  P.torso.add(g);
  all.push(g);
  const add = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, plate = false) => {
    const b = box(w, h, d, m, x, y, z, g, plate);
    if (plate) plates.push(b);
    return b;
  };
  if (code === 'k') {
    const fabric = mat(0x2a3140, 0.9, 0);
    add(0.46, 0.36, 0.04, fabric, 0, 0.37, 0.165);
    add(0.46, 0.36, 0.04, fabric, 0, 0.37, -0.165);
    add(0.04, 0.22, 0.3, fabric, 0.245, 0.33, 0);
    add(0.04, 0.22, 0.3, fabric, -0.245, 0.33, 0);
    for (const x of [-0.12, 0, 0.12]) add(0.08, 0.08, 0.04, mat(0x1c212b, 0.9, 0), x, 0.24, 0.2);
  } else if (code === 'p') {
    const carrier = mat(0x6b5f45, 0.85, 0);
    const plate = mat(0x8c7b58, 0.5, 0.25);
    add(0.48, 0.4, 0.05, carrier, 0, 0.37, 0.17);
    add(0.48, 0.4, 0.05, carrier, 0, 0.37, -0.17);
    add(0.4, 0.34, 0.06, plate, 0, 0.39, 0.215, true);
    add(0.4, 0.34, 0.06, plate, 0, 0.39, -0.215, true);
    add(0.05, 0.22, 0.18, plate, 0.27, 0.33, 0, true);
    add(0.05, 0.22, 0.18, plate, -0.27, 0.33, 0, true);
    for (const x of [-0.14, 0, 0.14]) add(0.11, 0.12, 0.07, carrier, x, 0.2, 0.235);
    add(0.32, 0.06, 0.06, mat(0x2c2f26, 0.9, 0), 0, 0.58, 0.14);
  } else if (code === 'j') {
    const steel = mat(0x1d2024, 0.35, 0.75);
    const trim = mat(0xff6a1a, 0.4, 0.2, { emissive: 0x7a2a00, emissiveIntensity: 0.8 });
    P.torso.scale.setScalar(1.08);
    add(0.56, 0.5, 0.1, steel, 0, 0.37, 0.2, true);
    add(0.56, 0.5, 0.1, steel, 0, 0.37, -0.2, true);
    add(0.09, 0.38, 0.3, steel, 0.3, 0.33, 0, true);
    add(0.09, 0.38, 0.3, steel, -0.3, 0.33, 0, true);
    add(0.42, 0.14, 0.34, steel, 0, 0.64, 0); // collar
    add(0.38, 0.2, 0.06, steel, 0, 0.08, 0.17, true); // belly
    add(0.5, 0.02, 0.02, trim, 0, 0.5, 0.256);
    add(0.5, 0.02, 0.02, trim, 0, 0.24, 0.256);
    for (const [arm, s] of [[P.armL, -1], [P.armR, 1]] as const) {
      const pad = box(0.24, 0.14, 0.26, steel, 0.03 * s, 0.02, 0, arm);
      pad.rotation.z = 0.25 * s;
      all.push(pad);
    }
    for (const leg of [P.legL, P.legR]) all.push(box(0.2, 0.3, 0.08, steel, 0, -0.2, 0.11, leg));
  }
  return { all, plates };
}

/** Helmet: b = ballistic, t = titan face shield. */
export function addHelmet(P: OperatorParts, code: string): GearMeshes {
  const g = new THREE.Group();
  P.head.add(g);
  const shell = mat(code === 't' ? 0x23262b : 0x3b4030, 0.55, code === 't' ? 0.6 : 0.15);
  box(0.3, 0.17, 0.32, shell, 0, 0.24, -0.01, g);
  box(0.32, 0.05, 0.34, shell, 0, 0.17, -0.01, g);
  box(0.06, 0.05, 0.04, mat(0x111111, 0.4, 0.6), 0, 0.25, 0.17, g); // night-vision mount
  for (const s of [-1, 1]) box(0.03, 0.08, 0.1, shell, 0.16 * s, 0.17, 0.02, g); // rails
  if (code === 't') {
    const shield = new THREE.MeshStandardMaterial({ color: 0x0b1626, roughness: 0.05, metalness: 0.9, transparent: true, opacity: 0.75, emissive: 0x1a3a66, emissiveIntensity: 0.5 });
    box(0.28, 0.22, 0.02, shield, 0, 0.06, 0.175, g);
  }
  return { all: [g], plates: [] };
}
