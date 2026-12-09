import * as THREE from 'three';
import type { ArenaDef } from '../arenas';
import { ARENAS } from '../arenas';
import type { WeaponId } from '../weapons';
import { HALF, ISLAND_R, LAKE, S, VOLCANO, buildEmber, emberTerrain, riverZ } from './emberIsland';
import { rng } from './terrain';
import type { AnimalKind } from './Animals';
import { canyonField, frostField, townField } from './biomes';

export type LootKind = 'gun' | 'knife' | 'spear' | 'grenade' | 'ammo' | 'medkit' | 'armor';

export interface LootSpawn {
  kind: LootKind;
  weapon?: WeaponId;
  pos: THREE.Vector3;
  respawn: number; // seconds, 0 = once per match
}

export interface FieldDef {
  id: string;
  name: string;
  blurb: string;
  size: string;
  arena: ArenaDef;
  centre: THREE.Vector3;
  spawns: THREE.Vector3[]; // match start, one per player
  respawns: THREE.Vector3[]; // candidates after a death
  loot: LootSpawn[];
  lava?: { x: number; z: number; r: number; y: number };
  water?: number; // wading slows you below this height
  /** wild animals on this field (default: by field id) */
  animals?: [AnimalKind, number][];
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const NO_OBJECTIVE = { type: 'none' as const, title: 'Last one standing', brief: 'Grab gear at the centre. Three lives each. Last one standing takes the pot.', noun: '', points: [], time: 0, radius: 0 };
const NO_PRESSURE = { weights: { rushers: 1, heavies: 0, robots: 0 }, interval: 99, maxAlive: 0, finale: { rushers: 0, heavies: 0, robots: 0 } };

/** The loot pile at a field's centre: everything worth running in for. */
function centrePile(c: THREE.Vector3): LootSpawn[] {
  const ring: [LootKind, WeaponId | undefined][] = [
    ['gun', 'rifle'],
    ['gun', 'shotgun'],
    ['gun', 'smg'],
    ['gun', 'marksman'],
    ['gun', 'rifle'],
    ['gun', 'shotgun'],
    ['gun', 'smg'],
    ['knife', undefined],
    ['spear', undefined],
    ['knife', undefined],
    ['spear', undefined],
    ['spear', undefined],
    ['gun', 'bazooka'],
    ['gun', 'rpg'],
  ];
  const out: LootSpawn[] = [];
  ring.forEach(([kind, weapon], i) => {
    const a = (i / ring.length) * Math.PI * 2;
    const r = i % 2 ? 4.2 : 6.4;
    out.push({ kind, weapon, pos: v(c.x + Math.cos(a) * r, c.y, c.z + Math.sin(a) * r), respawn: 0 });
  });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    out.push({ kind: i % 2 ? 'ammo' : 'grenade', pos: v(c.x + Math.cos(a) * 2.2, c.y, c.z + Math.sin(a) * 2.2), respawn: 0 });
    out.push({ kind: i % 2 ? 'grenade' : 'ammo', pos: v(c.x + Math.cos(a) * 8.6, c.y, c.z + Math.sin(a) * 8.6), respawn: 0 });
  }
  out.push({ kind: 'medkit', pos: v(c.x, c.y + 0.9, c.z), respawn: 60 });
  // armour plates
  out.push({ kind: 'armor', pos: v(c.x + 3, c.y, c.z + 3), respawn: 50 });
  out.push({ kind: 'armor', pos: v(c.x - 3, c.y, c.z - 3), respawn: 50 });
  return out;
}

