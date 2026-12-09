import * as THREE from 'three';
import type { AttSet } from './attachments';
import { WEAPONS, type WeaponId, type WeaponModel } from './weapons';

/** Build the attachment meshes on a gun model (used by the first-person gun and the store preview). */
export function buildAttachments(m: WeaponModel, id: WeaponId, a: AttSet) {
  const d = WEAPONS[id];
  hideIronSights(m, d.sightY, !!a.scope && !d.scope);
  const dark = new THREE.MeshStandardMaterial({ color: 0x1c1e22, metalness: 0.6, roughness: 0.45 });
  const add = (o: THREE.Object3D, what: string) => {
    o.userData.attachment = what;
    m.group.add(o);
  };
  if (a.silencer) {
    const part = new THREE.Group();
    const len = a.silencer === 2 ? 0.2 : 0.16;
    const r = a.silencer === 2 ? 0.021 : 0.018;
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), dark);
    c.rotation.x = Math.PI / 2;
    c.position.set(d.muzzle[0], d.muzzle[1], d.muzzle[2] - len / 2 + 0.01);
    part.add(c);
    if (a.silencer === 2) {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.002, r + 0.002, 0.012, 14), new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffb21a, emissiveIntensity: 1.2 }));
      ring.rotation.x = Math.PI / 2;
      ring.position.set(d.muzzle[0], d.muzzle[1], d.muzzle[2] - len + 0.03);
      part.add(ring);
    }
    m.flashAnchor.position.z = d.muzzle[2] - len + 0.01;
    add(part, 'silencer');
  }
  if (a.scope && !d.scope) {
    const part = new THREE.Group();
    // magnified scopes sit on top (the screen shows the scope view); reflex sights sit right on the
    // line you aim along, so the dot is where the bullet goes and nothing blocks the window
    const y = a.scope <= 2 ? d.sightY : d.sightY + 0.03;
    const z = d.adsZ * 0.2 - 0.05;
    if (a.scope <= 2) {
      // a thin open frame, mounted from below; the glass in the middle stays clear
      const R = a.scope === 2 ? 0.024 : 0.02;
      const frame = new THREE.Mesh(new THREE.TorusGeometry(R, 0.0018, 6, 28), dark);
      frame.position.set(0, y, z - 0.015);
      part.add(frame);
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.01, 0.04), dark);
      base.position.set(0, y - R - 0.006, z - 0.01);
      part.add(base);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.006, 0.006, 0.006), dark);
      post.position.set(0, y - R - 0.0005, z - 0.015);
      part.add(post);
      // the reticle: a tiny crisp dot inside a thin ring (holo: a bigger blue ring with ticks)
      const col = a.scope === 2 ? 0x5fd0ff : 0xff2a2a;
      const retMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide });
      const ret = new THREE.Group();
      ret.position.set(0, y, z - 0.013);
      ret.renderOrder = 5;
      ret.add(new THREE.Mesh(new THREE.CircleGeometry(0.00055, 10), retMat));
      const rr = a.scope === 2 ? 0.0085 : 0.0055;
      ret.add(new THREE.Mesh(new THREE.RingGeometry(rr, rr + 0.0006, 40), retMat));
      if (a.scope === 2)
        for (let i = 0; i < 4; i++) {
          const t = new THREE.Mesh(new THREE.PlaneGeometry(0.0006, 0.0028), retMat);
          const ang = (i * Math.PI) / 2;
          t.position.set(Math.sin(ang) * (rr + 0.0022), Math.cos(ang) * (rr + 0.0022), 0);
          t.rotation.z = -ang;
          ret.add(t);
        }
      part.add(ret);
    } else {
      const len = a.scope === 4 ? 0.24 : 0.16;
      const r = a.scope === 4 ? 0.02 : 0.017;
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 14), dark);
      tube.rotation.x = Math.PI / 2;
      tube.position.set(0, y, z);
      part.add(tube);
      for (const s of [-1, 1]) {
        const bell = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.35, r, 0.03, 14), dark);
        bell.rotation.x = (Math.PI / 2) * s;
        bell.position.set(0, y, z + (len / 2) * -s);
        part.add(bell);
      }
      const lens = new THREE.Mesh(new THREE.CircleGeometry(r * 1.2, 14), new THREE.MeshBasicMaterial({ color: 0x4fa8ff, transparent: true, opacity: 0.5 }));
      lens.position.set(0, y, z - len / 2 - 0.016);
      lens.rotation.y = Math.PI;
      part.add(lens);
    }
    add(part, 'scope');
  }
  // an add-on reflex sight replaces the gun's own built-in sight reticle (no double dots)
  if (m.reticle) {
    const builtIn = m.reticle.parent && m.reticle.parent !== m.group ? m.reticle.parent : m.reticle;
    builtIn.visible = !(a.scope && a.scope <= 2 && !d.scope);
  }
  if (a.grip) {
    const part = new THREE.Group();
    const g = new THREE.Mesh(new THREE.BoxGeometry(0.024, a.grip === 2 ? 0.05 : 0.07, 0.03), dark);
    g.position.set(0, -0.03, d.muzzle[2] * 0.45);
    if (a.grip === 2) g.rotation.x = -0.6;
    part.add(g);
    add(part, 'grip');
  }
  if (a.mag && m.mag) {
    // a longer box mag (or a drum) under the gun
    const part = new THREE.Group();
    m.group.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(m.mag);
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    m.mag.worldToLocal(c);
    const ext = a.mag === 2 ? new THREE.Mesh(new THREE.CylinderGeometry(Math.max(size.z, 0.03) * 0.75, Math.max(size.z, 0.03) * 0.75, Math.max(size.x, 0.02) * 1.6, 16), dark) : new THREE.Mesh(new THREE.BoxGeometry(Math.max(size.x, 0.015), size.y * 0.45, Math.max(size.z, 0.02)), dark);
    if (a.mag === 2) ext.rotation.z = Math.PI / 2;
    ext.position.set(c.x, c.y - size.y * (a.mag === 2 ? 0.55 : 0.6), c.z);
    part.add(ext);
    part.userData.attachment = 'mag';
    m.mag.add(part); // rides with the magazine when reloading
  }
}

/**
 * With a scope fitted, the gun's own iron sights (small posts and dots on the sight line) would sit in the
 * middle of the view, like the Nightjar's front post did. Hide them; bring them back when the scope comes off.
 */
function hideIronSights(m: WeaponModel, sightY: number, hide: boolean) {
  m.group.updateWorldMatrix(true, true);
  const inv = m.group.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const size = new THREE.Vector3();
  m.group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || o.userData.attachment || o.parent?.userData.attachment) return;
    if (o.userData.ironSight === undefined) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.copy(mesh.geometry.boundingBox!).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld));
      box.getSize(size);
      // small, and reaching up to the sight line from below: a sight post, notch or dot
      o.userData.ironSight = size.x < 0.03 && size.y < 0.02 && size.z < 0.035 && box.max.y > sightY - 0.006 && box.min.y < sightY + 0.006 && box.min.y > sightY - 0.03;
    }
    if (o.userData.ironSight) o.visible = !hide;
  });
}
