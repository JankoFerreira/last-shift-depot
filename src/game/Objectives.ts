import * as THREE from 'three';
import type { ArenaDef, ObjectiveDef } from './arenas';
import type { World } from './World';
import { makeBox } from './physics';

export type Phase = 'objective' | 'extract' | 'done';

export interface ObjPlayer {
  id: string;
  pos: THREE.Vector3;
  alive: boolean;
  interact: boolean;
}

export interface ObjEvents {
  pointDone?: number;
  collected?: { index: number; by: string };
  objectiveDone?: boolean;
  extracted?: boolean;
}

export interface ObjState {
  p: number[]; // progress per point (0..1)
  ph: Phase;
  ex: number; // extraction countdown progress (seconds inside)
}

const EXTRACT_RADIUS = 4;
const EXTRACT_TIME = 3;

export class Objectives {
  def: ObjectiveDef;
  progress: number[];
  phase: Phase = 'objective';
  extractT = 0;
  extraction: THREE.Vector3;
  private visuals: { root: THREE.Object3D; lamp?: THREE.MeshStandardMaterial; ring?: THREE.Mesh; beam?: THREE.Mesh }[] = [];
  private zoneFill?: THREE.Mesh;
  private extractRoot: THREE.Group;
  private extractRing: THREE.Mesh;
  private tmp = new THREE.Vector3();

