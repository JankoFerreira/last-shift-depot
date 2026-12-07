import * as THREE from 'three';
import { decalTexture, flareTexture } from './textures';

interface Particle {
  alive: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  size: number;
  color: THREE.Color;
  gravity: number;
  drag: number;
}

class ParticlePool {
  points: THREE.Points;
  private parts: Particle[] = [];
  private geo: THREE.BufferGeometry;
  private posA: Float32Array;
  private colA: Float32Array;
  private sizeA: Float32Array;
  private cursor = 0;

  constructor(scene: THREE.Scene, count: number, additive: boolean, tex: THREE.Texture) {
    this.posA = new Float32Array(count * 3);
    this.colA = new Float32Array(count * 4);
    this.sizeA = new Float32Array(count);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.posA, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.colA, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.sizeA, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { map: { value: tex }, scale: { value: 600 } },
      vertexShader: `attribute float size; attribute vec4 color; varying vec4 vColor; uniform float scale;
        void main(){ vColor = color; vec4 mv = modelViewMatrix*vec4(position,1.0); gl_PointSize = size*scale/max(0.1,-mv.z); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec4 vColor;
        void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vColor.rgb * t.rgb, vColor.a * t.a); }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
    for (let i = 0; i < count; i++)
      this.parts.push({ alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, maxLife: 1, size: 1, color: new THREE.Color(), gravity: 0, drag: 0 });
  }

  emit(pos: THREE.Vector3, vel: THREE.Vector3, life: number, size: number, color: THREE.Color | number, gravity = 0, drag = 0) {
    const p = this.parts[this.cursor];
    this.cursor = (this.cursor + 1) % this.parts.length;
    p.alive = true;
    p.pos.copy(pos);
    p.vel.copy(vel);
    p.life = p.maxLife = life;
    p.size = size;
    if (typeof color === 'number') p.color.setHex(color);
    else p.color.copy(color);
    p.gravity = gravity;
    p.drag = drag;
  }

  update(dt: number) {
    for (let i = 0; i < this.parts.length; i++) {
      const p = this.parts[i];
      if (p.alive) {
        p.life -= dt;
        if (p.life <= 0) p.alive = false;
        p.vel.y -= p.gravity * dt;
        p.vel.multiplyScalar(Math.max(0, 1 - p.drag * dt));
        p.pos.addScaledVector(p.vel, dt);
        if (p.pos.y < 0.02 && p.gravity > 0) {
          p.pos.y = 0.02;
          p.vel.y *= -0.35;
          p.vel.x *= 0.6;
          p.vel.z *= 0.6;
        }
      }
      const t = p.alive ? p.life / p.maxLife : 0;
      this.posA[i * 3] = p.pos.x;
      this.posA[i * 3 + 1] = p.pos.y;
      this.posA[i * 3 + 2] = p.pos.z;
      this.colA[i * 4] = p.color.r;
      this.colA[i * 4 + 1] = p.color.g;
      this.colA[i * 4 + 2] = p.color.b;
      this.colA[i * 4 + 3] = p.alive ? t : 0;
      this.sizeA[i] = p.alive ? p.size * (0.4 + 0.6 * t) : 0;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.geo.attributes.size.needsUpdate = true;
  }

  clear() {
    for (const p of this.parts) p.alive = false;
  }

  setScale(s: number) {
    (this.points.material as THREE.ShaderMaterial).uniforms.scale.value = s;
  }
}

interface Flash {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  scale: number;
}

export class Effects {
  private sparks: ParticlePool;
  private smoke: ParticlePool;
  private decals: THREE.Mesh[] = [];
  private decalIdx = 0;
  private tracers: { line: THREE.Line; life: number }[] = [];
  private tracerIdx = 0;
  private beams: { mesh: THREE.Mesh; life: number }[] = [];
  private flashes: Flash[] = [];
  private tmp = new THREE.Vector3();

  constructor(private scene: THREE.Scene) {
    const flare = flareTexture();
    this.sparks = new ParticlePool(scene, 900, true, flare);
    // smoke uses a soft white disc
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    this.smoke = new ParticlePool(scene, 300, false, new THREE.CanvasTexture(c));

    const dmat = new THREE.MeshBasicMaterial({ map: decalTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
    for (let i = 0; i < 60; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.14), dmat);
      m.visible = false;
      scene.add(m);
      this.decals.push(m);
    }
    for (let i = 0; i < 8; i++) {
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      line.visible = false;
      line.frustumCulled = false;
      scene.add(line);
      this.tracers.push({ line, life: 0 });
    }
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(1, 16, 10),
        new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      m.visible = false;
      scene.add(m);
      this.flashes.push({ mesh: m, life: 0, maxLife: 1, scale: 1 });
    }
  }

  setPointScale(s: number) {
    this.sparks.setScale(s);
    this.smoke.setScale(s);
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, color = 0xffe2a0) {
    const t = this.tracers[this.tracerIdx];
    (t.line.material as THREE.LineBasicMaterial).color.setHex(color);
    this.tracerIdx = (this.tracerIdx + 1) % this.tracers.length;
    // start a little way down the barrel line so it reads as a streak
    const start = this.tmp.copy(from).lerp(to, Math.min(0.5, 1.5 / Math.max(0.01, from.distanceTo(to))));
    const pos = t.line.geometry.attributes.position as THREE.BufferAttribute;
    pos.setXYZ(0, start.x, start.y, start.z);
    pos.setXYZ(1, to.x, to.y, to.z);
    pos.needsUpdate = true;
    t.line.visible = true;
    t.life = 0.05;
  }

  /** A railgun beam: a bright line that fades out over half a second. */
  beam(from: THREE.Vector3, to: THREE.Vector3, color = 0x3fe0ff) {
    const len = from.distanceTo(to);
    const geo = new THREE.CylinderGeometry(0.035, 0.035, len, 6, 1, true);
    geo.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    mesh.position.copy(from).lerp(to, 0.5);
    mesh.lookAt(to);
    this.scene.add(mesh);
    this.beams.push({ mesh, life: 0.5 });
    this.flash(to, 0.8, 0.12, color);
  }

  /** Kill effects (cosmetics): confetti, a lightning bolt, a fireball or a black hole at a point. */
  killFx(kind: string, at: THREE.Vector3) {
    const p = at.clone();
    if (kind === 'confetti') {
      const cols = [0xff3a3a, 0xffd24a, 0x3aff8a, 0x3ab0ff, 0xff3fd0];
      for (let i = 0; i < 60; i++) {
        const v = new THREE.Vector3((Math.random() - 0.5) * 8, 4 + Math.random() * 6, (Math.random() - 0.5) * 8);
        this.sparks.emit(p.clone().setY(p.y + 1.2), v, 1.2 + Math.random(), 0.12, cols[i % cols.length], 9, 0);
      }
    } else if (kind === 'lightning') {
      const pts: THREE.Vector3[] = [];
      let x = p.x;
      let z = p.z;
      for (let y = p.y + 40; y > p.y; y -= 3) {
        x += (Math.random() - 0.5) * 2;
        z += (Math.random() - 0.5) * 2;
        pts.push(new THREE.Vector3(x, y, z));
      }
      pts.push(p.clone());
      for (let i = 0; i < pts.length - 1; i++) this.beam(pts[i], pts[i + 1], 0xbfe6ff);
      this.flash(p, 3, 0.25, 0xbfe6ff);
    } else if (kind === 'fire') {
      this.explosion(p.clone().setY(p.y + 1), true, 0xff6a1a);
      for (let i = 0; i < 30; i++) this.sparks.emit(p.clone().setY(p.y + 0.5), new THREE.Vector3((Math.random() - 0.5) * 3, 3 + Math.random() * 5, (Math.random() - 0.5) * 3), 1, 0.25, 0xff8a2a, -2, 2);
    } else if (kind === 'void') {
      for (let i = 0; i < 70; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = 2 + Math.random() * 2;
        const from = p.clone().add(new THREE.Vector3(Math.cos(a) * r, 1 + Math.random() * 1.5, Math.sin(a) * r));
        const v = p.clone().setY(p.y + 1.2).sub(from).multiplyScalar(2.2);
        this.sparks.emit(from, v, 0.5, 0.14, i % 2 ? 0x8a3aff : 0x111111, 0, 1);
      }
      this.flash(p.clone().setY(p.y + 1.2), 2, 0.4, 0x8a3aff);
    }
  }

  impact(point: THREE.Vector3, normal: THREE.Vector3) {
    const d = this.decals[this.decalIdx];
    this.decalIdx = (this.decalIdx + 1) % this.decals.length;
    d.position.copy(point).addScaledVector(normal, 0.01);
    d.lookAt(this.tmp.copy(point).add(normal));
    d.rotateZ(Math.random() * Math.PI);
    d.visible = true;
    for (let i = 0; i < 7; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 4, Math.random() * 3, (Math.random() - 0.5) * 4).addScaledVector(normal, 3);
      this.sparks.emit(point, v, 0.25 + Math.random() * 0.2, 0.05, 0xffc070, 12, 1);
    }
    this.smoke.emit(point.clone().addScaledVector(normal, 0.05), normal.clone().multiplyScalar(0.6), 0.6, 0.35, 0x8a8f96, -0.3, 2);
  }

  hit(point: THREE.Vector3, color: number) {
    for (let i = 0; i < 14; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.2) * 7, (Math.random() - 0.5) * 9);
      this.sparks.emit(point, v, 0.3 + Math.random() * 0.25, 0.08, i % 3 === 0 ? 0xffffff : color, 14, 2);
    }
    this.flash(point, 0.4, 0.08, color);
  }

  explosion(point: THREE.Vector3, big: boolean, color: number) {
    const n = big ? 90 : 45;
    const speed = big ? 16 : 11;
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.3, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.3 + Math.random()));
      this.sparks.emit(point, v, 0.5 + Math.random() * 0.6, big ? 0.16 : 0.11, i % 4 === 0 ? color : 0xffb050, 12, 1.2);
    }
    for (let i = 0; i < (big ? 14 : 7); i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2);
      this.smoke.emit(point, v, 1.2 + Math.random(), big ? 1.6 : 1.0, 0x2a2c30, -0.5, 1.2);
    }
    this.flash(point, big ? 3.2 : 1.8, big ? 0.3 : 0.2, 0xffb060);
  }

  sparksAt(point: THREE.Vector3, color: number, n = 3) {
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3((Math.random() - 0.5) * 5, Math.random() * 4, (Math.random() - 0.5) * 5);
      this.sparks.emit(point, v, 0.3 + Math.random() * 0.3, 0.06, color, 12, 1);
    }
  }

  /** A small grey puff for rocket trails. */
  smokePuff(point: THREE.Vector3) {
    this.smoke.emit(point, new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.3, (Math.random() - 0.5) * 0.4), 0.9, 0.5, 0xbfc3c8, -0.2, 1.5);
  }

  trail(point: THREE.Vector3, color: number, size = 0.18) {
    this.sparks.emit(point, new THREE.Vector3(0, 0, 0), 0.25, size, color, 0, 0);
  }

  private flash(point: THREE.Vector3, scale: number, life: number, color: number) {
    const f = this.flashes.find((x) => x.life <= 0) ?? this.flashes[0];
    f.mesh.position.copy(point);
    f.life = f.maxLife = life;
    f.scale = scale;
    (f.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
    f.mesh.visible = true;
  }

  update(dt: number) {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, b.life / 0.5) * 0.9;
      b.mesh.scale.x = b.mesh.scale.y = 1 + (0.5 - b.life) * 3;
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        b.mesh.geometry.dispose();
        this.beams.splice(i, 1);
      }
    }
    this.sparks.update(dt);
    this.smoke.update(dt);
    for (const t of this.tracers) {
      if (t.life > 0) {
        t.life -= dt;
        (t.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, t.life / 0.05) * 0.8;
        if (t.life <= 0) t.line.visible = false;
      }
    }
    for (const f of this.flashes) {
      if (f.life > 0) {
        f.life -= dt;
        const k = Math.max(0, f.life / f.maxLife);
        f.mesh.scale.setScalar(f.scale * (1.2 - k * 0.6));
        (f.mesh.material as THREE.MeshBasicMaterial).opacity = k * 0.9;
        if (f.life <= 0) f.mesh.visible = false;
      }
    }
  }

  clear() {
    this.sparks.clear();
    this.smoke.clear();
    for (const d of this.decals) d.visible = false;
    for (const t of this.tracers) t.line.visible = false;
    for (const f of this.flashes) {
      f.life = 0;
      f.mesh.visible = false;
    }
    void this.scene;
  }
}
