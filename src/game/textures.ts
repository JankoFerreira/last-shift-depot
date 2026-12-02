import * as THREE from 'three';

// All textures are generated procedurally at startup so the game ships with
// zero external asset downloads.

type Draw = (ctx: CanvasRenderingContext2D, w: number, h: number) => void;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvasTex(w: number, h: number, draw: Draw, opts: { repeat?: [number, number]; srgb?: boolean } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  draw(ctx, w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (opts.repeat) t.repeat.set(opts.repeat[0], opts.repeat[1]);
  t.colorSpace = opts.srgb === false ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed: number, alpha = 0.08) {
  const r = rng(seed);
  for (let i = 0; i < amount; i++) {
    const v = Math.floor(r() * 255);
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha})`;
    const s = 1 + r() * 3;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

export function concreteTexture() {
  return canvasTex(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#55585c';
      ctx.fillRect(0, 0, w, h);
      const r = rng(7);
      // large blotches
      for (let i = 0; i < 60; i++) {
        const v = 70 + Math.floor(r() * 40);
        ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.18)`;
        ctx.beginPath();
        ctx.arc(r() * w, r() * h, 20 + r() * 70, 0, Math.PI * 2);
        ctx.fill();
      }
      noise(ctx, w, h, 9000, 3, 0.1);
      // expansion joints
      ctx.strokeStyle = 'rgba(20,20,22,0.7)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 1);
      ctx.lineTo(w, 1);
      ctx.moveTo(1, 0);
      ctx.lineTo(1, h);
      ctx.stroke();
      // cracks
      ctx.strokeStyle = 'rgba(25,25,28,0.55)';
      ctx.lineWidth = 1.2;
      for (let i = 0; i < 6; i++) {
        let x = r() * w;
        let y = r() * h;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let j = 0; j < 12; j++) {
          x += (r() - 0.5) * 30;
          y += (r() - 0.5) * 30;
          ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      // oil stains
      for (let i = 0; i < 5; i++) {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 50);
        g.addColorStop(0, 'rgba(15,14,12,0.35)');
        g.addColorStop(1, 'rgba(15,14,12,0)');
        ctx.save();
        ctx.translate(r() * w, r() * h);
        ctx.scale(1, 0.6 + r() * 0.6);
        ctx.fillStyle = g;
        ctx.fillRect(-50, -50, 100, 100);
        ctx.restore();
      }
    },
    { repeat: [16, 16] },
  );
}

// Roughness map with puddles: dark = glossy (wet), bright = rough.
export function puddleRoughness() {
  return canvasTex(
    1024,
    1024,
    (ctx, w, h) => {
      ctx.fillStyle = 'rgb(150,150,150)';
      ctx.fillRect(0, 0, w, h);
      const r = rng(42);
      for (let i = 0; i < 90; i++) {
        const x = r() * w;
        const y = r() * h;
        const rad = 25 + r() * 110;
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, 'rgba(48,48,48,1)');
        g.addColorStop(0.55, 'rgba(58,58,58,0.95)');
        g.addColorStop(1, 'rgba(58,58,58,0)');
        ctx.fillStyle = g;
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(1 + r(), 0.5 + r() * 0.6);
        ctx.translate(-x, -y);
        ctx.beginPath();
        ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      noise(ctx, w, h, 20000, 9, 0.12);
    },
    { repeat: [3, 3], srgb: false },
  );
}