  constructor(private scene: THREE.Scene, private world: World, arena: ArenaDef) {
    this.def = arena.objective;
    this.extraction = arena.extraction.clone();
    const n = this.def.type === 'hold' ? 1 : this.def.points.length;
    this.progress = new Array(n).fill(0);
    if (this.def.type === 'repair') this.def.points.forEach((p) => this.buildGenerator(p));
    if (this.def.type === 'collect') this.def.points.forEach((p) => this.buildDrive(p));
    if (this.def.type === 'hold') this.buildZone(this.def.points[0], this.def.radius);
    // extraction beacon (hidden until the objective is done)
    this.extractRoot = new THREE.Group();
    this.extractRoot.position.copy(this.extraction);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x2bff78, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
    this.extractRing = new THREE.Mesh(new THREE.RingGeometry(EXTRACT_RADIUS - 0.25, EXTRACT_RADIUS, 48), ringMat);
    this.extractRing.rotation.x = -Math.PI / 2;
    this.extractRing.position.y = 0.05;
    this.extractRoot.add(this.extractRing);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(EXTRACT_RADIUS, EXTRACT_RADIUS, 30, 32, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x2bff78, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.y = 15;
    this.extractRoot.add(beam);
    const fl = new THREE.PointLight(0x2bff78, 8, 14, 1.6);
    fl.position.y = 2;
    this.extractRoot.add(fl);
    this.extractRoot.visible = false;
    scene.add(this.extractRoot);
  }

  // ---------------------------------------------------------------- visuals
  private ring(parent: THREE.Object3D, y: number) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 40, 1, 0, 0.001), new THREE.MeshBasicMaterial({ color: 0x2bff78, side: THREE.DoubleSide, depthTest: false, transparent: true }));
    ring.position.y = y;
    ring.renderOrder = 10;
    parent.add(ring);
    const bg = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.42, 40), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, transparent: true, opacity: 0.45, depthTest: false }));
    bg.renderOrder = 9;
    ring.add(bg);
    bg.position.z = -0.001;
    return ring;
  }

  private buildGenerator(p: THREE.Vector3) {
    const g = new THREE.Group();
    g.position.copy(p);
    const body = new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.55, metalness: 0.4 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.5, metalness: 0.6 });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
      return mesh;
    };
    add(new THREE.BoxGeometry(1.5, 0.9, 1.0), body, 0, 0.55, 0);
    add(new THREE.BoxGeometry(1.6, 0.12, 1.1), dark, 0, 0.06, 0);
    add(new THREE.BoxGeometry(0.5, 0.5, 0.04), dark, 0.3, 0.6, 0.52); // panel
    for (let i = 0; i < 5; i++) add(new THREE.BoxGeometry(1.52, 0.04, 0.02), dark, 0, 0.3 + i * 0.12, -0.51); // vents
    const pipe = add(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 10), dark, -0.5, 1.2, -0.2);
    void pipe;
    const lamp = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2a1a, emissiveIntensity: 4 });
    add(new THREE.SphereGeometry(0.07, 12, 8), lamp, 0.3, 0.95, 0.4);
    const ring = this.ring(g, 1.9);
    this.scene.add(g);
    this.world.colliders.push(makeBox(p.x - 0.8, p.y, p.z - 0.55, p.x + 0.8, p.y + 1.0, p.z + 0.55));
    this.visuals.push({ root: g, lamp, ring });
  }

  private buildDrive(p: THREE.Vector3) {
    const g = new THREE.Group();
    g.position.copy(p);
    const shell = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.07, 0.2), new THREE.MeshStandardMaterial({ color: 0x1a1d22, metalness: 0.8, roughness: 0.3 }));
    g.add(shell);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.015, 0.05), new THREE.MeshStandardMaterial({ color: 0x001018, emissive: 0x38f0ff, emissiveIntensity: 5 }));
    strip.position.set(0, 0.03, 0.05);
    g.add(strip);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.25, 4, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x38f0ff, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    beam.position.y = 2;
    g.add(beam);
    const light = new THREE.PointLight(0x38f0ff, 3, 5, 1.8);
    light.position.y = 0.4;
    g.add(light);
    this.scene.add(g);
    this.visuals.push({ root: g, beam });
  }

  private buildZone(p: THREE.Vector3, r: number) {
    const g = new THREE.Group();
    g.position.copy(p);
    const edge = new THREE.Mesh(new THREE.RingGeometry(r - 0.2, r, 64), new THREE.MeshBasicMaterial({ color: 0xffb21a, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    edge.rotation.x = -Math.PI / 2;
    edge.position.y = 0.04;
    g.add(edge);
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, 3, 48, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xffb21a, transparent: true, opacity: 0.06, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    wall.position.y = 1.5;
    g.add(wall);
    this.zoneFill = new THREE.Mesh(new THREE.RingGeometry(r - 0.7, r - 0.3, 64, 1, 0, 0.001), new THREE.MeshBasicMaterial({ color: 0x2bff78, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
    this.zoneFill.rotation.x = -Math.PI / 2;
    this.zoneFill.position.y = 0.05;
    g.add(this.zoneFill);
    const light = new THREE.PointLight(0xffb21a, 6, r * 3, 1.6);
    light.position.y = 3;
    g.add(light);
    this.scene.add(g);
    this.visuals.push({ root: g });
  }

  // ---------------------------------------------------------------- logic (host)
  get done() {
    return this.progress.filter((v) => v >= 1).length;
  }
  get total() {
    return this.def.type === 'hold' ? 1 : Math.max(1, this.def.points.length);
  }

  private near(pos: THREE.Vector3, p: THREE.Vector3, r: number, dy: number) {
    return (pos.x - p.x) ** 2 + (pos.z - p.z) ** 2 < r * r && Math.abs(pos.y - p.y) < dy;
  }

  update(dt: number, players: ObjPlayer[]): ObjEvents {
    if (this.def.type === 'none') return {};
    const ev: ObjEvents = {};
    const alive = players.filter((p) => p.alive);
    if (this.phase === 'objective') {
      const d = this.def;
      if (d.type === 'repair') {
        d.points.forEach((pt, i) => {
          if (this.progress[i] >= 1) return;
          const n = alive.filter((p) => p.interact && this.near(p.pos, pt, d.radius, 1.8)).length;
          if (n > 0) {
            this.progress[i] = Math.min(1, this.progress[i] + (dt * Math.min(n, 3)) / d.time);
            if (this.progress[i] >= 1) ev.pointDone = i;
          }
        });
      } else if (d.type === 'collect') {
        d.points.forEach((pt, i) => {
          if (this.progress[i] >= 1) return;
          const by = alive.find((p) => this.near(p.pos, pt, d.radius, 1.9));
          if (by) {
            this.progress[i] = 1;
            ev.collected = { index: i, by: by.id };
            ev.pointDone = i;
          }
        });
      } else {
        const pt = d.points[0];
        if (alive.some((p) => this.near(p.pos, pt, d.radius, 2.5))) {
          this.progress[0] = Math.min(1, this.progress[0] + dt / d.time);
          if (this.progress[0] >= 1) ev.pointDone = 0;
        }
      }
      if (this.done >= this.total) {
        this.phase = 'extract';
        ev.objectiveDone = true;
      }
    } else if (this.phase === 'extract') {
      const inside = alive.length > 0 && alive.every((p) => this.near(p.pos, this.extraction, EXTRACT_RADIUS, 3));
      this.extractT = inside ? this.extractT + dt : Math.max(0, this.extractT - dt * 2);
      if (this.extractT >= EXTRACT_TIME) {
        this.phase = 'done';
        ev.extracted = true;
      }
    }
    return ev;
  }

  /** Is this player standing in the hold zone (used to slow enemy pressure / HUD)? */
  inZone(pos: THREE.Vector3) {
    return this.def.type === 'hold' && this.near(pos, this.def.points[0], this.def.radius, 2.5);
  }

  state(): ObjState {
    return { p: this.progress.map((v) => +v.toFixed(3)), ph: this.phase, ex: +this.extractT.toFixed(2) };
  }

  applyState(s: ObjState) {
    this.progress = s.p.slice();
    this.phase = s.ph;
    this.extractT = s.ex;
  }

  // ---------------------------------------------------------------- HUD helpers
  /** What to show the local player. */
  prompt(pos: THREE.Vector3): { text: string; progress: number } | null {
    if (this.def.type === 'none') return null;
    const d = this.def;
    if (this.phase === 'extract') {
      if (this.near(pos, this.extraction, EXTRACT_RADIUS, 3)) return { text: 'EXTRACTING… everyone into the zone', progress: this.extractT / EXTRACT_TIME };
      return null;
    }
    if (this.phase !== 'objective') return null;
    if (d.type === 'repair') {
      for (let i = 0; i < d.points.length; i++) {
        if (this.progress[i] < 1 && this.near(pos, d.points[i], d.radius, 1.8)) return { text: 'HOLD E TO REPAIR', progress: this.progress[i] };
      }
    }
    if (d.type === 'hold' && this.inZone(pos)) return { text: 'HOLDING THE ZONE', progress: this.progress[0] };
    return null;
  }

  markers(): { pos: THREE.Vector3; kind: 'obj' | 'extract'; label: string }[] {
    if (this.def.type === 'none') return [];
    if (this.phase === 'extract') return [{ pos: this.extraction.clone().setY(this.extraction.y + 2), kind: 'extract', label: 'EXTRACT' }];
    if (this.phase !== 'objective') return [];
    const d = this.def;
    if (d.type === 'hold') return [{ pos: d.points[0].clone().setY(d.points[0].y + 2), kind: 'obj', label: `${Math.round(this.progress[0] * 100)}%` }];
    return d.points
      .map((p, i) => ({ p, i }))
      .filter(({ i }) => this.progress[i] < 1)
      .map(({ p, i }) => ({ pos: p.clone().setY(p.y + 1.2), kind: 'obj' as const, label: d.type === 'repair' && this.progress[i] > 0 ? `${Math.round(this.progress[i] * 100)}%` : String(i + 1) }));
  }

  updateVisuals(time: number, camera: THREE.Camera) {
    const d = this.def;
    this.visuals.forEach((v, i) => {
      if (d.type === 'repair') {
        const p = this.progress[i];
        if (v.lamp) {
          v.lamp.emissive.setHex(p >= 1 ? 0x2bff78 : p > 0 ? 0xffb21a : 0xff2a1a);
          v.lamp.emissiveIntensity = p >= 1 ? 5 : 3 + Math.sin(time * 8) * 2;
        }
        if (v.ring) {
          v.ring.visible = p > 0 && p < 1;
          if (Math.abs((v.ring.userData.p ?? -1) - p) > 0.004) {
            v.ring.userData.p = p;
            v.ring.geometry.dispose();
            v.ring.geometry = new THREE.RingGeometry(0.32, 0.42, 40, 1, Math.PI / 2, -Math.max(0.001, p) * Math.PI * 2);
          }
          v.ring.quaternion.copy(camera.quaternion);
        }
      } else if (d.type === 'collect') {
        v.root.visible = this.progress[i] < 1;
        v.root.rotation.y = time * 1.5;
        v.root.position.y = d.points[i].y + Math.sin(time * 2.5 + i) * 0.05;
      }
    });
    if (this.zoneFill && Math.abs((this.zoneFill.userData.p ?? -1) - this.progress[0]) > 0.004) {
      this.zoneFill.userData.p = this.progress[0];
      this.zoneFill.geometry.dispose();
      const r = d.radius;
      this.zoneFill.geometry = new THREE.RingGeometry(r - 0.7, r - 0.3, 64, 1, 0, Math.max(0.001, this.progress[0]) * Math.PI * 2);
    }
    this.extractRoot.visible = this.phase === 'extract';
    if (this.extractRoot.visible) {
      const s = 1 + Math.sin(time * 3) * 0.03;
      this.extractRing.scale.setScalar(s);
    }
    void this.tmp;
  }
}