// ---------------------------------------------------------------- Ember Island
function emberField(): FieldDef {
  const t = emberTerrain();
  const g = (x: number, z: number) => t.height(x, z);
  const dry = (x: number, z: number) => g(x, z) > 0.8 && t.normal(x, z).y > 0.8 && Math.hypot(x - VOLCANO.x, z - VOLCANO.z) > 75;
  const s = (n: number) => n * S;
  const at = (x: number, z: number, dy = 0) => v(x, g(x, z) + dy, z);

  // starting points spread on a ring, nudged onto dry flat ground
  const spawns: THREE.Vector3[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    for (let r = 150; r < 300; r += 4) {
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (dry(x, z)) {
        spawns.push(at(x, z));
        break;
      }
    }
  }
  const r = rng(99);
  const respawns: THREE.Vector3[] = [];
  while (respawns.length < 60) {
    const x = (r() * 2 - 1) * (HALF - 30);
    const z = (r() * 2 - 1) * (HALF - 30);
    if (Math.hypot(x, z) > 50 && dry(x, z)) respawns.push(at(x, z));
  }

  const loot: LootSpawn[] = [...centrePile(v(0, 2.2, 0))];
  // medkits and ammo around the map
  // the building sites (scaled with the island) each get a medkit and ammo; extras scattered on the open ground
  const scatter: [LootKind, number, number, number][] = [
    ['medkit', s(-58), s(18) + 2.5, 45],
    ['medkit', s(78), s(-8) + 2, 45],
    ['medkit', s(-30), s(30) + 1.5, 45],
    ['medkit', s(-60), s(-44) + 2, 45],
    ['medkit', LAKE.x, LAKE.y + 1, 45],
    ['medkit', s(120), s(30) + 1.5, 45],
    ['medkit', s(-125), s(-30) + 1.5, 45],
    ['medkit', s(20), s(-60) + 2, 45],
    ['medkit', s(-20), s(130) + 1.5, 45],
    ['medkit', s(95), s(40), 45],
    ['medkit', s(-120), s(-10), 45],
    ['medkit', s(20), s(-70) - 10, 45],
    ['armor', s(-58) - 1, s(18) + 1, 60],
    ['armor', s(78) - 1, s(-8) + 1.5, 60],
    ['armor', s(-125) + 1, s(-30) + 1, 60],
    ['armor', s(-20) - 1, s(130) + 1, 60],
    ['ammo', s(-58) + 1, s(18) - 1, 60],
    ['ammo', s(78) + 1, s(-8) - 1.5, 60],
    ['ammo', s(-60) - 1, s(-44) - 1.5, 60],
    ['ammo', s(120) + 1, s(30) - 1, 60],
    ['ammo', s(-125) - 1, s(-30) - 1, 60],
    ['ammo', s(-20) + 1, s(130) - 1, 60],
    ['ammo', s(40), s(50), 60],
    ['ammo', s(-100), s(70), 60],
    ['ammo', s(110), s(10), 60],
    ['ammo', s(-60), s(100), 60],
    ['ammo', s(60), s(-130), 60],
    ['grenade', s(-95), riverZ(s(-95)) - 16, 90],
    ['grenade', s(60), s(-44), 90],
    ['grenade', s(20) + 1, s(-60) - 1.5, 90],
    ['grenade', s(120), s(30) + 1, 90],
  ];
  for (const [kind, x, z, respawn] of scatter) loot.push({ kind, pos: at(x, z), respawn });
  // a few prizes worth the trip
  const tower = (x: number, z: number) => v(x, g(x, z) + 7.2, z);
  loot.push({ kind: 'gun', weapon: 'marksman', pos: tower(s(60), s(-48)), respawn: 0 });
  loot.push({ kind: 'gun', weapon: 'marksman', pos: tower(s(-110), s(30)), respawn: 0 });
  loot.push({ kind: 'gun', weapon: 'rifle', pos: tower(s(85), s(130)), respawn: 0 });
  loot.push({ kind: 'gun', weapon: 'smg', pos: tower(s(-40), s(-80)), respawn: 0 });
  loot.push({ kind: 'gun', weapon: 'shotgun', pos: at(LAKE.x - 1, LAKE.y + 0.5), respawn: 0 });
  loot.push({ kind: 'gun', weapon: 'smg', pos: at(s(78), s(-8) + 0.5), respawn: 0 });
  loot.push({ kind: 'gun', weapon: 'rifle', pos: at(s(-60) + 1, s(-44) - 0.5), respawn: 0 });
  loot.push({ kind: 'gun', weapon: 'shotgun', pos: at(s(-125), s(-30)), respawn: 0 });
  loot.push({ kind: 'gun', weapon: 'rifle', pos: at(s(20), s(-60)), respawn: 0 });
  loot.push({ kind: 'gun', weapon: 'rpg', pos: at(s(-20), s(130)), respawn: 0 });
  loot.push({ kind: 'knife', pos: at(s(-30), s(30) - 1), respawn: 0 });
  loot.push({ kind: 'knife', pos: at(s(120), s(30) - 1), respawn: 0 });
  loot.push({ kind: 'spear', pos: at(s(-90), riverZ(s(-90)) - 15), respawn: 0 });
  loot.push({ kind: 'spear', pos: at(LAKE.x + 1, LAKE.y - ISLAND_R + 3), respawn: 0 });
  loot.push({ kind: 'spear', pos: at(s(34), riverZ(s(34)) - 14), respawn: 0 });

  const arena: ArenaDef = {
    id: 'ember',
    name: 'Ember Island',
    subtitle: 'River, lake island, two mountains and a live volcano',
    half: HALF,
    palette: { bg: 0x9cb0bf, fog: 0x9cb0bf, fogDensity: 0.0022, hemiSky: 0xffffff, hemiGround: 0x444444, hemiIntensity: 0.1, envSky: 0x8fa8c0, lamp: 0xfff1d8, ground: 0x777777, rain: false, daylight: { zenith: 0x4f86c6, horizon: 0xb8cad8, ground: 0x4a5030, sun: 0xfff1d8, dir: new THREE.Vector3(0.55, 0.75, 0.37) } },
    sides: { north: 'none', east: 'none', south: 'none', west: 'none' },
    gates: [],
    playerStart: spawns[0].clone(),
    playerYaw: 0,
    medkit: v(0, 0, 0),
    ammo: v(0, 0, 0),
    objective: NO_OBJECTIVE,
    extraction: v(0, -100, 0),
    extractionLabel: '',
    pressure: NO_PRESSURE,
    sky: 'none',
    terrain: t,
    far: 900,
    exposure: 0.8,
    bloom: 0.2,
    noPickups: true,
    build: buildEmber,
  };
  return {
    id: 'ember',
    name: 'Ember Island',
    blurb: 'A big wild island: river, lake with an island, two mountains, boats, watchtowers, and a smoking volcano.',
    size: 'Huge · 800 m',
    arena,
    centre: v(0, 2.2, 0),
    spawns,
    respawns,
    loot,
    lava: { x: VOLCANO.x, z: VOLCANO.z, r: VOLCANO.crater - 1.5, y: VOLCANO.lava + 0.8 },
    water: 0,
  };
}

