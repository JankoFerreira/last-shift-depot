// Night and storm versions of every battle map (the host's unlock, bought in the store).
import * as THREE from 'three';
import type { Game } from '../Game';
import { emberEnv } from './emberIsland';

export interface Weather {
  update(dt: number): void;
}

export function applyWeather(g: Game, variant: string | undefined): Weather | null {
  if (variant !== 'night' && variant !== 'storm') return null;
  const scene = g.scene;
  const night = variant === 'night';
  // dim everything the map built
  scene.traverse((o) => {
    const l = o as THREE.Light;
    if (l.isLight) l.intensity *= night ? 0.12 : 0.42;
  });
  const fogCol = new THREE.Color(night ? 0x070b14 : 0x3c454c);
  const fog = scene.fog as THREE.FogExp2 | null;
  if (fog) {
    fog.color.copy(fogCol);
    fog.density *= night ? 1.15 : 1.9;
  }
  scene.background = fogCol.clone();
  const sky = emberEnv.sky?.material as THREE.ShaderMaterial | undefined;
  if (sky?.uniforms?.zenith) {
    sky.uniforms.zenith.value.set(night ? 0x02040a : 0x2e353c);
    sky.uniforms.horizon.value.copy(fogCol);
    sky.uniforms.glow.value = night ? 0 : 0;
  }
  // moonlight, or a dark storm sky
  const fill = new THREE.HemisphereLight(night ? 0x5a78b8 : 0x9aa6b2, night ? 0x0a0c14 : 0x2a2e30, night ? 0.32 : 0.45);
  scene.add(fill);
  const moon = new THREE.DirectionalLight(night ? 0x9ab8ff : 0xb8c4cc, night ? 0.35 : 0.3);
  moon.position.set(60, 120, -40);
  scene.add(moon);
  // your torch: a spotlight that follows your view
  const torch = new THREE.SpotLight(0xfff2d8, night ? 26 : 10, 60, 0.42, 0.5, 1.4);
  scene.add(torch);
  scene.add(torch.target);
  g.renderer.toneMappingExposure = Math.max(g.renderer.toneMappingExposure, night ? 1.0 : 0.9);

  // rain for storms
  let rain: THREE.LineSegments | null = null;
  if (!night) {
    const N = 2200;
    const pos = new Float32Array(N * 6);
    for (let i = 0; i < N; i++) {
      const x = (Math.random() - 0.5) * 70;
      const y = Math.random() * 30;
      const z = (Math.random() - 0.5) * 70;
      pos.set([x, y, z, x + 0.1, y - 0.7, z], i * 6);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    rain = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xaab8c4, transparent: true, opacity: 0.45 }));
    rain.frustumCulled = false;
    scene.add(rain);
  }
  let boltT = 4 + Math.random() * 6;
  let flashT = 0;
  const flashBase = fill.intensity;
  const cam = new THREE.Vector3();
  const dir = new THREE.Vector3();
  return {
    update(dt: number) {
      g.camera.getWorldPosition(cam);
      g.camera.getWorldDirection(dir);
      torch.position.copy(cam).addScaledVector(dir, 0.3).add(new THREE.Vector3(0, -0.2, 0));
      torch.target.position.copy(cam).addScaledVector(dir, 10);
      if (rain) {
        const a = rain.geometry.attributes.position as THREE.BufferAttribute;
        const fall = 24 * dt;
        for (let i = 0; i < a.count; i += 2) {
          let y = a.getY(i) - fall;
          let x = a.getX(i);
          let z = a.getZ(i);
          if (y < cam.y - 8) y += 30;
          if (x - cam.x > 35) x -= 70;
          if (x - cam.x < -35) x += 70;
          if (z - cam.z > 35) z -= 70;
          if (z - cam.z < -35) z += 70;
          a.setXYZ(i, x, y, z);
          a.setXYZ(i + 1, x + 0.1, y - 0.7, z);
        }
        a.needsUpdate = true;
        // lightning
        boltT -= dt;
        if (boltT <= 0) {
          boltT = 6 + Math.random() * 12;
          flashT = 0.35;
          setTimeout(() => g.audio.play('thunder', { volume: 0.7 }), 300 + Math.random() * 1500);
        }
        if (flashT > 0) {
          flashT -= dt;
          const k = flashT > 0.2 || (flashT > 0.05 && flashT < 0.12) ? 1 : 0;
          fill.intensity = flashBase + k * 3.5;
          (scene.background as THREE.Color).copy(fogCol).lerp(new THREE.Color(0xdfe8ff), k * 0.6);
        } else {
          fill.intensity = flashBase;
          (scene.background as THREE.Color).copy(fogCol);
        }
      }
    },
  };
}
