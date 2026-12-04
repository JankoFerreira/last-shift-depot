import type { World } from '../World';
import type { Placed } from './Placeables';
import { SHOP_BY_ID } from './shop';

export interface MapPlayer {
  x: number;
  z: number;
  yaw: number;
  name: string;
  color: string;
  me: boolean;
}

const TRAP_COLOR: Record<string, string> = { mine: '#ff4050', wire: '#ffb21a', bear: '#c9ccd1', spikes: '#b07a3a', stash: '#ffb21a' };

/**
 * A top-down map of a battle field: terrain shading, water, buildings and trees drawn once,
 * then traps, structures and players drawn on top whenever the map is shown.
 */
export class MapView {
  readonly size = 512;
  private base: HTMLCanvasElement;
  private half: number;

  constructor(world: World) {
    this.half = world.half;
    this.base = document.createElement('canvas');
    this.base.width = this.base.height = this.size;
    const ctx = this.base.getContext('2d')!;
    const img = ctx.createImageData(this.size, this.size);
    const t = world.def.terrain;
    for (let j = 0; j < this.size; j++)
      for (let i = 0; i < this.size; i++) {
        const x = this.toWorld(i);
        const z = this.toWorld(j);
        let r = 74;
        let g = 104;
        let b = 52;
        if (t) {
          const h = t.height(x, z);
          const e = t.height(x + 1.5, z) - t.height(x - 1.5, z) + t.height(x, z + 1.5) - t.height(x, z - 1.5);
          if (h < 0) {
            const d = Math.min(1, -h / 2);
            r = 40 - d * 15;
            g = 92 - d * 20;
            b = 112 - d * 10;
          } else if (h < 0.8) {
            r = 170;
            g = 156;
            b = 112;
          } else if (h > 22) {
            const k = Math.min(1, (h - 22) / 20);
            r = 110 + k * 20;
            g = 104 + k * 16;
            b = 92 + k * 16;
          } else {
            const k = h / 22;
            r = 70 + k * 40;
            g = 104 - k * 4;
            b = 50 + k * 30;
          }
          // hill shading from the north-west
          const shade = Math.max(-40, Math.min(40, -e * 9));
          r += shade;
          g += shade;
          b += shade;
        }
        const k = (j * this.size + i) * 4;
        img.data[k] = r;
        img.data[k + 1] = g;
        img.data[k + 2] = b;
        img.data[k + 3] = 255;
      }
    ctx.putImageData(img, 0, 0);
    // buildings, rocks and trees from the colliders
    for (const c of world.colliders) {
      const w = c.max.x - c.min.x;
      const d = c.max.z - c.min.z;
      if (w > 40 || d > 40) continue;
      const small = w < 1.2 && d < 1.2;
      ctx.fillStyle = small ? 'rgba(30,60,30,0.85)' : 'rgba(40,36,34,0.75)';
      const px = this.toMap(c.min.x);
      const pz = this.toMap(c.min.z);
      const sw = Math.max(small ? 2.5 : 1.5, (w / (this.half * 2)) * this.size);
      const sd = Math.max(small ? 2.5 : 1.5, (d / (this.half * 2)) * this.size);
      if (small) {
        ctx.beginPath();
        ctx.arc(px + sw / 2, pz + sd / 2, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else ctx.fillRect(px, pz, sw, sd);
    }
  }

  toWorld(p: number) {
    return (p / this.size) * this.half * 2 - this.half;
  }
  toMap(v: number) {
    return ((v + this.half) / (this.half * 2)) * this.size;
  }

  /** Draw the map into a visible canvas. */
  draw(canvas: HTMLCanvasElement, placed: Placed[], players: MapPlayer[], opts: { traps: 'all' | 'mine' | 'none'; me: string; centre: { x: number; z: number }; lava?: { x: number; z: number; r: number }; marks?: { x: number; z: number }[] }) {
    if (canvas.width !== this.size) canvas.width = canvas.height = this.size;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(this.base, 0, 0);
    const s = this.size / (this.half * 2);
    // the loot centre and the lava
    ctx.strokeStyle = 'rgba(255,178,26,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(this.toMap(opts.centre.x), this.toMap(opts.centre.z), Math.max(6, 12 * s), 0, Math.PI * 2);
    ctx.stroke();
    if (opts.lava) {
      ctx.fillStyle = 'rgba(255,90,20,0.9)';
      ctx.beginPath();
      ctx.arc(this.toMap(opts.lava.x), this.toMap(opts.lava.z), Math.max(3, opts.lava.r * s), 0, Math.PI * 2);
      ctx.fill();
    }
    // buried treasure: a red X
    for (const m of opts.marks ?? []) {
      const mx = this.toMap(m.x);
      const mz = this.toMap(m.z);
      const r = Math.max(5, this.size / 60);
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(mx - r, mz - r); ctx.lineTo(mx + r, mz + r); ctx.moveTo(mx + r, mz - r); ctx.lineTo(mx - r, mz + r);
      ctx.stroke();
      ctx.strokeStyle = '#ff3b30';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }
    // structures everyone can see; traps depending on the moment
    for (const p of placed) {
      if (!p.alive) continue;
      const kind = SHOP_BY_ID[p.item].kind;
      const mx = this.toMap(p.x);
      const mz = this.toMap(p.z);
      if (kind === 'build') {
        const [hx, hz] = SHOP_BY_ID[p.item].half;
        const [fx, fz] = p.rot % 2 ? [hz, hx] : [hx, hz];
        ctx.fillStyle = 'rgba(122,98,72,0.95)';
        ctx.fillRect(mx - Math.max(2, fx * s), mz - Math.max(2, fz * s), Math.max(4, fx * 2 * s), Math.max(4, fz * 2 * s));
        continue;
      }
      const show = opts.traps === 'all' || (p.owner === opts.me && opts.traps !== 'none') || (kind === 'stash' && p.owner === opts.me);
      if (!show) continue;
      ctx.fillStyle = TRAP_COLOR[p.item] ?? '#fff';
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (p.item === 'wire') {
        const along = p.rot % 2 === 0;
        ctx.lineWidth = 3;
        ctx.strokeStyle = TRAP_COLOR.wire;
        ctx.moveTo(mx - (along ? 2.5 * s + 3 : 0), mz - (along ? 0 : 2.5 * s + 3));
        ctx.lineTo(mx + (along ? 2.5 * s + 3 : 0), mz + (along ? 0 : 2.5 * s + 3));
        ctx.stroke();
      } else {
        // an X marks the spot
        ctx.arc(mx, mz, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }
    // players: a dot with a facing tick and a name
    ctx.font = 'bold 12px Rajdhani, system-ui, sans-serif';
    ctx.textAlign = 'center';
    for (const p of players) {
      const mx = this.toMap(p.x);
      const mz = this.toMap(p.z);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(mx, mz, p.me ? 6 : 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(mx, mz);
      ctx.lineTo(mx - Math.sin(p.yaw) * 11, mz - Math.cos(p.yaw) * 11);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.lineWidth = 3;
      const label = p.me ? 'YOU' : p.name;
      ctx.strokeText(label, mx, mz - 10);
      ctx.fillText(label, mx, mz - 10);
    }
  }
}