// ---------------------------------------------------------------- Outskirts farm (small, quick)
function farmField(): FieldDef {
  const base = ARENAS[1];
  const arena: ArenaDef = { ...base, id: 'farm', objective: NO_OBJECTIVE, noPickups: true, pressure: NO_PRESSURE };
  const spawns = [v(-32, 0, 32), v(32, 0, 32), v(-32, 0, -30), v(32, 0, 2), v(0, 0, 34), v(-34, 0, 0), v(0, 0, -33), v(28, 0, -32)];
  const respawns = [...spawns, v(-25, 0, 12), v(22, 0, 24), v(-4, 0, -28), v(30, 0, 12)];
  const loot: LootSpawn[] = [
    ...centrePile(v(0, 0, 0)),
    { kind: 'gun', weapon: 'marksman', pos: v(14, 2.8, -22), respawn: 0 },
    { kind: 'medkit', pos: v(-17.8, 0.78, -12.1), respawn: 45 },
    { kind: 'medkit', pos: v(25, 0, 15), respawn: 45 },
    { kind: 'ammo', pos: v(-12, 0, -9), respawn: 60 },
    { kind: 'ammo', pos: v(20, 0, -14), respawn: 60 },
    { kind: 'spear', pos: v(24, 0, 16), respawn: 0 },
  ];
  return {
    id: 'farm',
    name: 'Outskirts Farm',
    blurb: 'The farm from the missions: farmhouse, barn loft and treelines. Small and fast.',
    size: 'Small · 80 m',
    arena,
    centre: v(0, 0, 0),
    spawns,
    respawns,
    loot,
  };
}

let cache: FieldDef[] | null = null;
export function fields(): FieldDef[] {
  if (!cache) cache = [emberField(), canyonField(), frostField(), townField(), farmField()];
  return cache;
}
export const FIELD_INFO = [
  { id: 'ember', name: 'Ember Island', size: 'Huge · 800 m', blurb: 'River, lake island, two mountains, boats, watchtowers and a smoking volcano.' },
  { id: 'canyon', name: 'Dust Canyon', size: 'Huge · 700 m', blurb: 'Desert mesas, a dry riverbed, an oasis and a ghost mine camp.' },
  { id: 'frost', name: 'Frostpeak', size: 'Huge · 740 m', blurb: 'Snowfall, pine forests, a frozen lake, cabins and a radar station.' },
  { id: 'town', name: 'Ghost Town', size: 'Large · 580 m', blurb: 'Empty streets, a church, a water tower, barns and a river.' },
  { id: 'farm', name: 'Outskirts Farm', size: 'Small · 80 m', blurb: 'The mission farm: farmhouse, barn loft and treelines. Quick matches.' },
];
export function field(id: string) {
  return fields().find((f) => f.id === id) ?? fields()[0];
}
