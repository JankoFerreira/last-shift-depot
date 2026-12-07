// Camouflage patterns for player skins and gun skins, painted once into canvas textures.
import * as THREE from 'three';

export type Pattern = 'plain' | 'metal' | 'camo' | 'stripes' | 'digital' | 'splinter' | 'multicam' | 'urban' | 'hex';

export interface SkinColors {
  armor: number;
  visor: number;
  accent?: number;
  pattern?: Pattern;
  /** extra camo colours, darkest last */
  palette?: number[];
  /** slowly shifting colours (crate exclusives, Dark Matter) */
  animated?: boolean;
}

const cache = new Map<string, THREE.CanvasTexture>();
const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

/** A seeded random so every player sees the same camo. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

function seedOf(c: SkinColors) {
  return (c.armor * 31 + (c.palette ?? []).reduce((a, b) => a * 7 + b, 0) + (c.pattern ?? '').length * 977) >>> 0;
}

/** The pattern texture for a skin, or null for plain colours. Cached per skin. */
export function patternTexture(c: SkinColors | null | undefined): THREE.CanvasTexture | null {
  if (!c || !c.pattern || c.pattern === 'plain' || c.pattern === 'metal') return null;
  const key = `${c.pattern}|${c.armor}|${(c.palette ?? []).join(',')}|${c.accent ?? ''}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const x = cv.getContext('2d')!;
  const r = rng(seedOf(c));
  const pal = c.palette?.length ? c.palette : [shade(c.armor, 0.75), shade(c.armor, 0.5)];
  x.fillStyle = hex(c.armor);
  x.fillRect(0, 0, S, S);
  // draw anything that crosses an edge on the other side too, so the texture tiles
  const wrap = (draw: (ox: number, oy: number) => void) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) draw(ox, oy);
  };
  if (c.pattern === 'camo' || c.pattern === 'multicam') {
    const blobs = c.pattern === 'multicam' ? 26 : 18;
    pal.forEach((col, li) => {
      x.fillStyle = hex(col);
      for (let i = 0; i < blobs - li * 4; i++) {
        const cx = r() * S;
        const cy = r() * S;
        const rad = (c.pattern === 'multicam' ? 10 : 16) + r() * 26 - li * 4;
        const pts = 9;
        const shape: [number, number][] = [];
        for (let k = 0; k < pts; k++) {
          const a = (k / pts) * Math.PI * 2;
          const rr = rad * (0.55 + r() * 0.7);
          shape.push([Math.cos(a) * rr * 1.4, Math.sin(a) * rr]);
        }
        wrap((ox, oy) => {
          x.beginPath();
          shape.forEach(([px, py], k) => (k ? x.lineTo(cx + px + ox, cy + py + oy) : x.moveTo(cx + px + ox, cy + py + oy)));
          x.closePath();
          x.fill();
        });
      }
    });
  } else if (c.pattern === 'stripes') {
    x.fillStyle = hex(c.accent ?? pal[pal.length - 1]);
    for (let i = 0; i < 14; i++) {
      const y0 = r() * S;
      const th = 5 + r() * 9;
      wrap((ox, oy) => {
        x.beginPath();
        x.moveTo(ox, y0 + oy);
        for (let px = 0; px <= S; px += 16) x.lineTo(px + ox, y0 + oy + Math.sin(px / 30 + i) * 10 + (r() - 0.5) * 6);
        for (let px = S; px >= 0; px -= 16) x.lineTo(px + ox, y0 + oy + th + Math.sin(px / 30 + i) * 8);
        x.closePath();
        x.fill();
      });
    }
  } else if (c.pattern === 'digital') {
    const px = 8;
    const n = S / px;
    // clustered pixels: a few seeds that grow into clumps
    pal.forEach((col, li) => {
      x.fillStyle = hex(col);
      for (let i = 0; i < 60 - li * 15; i++) {
        let gx = Math.floor(r() * n);
        let gy = Math.floor(r() * n);
        const len = 4 + Math.floor(r() * 10);
        for (let k = 0; k < len; k++) {
          x.fillRect(((gx % n) + n) % n * px, ((gy % n) + n) % n * px, px, px);
          if (r() < 0.5) gx += r() < 0.5 ? 1 : -1;
          else gy += r() < 0.5 ? 1 : -1;
        }
      }
    });
  } else if (c.pattern === 'splinter') {
    pal.forEach((col, li) => {
      x.fillStyle = hex(col);
      for (let i = 0; i < 16 - li * 3; i++) {
        const cx = r() * S;
        const cy = r() * S;
        const a = -0.6 + r() * 0.3;
        const len = 40 + r() * 70;
        const wid = 10 + r() * 22;
        wrap((ox, oy) => {
          x.save();
          x.translate(cx + ox, cy + oy);
          x.rotate(a);
          x.beginPath();
          x.moveTo(-len / 2, 0);
          x.lineTo(len / 2, -wid / 2);
          x.lineTo(len / 2 - wid, wid / 2);
          x.closePath();
          x.fill();
          x.restore();
        });
      }
    });
  } else if (c.pattern === 'urban') {
    pal.forEach((col, li) => {
      x.fillStyle = hex(col);
      for (let i = 0; i < 26 - li * 6; i++) {
        const w = 14 + r() * 40;
        const h = 8 + r() * 26;
        const cx = r() * S;
        const cy = r() * S;
        wrap((ox, oy) => x.fillRect(cx + ox, cy + oy, w, h));
      }
    });
  } else if (c.pattern === 'hex') {
    const R = 14;
    const h = R * Math.sqrt(3);
    for (let row = -1; row < S / h + 1; row++)
      for (let col = -1; col < S / (R * 1.5) + 1; col++) {
        const cx = col * R * 1.5;
        const cy = row * h + (col % 2 ? h / 2 : 0);
        const pick = r();
        x.fillStyle = hex(pick < 0.5 ? c.armor : pal[Math.floor(r() * pal.length)]);
        x.beginPath();
        for (let k = 0; k < 6; k++) x.lineTo(cx + Math.cos((k * Math.PI) / 3) * (R - 1.5), cy + Math.sin((k * Math.PI) / 3) * (R - 1.5));
        x.closePath();
        x.fill();
      }
    if (c.accent !== undefined) {
      x.strokeStyle = hex(c.accent);
      x.globalAlpha = 0.55;
      x.lineWidth = 1.2;
      for (let row = -1; row < S / h + 1; row++)
        for (let col = -1; col < S / (R * 1.5) + 1; col++) {
          const cx = col * R * 1.5;
          const cy = row * h + (col % 2 ? h / 2 : 0);
          x.beginPath();
          for (let k = 0; k <= 6; k++) x.lineTo(cx + Math.cos((k * Math.PI) / 3) * R, cy + Math.sin((k * Math.PI) / 3) * R);
          x.stroke();
        }
      x.globalAlpha = 1;
    }
  }
  // a little grime so it doesn't look printed
  const img = x.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (r() - 0.5) * 14;
    img.data[i] += n;
    img.data[i + 1] += n;
    img.data[i + 2] += n;
  }
  x.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  cache.set(key, tex);
  return tex;
}

export function shade(c: number, k: number) {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((c >> 8) & 255) * k));
  const b = Math.min(255, Math.round((c & 255) * k));
  return (r << 16) | (g << 8) | b;
}

/** A CSS background for store swatches that matches the texture. */
export function swatchUrl(c: SkinColors): string | null {
  const t = patternTexture(c);
  return t ? (t.image as HTMLCanvasElement).toDataURL() : null;
}

/** Paint a weapon model with a gun skin (first person or held by another player). */
export function paintWeapon(group: THREE.Object3D, skin: SkinColors | null) {
  const tex = patternTexture(skin);
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
    const role = mat?.userData?.role;
    if (!role) return;
    if (!mat.userData.orig) mat.userData.orig = { color: mat.color.getHex(), emissive: mat.emissive.getHex(), metalness: mat.metalness, roughness: mat.roughness, map: mat.map };
    const o0 = mat.userData.orig;
    const reset = () => {
      mat.color.setHex(o0.color);
      mat.emissive.setHex(o0.emissive);
      mat.metalness = o0.metalness;
      mat.roughness = o0.roughness;
      mat.map = o0.map;
    };
    reset();
    if (!skin) {
      mat.needsUpdate = true;
      return;
    }
    if (role === 'polymer' || role === 'frame') {
      mat.color.setHex(tex ? 0xffffff : skin.armor);
      mat.map = tex;
      mat.metalness = skin.pattern === 'metal' ? 0.95 : o0.metalness;
      mat.roughness = skin.pattern === 'metal' ? 0.22 : o0.roughness;
    } else if (role === 'accent') mat.emissive.setHex(skin.visor);
    else if (role === 'dark' && skin.pattern === 'metal') mat.color.setHex(skin.armor).multiplyScalar(0.8);
    mat.needsUpdate = true;
  });
}
