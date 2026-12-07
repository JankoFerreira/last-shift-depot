// Models for the coin extras: quad bike, speedboat, attack drone, airdrop crate with a parachute.
import * as THREE from 'three';

const mat = (color: number, rough = 0.6, metal = 0.3, emissive = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: emissive ? 2 : 0 });
function box(g: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y, z);
  b.castShadow = true;
  g.add(b);
  return b;
}

/** Quad bike, facing -Z (the player's forward), origin on the ground. */
export function buildQuad(color = 0xd9822b) {
  const g = new THREE.Group();
  const paint = mat(color, 0.4, 0.4);
  const black = mat(0x18191c, 0.8, 0.2);
  const steel = mat(0x8a9098, 0.35, 0.9);
  box(g, 0.9, 0.3, 1.7, black, 0, 0.55, 0); // frame
  box(g, 1.0, 0.25, 0.7, paint, 0, 0.78, -0.55); // front fender
  box(g, 1.0, 0.25, 0.6, paint, 0, 0.78, 0.6); // rear fender
  box(g, 0.42, 0.18, 0.8, black, 0, 0.88, 0.15); // seat
  box(g, 0.5, 0.3, 0.45, paint, 0, 0.88, -0.35); // tank
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.8, 8), steel);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, 1.12, -0.55);
  g.add(bar);
  box(g, 0.05, 0.3, 0.05, steel, 0, 0.98, -0.55);
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.09, 12), new THREE.MeshBasicMaterial({ color: 0xfff2c8 }));
  lamp.position.set(0, 0.82, -0.91);
  lamp.rotation.y = Math.PI;
  g.add(lamp);
  const wheels: THREE.Mesh[] = [];
  for (const [x, z] of [
    [-0.55, -0.6],
    [0.55, -0.6],
    [-0.55, 0.6],
    [0.55, 0.6],
  ]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.28, 14), black);
    w.rotation.z = Math.PI / 2;
    w.position.set(x, 0.32, z);
    w.castShadow = true;
    g.add(w);
    wheels.push(w);
  }
  g.userData.wheels = wheels;
  return g;
}

/** Speedboat, facing -Z, origin at the waterline. */
export function buildBoat(color = 0xe8ecf0) {
  const g = new THREE.Group();
  const hullM = mat(color, 0.35, 0.2);
  const stripe = mat(0x1f5fa8, 0.4, 0.2);
  const dark = mat(0x18191c, 0.7, 0.3);
  const hull = new THREE.Shape();
  hull.moveTo(-0.9, 1.6);
  hull.lineTo(0.9, 1.6);
  hull.lineTo(0.9, -0.6);
  hull.quadraticCurveTo(0.6, -1.6, 0, -2.1);
  hull.quadraticCurveTo(-0.6, -1.6, -0.9, -0.6);
  hull.closePath();
  const geo = new THREE.ExtrudeGeometry(hull, { depth: 0.55, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2 });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0.55, 0);
  const h = new THREE.Mesh(geo, hullM);
  h.castShadow = true;
  g.add(h);
  box(g, 1.85, 0.08, 3.5, stripe, 0, 0.3, -0.2);
  box(g, 1.5, 0.1, 2.4, dark, 0, 0.52, 0.2); // deck
  box(g, 0.5, 0.35, 0.5, hullM, 0, 0.75, 0.5); // seat
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.4, 0.06), new THREE.MeshStandardMaterial({ color: 0x9fd0e8, transparent: true, opacity: 0.45, roughness: 0.05 }));
  glass.position.set(0, 0.8, -0.4);
  glass.rotation.x = -0.4;
  g.add(glass);
  box(g, 0.32, 0.6, 0.3, dark, 0, 0.6, 1.75); // outboard motor
  box(g, 0.08, 0.5, 0.1, dark, 0, 0.15, 1.8);
  return g;
}

/** Attack drone: a quadcopter with spinning rotors and a red eye. */
export function buildDrone(color = 0xff3a3a) {
  const g = new THREE.Group();
  const body = mat(0x22252b, 0.5, 0.6);
  box(g, 0.45, 0.14, 0.45, body, 0, 0, 0);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), mat(0x220000, 0.3, 0, color));
  eye.position.set(0, -0.06, -0.22);
  g.add(eye);
  const rotors: THREE.Mesh[] = [];
  for (const [x, z] of [
    [-0.35, -0.35],
    [0.35, -0.35],
    [-0.35, 0.35],
    [0.35, 0.35],
  ]) {
    box(g, 0.05, 0.05, 0.5, body, x / 2, 0, z / 2).rotation.y = Math.atan2(x, z);
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.01, 16), new THREE.MeshBasicMaterial({ color: 0x8a9098, transparent: true, opacity: 0.4 }));
    r.position.set(x, 0.08, z);
    g.add(r);
    rotors.push(r);
  }
  g.userData.rotors = rotors;
  return g;
}

/** Supply crate hanging under a parachute (the chute is hidden once it lands). */
export function buildAirdrop() {
  const g = new THREE.Group();
  const crate = new THREE.Group();
  const wood = mat(0x3a4a2a, 0.8, 0.1);
  const band = mat(0xffb21a, 0.5, 0.3, 0xffb21a);
  box(crate, 1.4, 1.0, 1.4, wood, 0, 0.5, 0);
  box(crate, 1.44, 0.12, 1.44, band, 0, 0.75, 0);
  box(crate, 1.44, 0.12, 1.44, band, 0, 0.25, 0);
  g.add(crate);
  const chute = new THREE.Group();
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), new THREE.MeshStandardMaterial({ color: 0xff5a2a, roughness: 0.8, side: THREE.DoubleSide }));
  canopy.position.y = 5.5;
  chute.add(canopy);
  const lineM = new THREE.LineBasicMaterial({ color: 0xdddddd });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1.0, 0), new THREE.Vector3(Math.cos(a) * 2.6, 6.5, Math.sin(a) * 2.6)]);
    chute.add(new THREE.Line(geo, lineM));
  }
  g.add(chute);
  g.userData.chute = chute;
  return g;
}

/** A thin column of coloured smoke rising from a flare (airdrop and mortar markers). */
export function buildSmokeColumn(color: number) {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false });
  for (let i = 0; i < 10; i++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.6 + i * 0.25, 8, 6), m);
    s.position.y = i * 2.2;
    g.add(s);
  }
  const flare = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), new THREE.MeshBasicMaterial({ color }));
  g.add(flare);
  return g;
}