export function containerTexture(base: string, seed: number) {
  return canvasTex(512, 256, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    // corrugation
    for (let x = 0; x < w; x += 16) {
      const g = ctx.createLinearGradient(x, 0, x + 16, 0);
      g.addColorStop(0, 'rgba(0,0,0,0.35)');
      g.addColorStop(0.35, 'rgba(255,255,255,0.10)');
      g.addColorStop(0.65, 'rgba(255,255,255,0.03)');
      g.addColorStop(1, 'rgba(0,0,0,0.35)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 16, h);
    }
    const r = rng(seed);
    // rust streaks
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(${90 + r() * 40},${40 + r() * 20},20,${0.08 + r() * 0.15})`;
      const x = r() * w;
      ctx.fillRect(x, r() * h * 0.3, 2 + r() * 4, 20 + r() * 120);
    }
    noise(ctx, w, h, 4000, seed, 0.08);
    // frame
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 10;
    ctx.strokeRect(0, 0, w, h);
    // ID stencil
    ctx.fillStyle = 'rgba(235,235,225,0.75)';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(`LSFU ${Math.floor(100000 + r() * 899999)}`, 28, 46);
    ctx.font = 'bold 14px monospace';
    ctx.fillText('MAX GROSS 30480 KG', 28, 68);
  });
}

export function wallTexture() {
  return canvasTex(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#3d4248';
      ctx.fillRect(0, 0, w, h);
      // corrugated cladding
      for (let x = 0; x < w; x += 24) {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(x, 0, 4, h);
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(x + 8, 0, 6, h);
      }
      const r = rng(11);
      for (let i = 0; i < 30; i++) {
        ctx.fillStyle = `rgba(20,22,25,${0.1 + r() * 0.2})`;
        ctx.fillRect(r() * w, r() * h, 3, 40 + r() * 200);
      }
      noise(ctx, w, h, 5000, 5, 0.06);
    },
    { repeat: [8, 2] },
  );
}

export function rollerDoorTexture() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#6b6e72';
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 12) {
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(0, y, w, 2);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, y + 3, w, 3);
    }
    noise(ctx, w, h, 2500, 21, 0.08);
  });
}

export function woodTexture() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#7a5b37';
    ctx.fillRect(0, 0, w, h);
    const r = rng(17);
    for (let y = 0; y < h; y += 42) {
      ctx.fillStyle = `rgba(${100 + r() * 30},${70 + r() * 20},${40 + r() * 15},1)`;
      ctx.fillRect(0, y + 2, w, 38);
      for (let i = 0; i < 30; i++) {
        ctx.fillStyle = `rgba(50,35,20,${0.15 + r() * 0.2})`;
        ctx.fillRect(0, y + 2 + r() * 38, w, 1);
      }
      ctx.fillStyle = 'rgba(30,20,10,0.8)';
      ctx.fillRect(0, y, w, 3);
    }
    ctx.strokeStyle = 'rgba(40,28,15,0.9)';
    ctx.lineWidth = 10;
    ctx.strokeRect(0, 0, w, h);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(w, h);
    ctx.stroke();
    noise(ctx, w, h, 2000, 4, 0.08);
  });
}

export function hazardTexture() {
  return canvasTex(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#e8b416';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#141414';
    for (let x = -h; x < w + h; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x + 24, h);
      ctx.lineTo(x + 24 + h, 0);
      ctx.lineTo(x + h, 0);
      ctx.fill();
    }
    noise(ctx, w, h, 1500, 8, 0.12);
  });
}

export function barrierTexture() {
  return canvasTex(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#8d8a84';
    ctx.fillRect(0, 0, w, h);
    noise(ctx, w, h, 4000, 31, 0.12);
    ctx.fillStyle = '#d23a1e';
    ctx.fillRect(0, h * 0.18, w, h * 0.14);
    ctx.fillStyle = '#e6e6e6';
    ctx.fillRect(0, h * 0.32, w, h * 0.1);
  });
}

export function fenceTexture() {
  return canvasTex(
    128,
    128,
    (ctx, w, h) => {
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = 'rgba(170,175,180,1)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(w, h);
      ctx.moveTo(w, 0);
      ctx.lineTo(0, h);
      ctx.stroke();
    },
    { repeat: [40, 5] },
  );
}

export function flareTexture() {
  return canvasTex(128, 128, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.2, 'rgba(255,230,170,0.9)');
    g.addColorStop(0.5, 'rgba(255,150,40,0.35)');
    g.addColorStop(1, 'rgba(255,120,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

export function muzzleTexture() {
  return canvasTex(128, 128, (ctx, w, h) => {
    ctx.translate(w / 2, h / 2);
    const r = rng(77);
    for (let i = 0; i < 9; i++) {
      ctx.save();
      ctx.rotate((i / 9) * Math.PI * 2 + r() * 0.3);
      const len = 30 + r() * 30;
      const g = ctx.createLinearGradient(0, 0, len, 0);
      g.addColorStop(0, 'rgba(255,250,220,1)');
      g.addColorStop(0.4, 'rgba(255,190,80,0.8)');
      g.addColorStop(1, 'rgba(255,120,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(len, 0);
      ctx.lineTo(0, 5);
      ctx.fill();
      ctx.restore();
    }
    const g2 = ctx.createRadialGradient(0, 0, 0, 0, 0, 26);
    g2.addColorStop(0, 'rgba(255,255,240,1)');
    g2.addColorStop(1, 'rgba(255,200,100,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(-30, -30, 60, 60);
  });
}

export function decalTexture() {
  return canvasTex(64, 64, (ctx, w, h) => {
    const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    g.addColorStop(0, 'rgba(5,5,5,1)');
    g.addColorStop(0.25, 'rgba(15,15,15,0.95)');
    g.addColorStop(0.5, 'rgba(40,40,40,0.4)');
    g.addColorStop(1, 'rgba(40,40,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

export function medkitTexture() {
  return canvasTex(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#e9ecef';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#18c25a';
    ctx.fillRect(w * 0.38, h * 0.15, w * 0.24, h * 0.7);
    ctx.fillRect(w * 0.15, h * 0.38, w * 0.7, h * 0.24);
    ctx.strokeStyle = '#9aa0a6';
    ctx.lineWidth = 6;
    ctx.strokeRect(0, 0, w, h);
  });
}

export function grassTexture() {
  return canvasTex(
    512,
    512,
    (ctx, w, h) => {
      ctx.fillStyle = '#4d5a2c';
      ctx.fillRect(0, 0, w, h);
      const r = rng(91);
      for (let i = 0; i < 70; i++) {
        const c = r() < 0.5 ? `rgba(110,98,52,${0.15 + r() * 0.2})` : `rgba(40,62,26,${0.2 + r() * 0.25})`;
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(r() * w, r() * h, 20 + r() * 80, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 14000; i++) {
        const g = 60 + Math.floor(r() * 70);
        ctx.strokeStyle = `rgba(${g * 0.8},${g + 20},${g * 0.45},${0.25 + r() * 0.35})`;
        ctx.lineWidth = 1;
        const x = r() * w;
        const y = r() * h;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (r() - 0.5) * 3, y - 3 - r() * 5);
        ctx.stroke();
      }
    },
    { repeat: [30, 30] },
  );
}

export function dirtTexture() {
  return canvasTex(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#5e4a36';
      ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, 6000, 33, 0.18);
      const r = rng(5);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = `rgba(40,30,22,${0.15 + r() * 0.2})`;
        ctx.fillRect(r() * w, r() * h, 2 + r() * 6, 2 + r() * 4);
      }
      // tyre ruts
      ctx.fillStyle = 'rgba(30,22,16,0.25)';
      ctx.fillRect(w * 0.25, 0, w * 0.1, h);
      ctx.fillRect(w * 0.65, 0, w * 0.1, h);
    },
    { repeat: [1, 12] },
  );
}

export function barkTexture() {
  return canvasTex(
    128,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#3d2f24';
      ctx.fillRect(0, 0, w, h);
      const r = rng(13);
      for (let i = 0; i < 60; i++) {
        ctx.fillStyle = `rgba(${20 + r() * 30},${16 + r() * 20},${12 + r() * 14},0.6)`;
        ctx.fillRect(r() * w, 0, 1 + r() * 4, h);
      }
      noise(ctx, w, h, 2500, 2, 0.15);
    },
    { repeat: [2, 2] },
  );
}

export function plankTexture(base: string, seed: number) {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    const r = rng(seed);
    for (let x = 0; x < w; x += 32) {
      ctx.fillStyle = `rgba(0,0,0,${0.25 + r() * 0.2})`;
      ctx.fillRect(x, 0, 3, h);
      ctx.fillStyle = `rgba(255,255,255,${r() * 0.06})`;
      ctx.fillRect(x + 4, 0, 26, h);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = `rgba(30,20,12,${0.1 + r() * 0.2})`;
        ctx.fillRect(x + 4 + r() * 24, r() * h, 1, 20 + r() * 80);
      }
    }
    // peeling paint / weathering
    for (let i = 0; i < 30; i++) {
      ctx.fillStyle = `rgba(120,110,95,${0.1 + r() * 0.25})`;
      ctx.fillRect(r() * w, r() * h, 4 + r() * 20, 2 + r() * 10);
    }
    noise(ctx, w, h, 3000, seed, 0.1);
  });
}

export function plasterTexture() {
  return canvasTex(256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#a89c88';
    ctx.fillRect(0, 0, w, h);
    const r = rng(77);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(${70 + r() * 40},${60 + r() * 30},${50 + r() * 20},${0.12 + r() * 0.2})`;
      ctx.beginPath();
      ctx.arc(r() * w, r() * h, 6 + r() * 40, 0, Math.PI * 2);
      ctx.fill();
    }
    // exposed bricks
    for (let i = 0; i < 6; i++) {
      const bx = r() * w;
      const by = r() * h;
      for (let k = 0; k < 8; k++) {
        ctx.fillStyle = `rgba(${120 + r() * 30},${55 + r() * 20},40,0.8)`;
        ctx.fillRect(bx + (k % 4) * 14, by + Math.floor(k / 4) * 8, 12, 6);
      }
    }
    noise(ctx, w, h, 4000, 9, 0.1);
    // grime at the bottom
    const g = ctx.createLinearGradient(0, h * 0.6, 0, h);
    g.addColorStop(0, 'rgba(40,32,24,0)');
    g.addColorStop(1, 'rgba(40,32,24,0.45)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  });
}

export function noiseTexture(seed = 1, size = 256) {
  return canvasTex(
    size,
    size,
    (ctx, w, h) => {
      ctx.fillStyle = 'rgb(128,128,128)';
      ctx.fillRect(0, 0, w, h);
      noise(ctx, w, h, size * size * 0.4, seed, 0.18);
      const r = rng(seed + 1);
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = `rgba(${r() < 0.5 ? 255 : 0},${r() < 0.5 ? 255 : 0},${r() < 0.5 ? 255 : 0},0.08)`;
        ctx.fillRect(r() * w, r() * h, 2 + r() * 30, 1 + r() * 3);
      }
    },
    { srgb: false },
  );
}
