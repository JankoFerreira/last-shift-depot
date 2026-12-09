import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { noiseTexture } from './textures';

export type WeaponId = 'pistol' | 'viper' | 'needle' | 'magnum' | 'smg' | 'shotgun' | 'rifle' | 'marksman' | 'reaper' | 'phantom' | 'warden' | 'hydra' | 'tempest' | 'arc' | 'bazooka' | 'rpg' | 'knife' | 'spear';
/** Guns that use bullets or rockets (not knife or spear). */
export const GUNS: WeaponId[] = ['pistol', 'viper', 'needle', 'magnum', 'smg', 'shotgun', 'rifle', 'marksman', 'reaper', 'phantom', 'warden', 'hydra', 'tempest', 'arc', 'bazooka', 'rpg'];
/** Premium guns: bought in the store, then picked in the menu or swapped to with U. */
export const STORE_GUNS: WeaponId[] = ['warden', 'phantom', 'reaper', 'hydra', 'tempest', 'arc'];
/** Sidearms: one is always carried. */
export const PISTOLS: WeaponId[] = ['pistol', 'viper', 'needle', 'magnum'];
export const ROCKETS: WeaponId[] = ['bazooka', 'rpg'];
export type FireMode = 'semi' | 'auto' | 'pump' | 'bolt' | 'melee' | 'throw' | 'rocket';
export type ShotSound = 'shotPistol' | 'shotSmg' | 'shotShotgun' | 'shotRifle' | 'shotMarksman' | 'swing' | 'rocket';

export interface WeaponDef {
  id: WeaponId;
  name: string;
  model: string; // designation
  role: string;
  blurb: string;
  mode: FireMode;
  magSize: number;
  rpm: number;
  damage: number;
  pellets: number;
  hipSpread: number; // radians
  adsSpread: number;
  moveSpread: number; // added when moving at full speed
  bloom: number; // added per shot, decays
  range: number;
  reloadTime: number;
  adsFov: number;
  adsMoveMul: number;
  scope: boolean;
  recoilPitch: number; // camera kick impulse
  recoilYaw: number;
  kickZ: number; // viewmodel kick
  kickRot: number;
  sound: ShotSound;
  sightY: number; // height of the sight line in model space
  adsZ: number; // how close the gun comes in ADS
  vmScale: number;
  hip: [number, number, number];
  muzzle: [number, number, number];
  flashScale: number;
  stats: { damage: number; rate: number; range: number; control: number }; // 0..10 for the UI
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  pistol: {
    id: 'pistol',
    name: 'Nightjar',
    model: 'P-12',
    role: 'Sidearm',
    blurb: 'Reliable semi-auto. Free, always with you, and beaten by every store pistol.',
    mode: 'semi',
    magSize: 10,
    rpm: 420,
    damage: 28,
    pellets: 1,
    hipSpread: 0.009,
    adsSpread: 0.001,
    moveSpread: 0.012,
    bloom: 0.009,
    range: 150,
    reloadTime: 1.45,
    adsFov: 60,
    adsMoveMul: 0.8,
    scope: false,
    recoilPitch: 1.25,
    recoilYaw: 0.25,
    kickZ: 1.6,
    kickRot: 13,
    sound: 'shotPistol',
    sightY: 0.044,
    adsZ: -0.34,
    vmScale: 0.85,
    hip: [0.13, -0.125, -0.4],
    muzzle: [0, 0.024, -0.14],
    flashScale: 1,
    stats: { damage: 3, rate: 3, range: 5, control: 6 },
  },
  viper: {
    id: 'viper',
    name: 'Viper',
    model: 'P-9',
    role: 'Fast sidearm',
    blurb: 'Full-auto machine pistol: 20 rounds at 900 a minute.',
    mode: 'auto',
    magSize: 20,
    rpm: 900,
    damage: 24,
    pellets: 1,
    hipSpread: 0.008,
    adsSpread: 0.002,
    moveSpread: 0.012,
    bloom: 0.009,
    range: 150,
    reloadTime: 1.2,
    adsFov: 60,
    adsMoveMul: 0.8,
    scope: false,
    recoilPitch: 0.55,
    recoilYaw: 0.25,
    kickZ: 1.6,
    kickRot: 13,
    sound: 'shotPistol',
    sightY: 0.044,
    adsZ: -0.34,
    vmScale: 0.85,
    hip: [0.13, -0.125, -0.4],
    muzzle: [0, 0.024, -0.14],
    flashScale: 1,
    stats: { damage: 3, rate: 8, range: 5, control: 7 },
  },
  needle: {
    id: 'needle',
    name: 'Needle',
    model: 'M-4',
    role: 'Precision sidearm',
    blurb: 'Precision pistol: 55 damage, pin-point accurate, double headshots.',
    mode: 'semi',
    magSize: 12,
    rpm: 480,
    damage: 55,
    pellets: 1,
    hipSpread: 0.002,
    adsSpread: 0.0003,
    moveSpread: 0.007,
    bloom: 0.003,
    range: 260,
    reloadTime: 1.05,
    adsFov: 50,
    adsMoveMul: 0.8,
    scope: false,
    recoilPitch: 1.25,
    recoilYaw: 0.25,
    kickZ: 1.6,
    kickRot: 13,
    sound: 'shotPistol',
    sightY: 0.044,
    adsZ: -0.34,
    vmScale: 0.85,
    hip: [0.13, -0.125, -0.4],
    muzzle: [0, 0.024, -0.14],
    flashScale: 1,
    stats: { damage: 6, rate: 4, range: 9, control: 9 },
  },
  magnum: {
    id: 'magnum',
    name: 'Ironclad',
    model: '.50',
    role: 'Hand cannon',
    blurb: '95 damage a shot: one-shots most heads. Slow and loud.',
    mode: 'semi',
    magSize: 7,
    rpm: 220,
    damage: 95,
    pellets: 1,
    hipSpread: 0.008,
    adsSpread: 0.001,
    moveSpread: 0.012,
    bloom: 0.02,
    range: 150,
    reloadTime: 1.5,
    adsFov: 60,
    adsMoveMul: 0.8,
    scope: false,
    recoilPitch: 2.6,
    recoilYaw: 0.6,
    kickZ: 2.6,
    kickRot: 24,
    sound: 'shotPistol',
    sightY: 0.044,
    adsZ: -0.34,
    vmScale: 0.85,
    hip: [0.13, -0.125, -0.4],
    muzzle: [0, 0.024, -0.14],
    flashScale: 1.6,
    stats: { damage: 9, rate: 2, range: 7, control: 5 },
  },
  smg: {
    id: 'smg',
    name: 'Hornet',
    model: 'VX-9',
    role: 'SMG',
    blurb: 'Full-auto bullet hose. Shreds rushers up close.',
    mode: 'auto',
    magSize: 32,
    rpm: 900,
    damage: 17,
    pellets: 1,
    hipSpread: 0.03,
    adsSpread: 0.012,
    moveSpread: 0.01,
    bloom: 0.004,
    range: 90,
    reloadTime: 1.7,
    adsFov: 58,
    adsMoveMul: 0.85,
    scope: false,
    recoilPitch: 0.42,
    recoilYaw: 0.35,
    kickZ: 0.55,
    kickRot: 4,
    sound: 'shotSmg',
    sightY: 0.083,
    adsZ: -0.33,
    vmScale: 0.6,
    hip: [0.14, -0.13, -0.44],
    muzzle: [0, 0.03, -0.33],
    flashScale: 0.8,
    stats: { damage: 3, rate: 10, range: 4, control: 6 },
  },
  shotgun: {
    id: 'shotgun',
    name: 'Breacher',
    model: 'M-88',
    role: 'Shotgun',
    blurb: 'Pump-action, ten pellets. Deletes anything within ten metres.',
    mode: 'pump',
    magSize: 6,
    rpm: 72,
    damage: 15,
    pellets: 10,
    hipSpread: 0.075,
    adsSpread: 0.055,
    moveSpread: 0.01,
    bloom: 0,
    range: 45,
    reloadTime: 2.2,
    adsFov: 64,
    adsMoveMul: 0.85,
    scope: false,
    recoilPitch: 3.2,
    recoilYaw: 0.6,
    kickZ: 3.2,
    kickRot: 24,
    sound: 'shotShotgun',
    sightY: 0.05,
    adsZ: -0.37,
    vmScale: 0.52,
    hip: [0.15, -0.13, -0.46],
    muzzle: [0, 0.028, -0.62],
    flashScale: 1.7,
    stats: { damage: 10, rate: 2, range: 3, control: 4 },
  },
  rifle: {
    id: 'rifle',
    name: 'Vanguard',
    model: 'AR-7',
    role: 'Assault rifle',
    blurb: 'Full-auto with a holo sight. Hits hard at any range.',
    mode: 'auto',
    magSize: 30,
    rpm: 640,
    damage: 27,
    pellets: 1,
    hipSpread: 0.02,
    adsSpread: 0.002,
    moveSpread: 0.012,
    bloom: 0.003,
    range: 160,
    reloadTime: 2.0,
    adsFov: 50,
    adsMoveMul: 0.75,
    scope: false,
    recoilPitch: 0.6,
    recoilYaw: 0.3,
    kickZ: 0.8,
    kickRot: 5,
    sound: 'shotRifle',
    sightY: 0.101,
    adsZ: -0.36,
    vmScale: 0.52,
    hip: [0.15, -0.135, -0.46],
    muzzle: [0, 0.035, -0.6],
    flashScale: 1.1,
    stats: { damage: 6, rate: 7, range: 8, control: 7 },
  },
  marksman: {
    id: 'marksman',
    name: 'Longshot',
    model: 'LR-50',
    role: 'Marksman rifle',
    blurb: 'Scoped bolt-action. One shot drops a robot with a headshot.',
    mode: 'bolt',
    magSize: 6,
    rpm: 55,
    damage: 130,
    pellets: 1,
    hipSpread: 0.045,
    adsSpread: 0,
    moveSpread: 0.03,
    bloom: 0,
    range: 300,
    reloadTime: 2.4,
    adsFov: 22,
    adsMoveMul: 0.6,
    scope: true,
    recoilPitch: 3.8,
    recoilYaw: 0.4,
    kickZ: 2.6,
    kickRot: 18,
    sound: 'shotMarksman',
    sightY: 0.088,
    adsZ: -0.3,
    vmScale: 0.48,
    hip: [0.15, -0.13, -0.47],
    muzzle: [0, 0.03, -0.82],
    flashScale: 1.6,
    stats: { damage: 10, rate: 1, range: 10, control: 5 },
  },
  warden: {
    id: 'warden',
    name: 'Warden',
    model: 'DMR-9',
    role: 'Battle rifle',
    blurb: 'A Vanguard and a sniper in one: full-auto with a 4× scope and 34 damage a round.',
    mode: 'auto',
    magSize: 25,
    rpm: 560,
    damage: 34,
    pellets: 1,
    hipSpread: 0.022,
    adsSpread: 0.0008,
    moveSpread: 0.012,
    bloom: 0.002,
    range: 260,
    reloadTime: 2.2,
    adsFov: 26,
    adsMoveMul: 0.7,
    scope: true,
    recoilPitch: 0.75,
    recoilYaw: 0.3,
    kickZ: 0.9,
    kickRot: 5,
    sound: 'shotRifle',
    sightY: 0.092,
    adsZ: -0.32,
    vmScale: 0.5,
    hip: [0.15, -0.135, -0.46],
    muzzle: [0, 0.032, -0.72],
    flashScale: 1.2,
    stats: { damage: 7, rate: 6, range: 9, control: 8 },
  },
  phantom: {
    id: 'phantom',
    name: 'Phantom',
    model: 'SR-12',
    role: 'Semi-auto sniper',
    blurb: 'Semi-auto sniper rifle: 10 rounds of 110 damage as fast as you can click, 6× scope.',
    mode: 'semi',
    magSize: 10,
    rpm: 200,
    damage: 110,
    pellets: 1,
    hipSpread: 0.04,
    adsSpread: 0,
    moveSpread: 0.03,
    bloom: 0.004,
    range: 320,
    reloadTime: 2.3,
    adsFov: 16,
    adsMoveMul: 0.6,
    scope: true,
    recoilPitch: 2.4,
    recoilYaw: 0.35,
    kickZ: 1.8,
    kickRot: 12,
    sound: 'shotMarksman',
    sightY: 0.09,
    adsZ: -0.3,
    vmScale: 0.48,
    hip: [0.15, -0.13, -0.47],
    muzzle: [0, 0.03, -0.86],
    flashScale: 1.5,
    stats: { damage: 9, rate: 3, range: 10, control: 6 },
  },
  reaper: {
    id: 'reaper',
    name: 'Reaper',
    model: '.338 HX',
    role: 'Heavy sniper',
    blurb: 'Heavy bolt-action: 240 damage, 10× scope. One body shot drops most things.',
    mode: 'bolt',
    magSize: 5,
    rpm: 40,
    damage: 240,
    pellets: 1,
    hipSpread: 0.06,
    adsSpread: 0,
    moveSpread: 0.04,
    bloom: 0,
    range: 400,
    reloadTime: 3.0,
    adsFov: 10,
    adsMoveMul: 0.5,
    scope: true,
    recoilPitch: 5.2,
    recoilYaw: 0.5,
    kickZ: 3.4,
    kickRot: 24,
    sound: 'shotMarksman',
    sightY: 0.094,
    adsZ: -0.3,
    vmScale: 0.46,
    hip: [0.15, -0.13, -0.48],
    muzzle: [0, 0.03, -0.98],
    flashScale: 2,
    stats: { damage: 10, rate: 1, range: 10, control: 4 },
  },
  hydra: {
    id: 'hydra',
    name: 'Hydra',
    model: 'M-60X',
    role: 'Light machine gun',
    blurb: 'Belt-fed LMG: 100 rounds at 750 a minute. Slow to reload.',
    mode: 'auto',
    magSize: 100,
    rpm: 750,
    damage: 26,
    pellets: 1,
    hipSpread: 0.03,
    adsSpread: 0.006,
    moveSpread: 0.02,
    bloom: 0.003,
    range: 170,
    reloadTime: 4.4,
    adsFov: 48,
    adsMoveMul: 0.6,
    scope: false,
    recoilPitch: 0.55,
    recoilYaw: 0.4,
    kickZ: 0.9,
    kickRot: 5,
    sound: 'shotRifle',
    sightY: 0.1,
    adsZ: -0.34,
    vmScale: 0.52,
    hip: [0.15, -0.14, -0.46],
    muzzle: [0, 0.03, -0.72],
    flashScale: 1.2,
    stats: { damage: 6, rate: 8, range: 7, control: 5 },
  },
  tempest: {
    id: 'tempest',
    name: 'Tempest',
    model: 'AA-24',
    role: 'Auto shotgun',
    blurb: 'Full-auto drum shotgun: 12 shells, 9 pellets each, as fast as you hold the trigger.',
    mode: 'auto',
    magSize: 12,
    rpm: 300,
    damage: 16,
    pellets: 9,
    hipSpread: 0.07,
    adsSpread: 0.05,
    moveSpread: 0.03,
    bloom: 0.01,
    range: 40,
    reloadTime: 2.8,
    adsFov: 58,
    adsMoveMul: 0.75,
    scope: false,
    recoilPitch: 1.9,
    recoilYaw: 0.6,
    kickZ: 2.2,
    kickRot: 12,
    sound: 'shotShotgun',
    sightY: 0.085,
    adsZ: -0.34,
    vmScale: 0.52,
    hip: [0.15, -0.14, -0.46],
    muzzle: [0, 0.03, -0.62],
    flashScale: 1.6,
    stats: { damage: 9, rate: 5, range: 2, control: 4 },
  },
  arc: {
    id: 'arc',
    name: 'Arc',
    model: 'RX-1 Railgun',
    role: 'Railgun',
    blurb: 'Legendary railgun: 380 damage, pin-point at any range, 3 charges, 8× scope.',
    mode: 'bolt',
    magSize: 3,
    rpm: 30,
    damage: 380,
    pellets: 1,
    hipSpread: 0.03,
    adsSpread: 0,
    moveSpread: 0.02,
    bloom: 0,
    range: 500,
    reloadTime: 3.2,
    adsFov: 12,
    adsMoveMul: 0.55,
    scope: true,
    recoilPitch: 4.2,
    recoilYaw: 0.3,
    kickZ: 2.8,
    kickRot: 18,
    sound: 'shotMarksman',
    sightY: 0.096,
    adsZ: -0.3,
    vmScale: 0.47,
    hip: [0.15, -0.13, -0.47],
    muzzle: [0, 0.03, -0.84],
    flashScale: 2.2,
    stats: { damage: 10, rate: 1, range: 10, control: 7 },
  },
  bazooka: {
    id: 'bazooka',
    name: 'Thumper',
    model: 'M9 Bazooka',
    role: 'Rocket launcher',
    blurb: 'A slow heavy rocket that drops a little. Huge blast.',
    mode: 'rocket',
    magSize: 1,
    rpm: 40,
    damage: 260,
    pellets: 1,
    hipSpread: 0.012,
    adsSpread: 0.002,
    moveSpread: 0.02,
    bloom: 0,
    range: 300,
    reloadTime: 2.6,
    adsFov: 58,
    adsMoveMul: 0.6,
    scope: false,
    recoilPitch: 4,
    recoilYaw: 0.4,
    kickZ: 3,
    kickRot: 10,
    sound: 'rocket',
    sightY: 0.11,
    adsZ: -0.32,
    vmScale: 0.42,
    hip: [0.16, -0.1, -0.42],
    muzzle: [0, 0.04, -1.1],
    flashScale: 2,
    stats: { damage: 10, rate: 1, range: 7, control: 3 },
  },
  rpg: {
    id: 'rpg',
    name: 'Viper Fang',
    model: 'RPG-7',
    role: 'Rocket launcher',
    blurb: 'Fast straight rocket with a smoke trail. Faster reload.',
    mode: 'rocket',
    magSize: 1,
    rpm: 50,
    damage: 220,
    pellets: 1,
    hipSpread: 0.01,
    adsSpread: 0.0015,
    moveSpread: 0.02,
    bloom: 0,
    range: 300,
    reloadTime: 2.0,
    adsFov: 56,
    adsMoveMul: 0.65,
    scope: false,
    recoilPitch: 3.4,
    recoilYaw: 0.4,
    kickZ: 2.6,
    kickRot: 9,
    sound: 'rocket',
    sightY: 0.1,
    adsZ: -0.3,
    vmScale: 0.42,
    hip: [0.16, -0.1, -0.42],
    muzzle: [0, 0.04, -1.0],
    flashScale: 2,
    stats: { damage: 9, rate: 2, range: 8, control: 4 },
  },
  knife: {
    id: 'knife',
    name: 'Ridgeback',
    model: 'K-7',
    role: 'Combat knife',
    blurb: 'Quiet and quick. Hits from behind do double damage.',
    mode: 'melee',
    magSize: 1,
    rpm: 110,
    damage: 55,
    pellets: 1,
    hipSpread: 0,
    adsSpread: 0,
    moveSpread: 0,
    bloom: 0,
    range: 2.4,
    reloadTime: 1,
    adsFov: 75,
    adsMoveMul: 1,
    scope: false,
    recoilPitch: 0,
    recoilYaw: 0,
    kickZ: 0,
    kickRot: 0,
    sound: 'swing',
    sightY: 0,
    adsZ: -0.4,
    vmScale: 1,
    hip: [0.16, -0.14, -0.36],
    muzzle: [0, 0.02, -0.2],
    flashScale: 0,
    stats: { damage: 6, rate: 5, range: 1, control: 10 },
  },
  spear: {
    id: 'spear',
    name: 'Fishing spear',
    model: 'SP-2',
    role: 'Thrown',
    blurb: 'Throw it with a click. Pick it up again where it lands.',
    mode: 'throw',
    magSize: 3,
    rpm: 60,
    damage: 85,
    pellets: 1,
    hipSpread: 0,
    adsSpread: 0,
    moveSpread: 0,
    bloom: 0,
    range: 60,
    reloadTime: 1,
    adsFov: 62,
    adsMoveMul: 0.85,
    scope: false,
    recoilPitch: 0,
    recoilYaw: 0,
    kickZ: 0,
    kickRot: 0,
    sound: 'swing',
    sightY: 0.02,
    adsZ: -0.42,
    vmScale: 1,
    hip: [0.17, -0.12, -0.3],
    muzzle: [0, 0.02, -0.9],
    flashScale: 0,
    stats: { damage: 8, rate: 1, range: 4, control: 6 },
  },
};

// menu, armory and favourite-gun choices; the rocket launchers are battle loot only
export const PRIMARIES: WeaponId[] = ['smg', 'shotgun', 'rifle', 'marksman'];

// ---------------------------------------------------------------- models

export interface WeaponModel {
  group: THREE.Group;
  action: THREE.Object3D; // slide / bolt / pump that moves when firing
  mag: THREE.Object3D | null;
  flashAnchor: THREE.Object3D;
  extra?: THREE.Object3D; // bolt handle for the marksman
  reticle?: THREE.Mesh;
}

interface Mats {
  steel: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  polymer: THREE.MeshStandardMaterial;
  glove: THREE.MeshStandardMaterial;
  sleeve: THREE.MeshStandardMaterial;
  bright: THREE.MeshStandardMaterial;
}

// shared wear maps: subtle roughness variation reads as handled, worn metal and polymer
let wear: THREE.Texture | null = null;
let grain: THREE.Texture | null = null;
function wearMap() {
  if (!wear) {
    wear = noiseTexture(7, 256);
    wear.wrapS = wear.wrapT = THREE.RepeatWrapping;
    wear.repeat.set(3, 3);
  }
  return wear;
}
function grainMap() {
  if (!grain) {
    grain = noiseTexture(19, 128);
    grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
    grain.repeat.set(8, 8);
  }
  return grain;
}

function mats(accent: number, frame = 0x2a2c30, metal = 0x50565e): Mats & { accent: THREE.MeshStandardMaterial; frame: THREE.MeshStandardMaterial } {
  const w = wearMap();
  const g = grainMap();
  const out = {
    steel: new THREE.MeshStandardMaterial({ color: 0x9aa0a8, metalness: 1, roughness: 0.32, roughnessMap: w }),
    dark: new THREE.MeshStandardMaterial({ color: metal, metalness: 0.8, roughness: 0.42, roughnessMap: w }),
    polymer: new THREE.MeshStandardMaterial({ color: frame, metalness: 0.1, roughness: 0.75, roughnessMap: g, bumpMap: g, bumpScale: 0.6 }),
    frame: new THREE.MeshStandardMaterial({ color: frame, metalness: 0.25, roughness: 0.6, roughnessMap: w }),
    glove: new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.9, bumpMap: g, bumpScale: 1 }),
    sleeve: new THREE.MeshStandardMaterial({ color: 0x2b3442, roughness: 0.95, bumpMap: g, bumpScale: 1.2 }),
    accent: new THREE.MeshStandardMaterial({ color: 0x111111, emissive: accent, emissiveIntensity: 2.2, roughness: 0.4 }),
    bright: new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.9, roughness: 0.25, roughnessMap: w }),
  };
  // tag each material so gun skins can recolour the right parts
  for (const [role, mat] of Object.entries(out)) mat.userData.role = role;
  return out;
}

const boxCache = new Map<string, THREE.BufferGeometry>();
/** Boxes with softly rounded edges so guns don't look like stacked blocks. */
function roundedBox(w: number, h: number, d: number) {
  const key = `${w}|${h}|${d}`;
  let geo = boxCache.get(key);
  if (!geo) {
    const r = Math.min(w, h, d) * 0.22;
    geo = r > 0.002 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
    boxCache.set(key, geo);
  }
  return geo;
}

function B(w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(roundedBox(w, h, d), m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  p.add(mesh);
  return mesh;
}
function C(r: number, len: number, m: THREE.Material, x: number, y: number, z: number, p: THREE.Object3D, seg = 14, r2?: number) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r2 ?? r, len, seg), m);
  mesh.rotation.x = Math.PI / 2;
  mesh.position.set(x, y, z);
  p.add(mesh);
  return mesh;
}

function rightHand(m: Mats, parent: THREE.Object3D, gripY: number, gripZ: number, gripTilt = 0.3) {
  const grip = new THREE.Group();
  grip.position.set(0, gripY, gripZ);
  grip.rotation.x = gripTilt;
  parent.add(grip);
  B(0.05, 0.075, 0.06, m.glove, 0.006, -0.045, 0.012, grip);
  B(0.016, 0.02, 0.05, m.glove, -0.02, -0.01, -0.025, grip);
  B(0.02, 0.02, 0.06, m.glove, 0.018, 0.004, -0.02, grip);
  const arm = B(0.07, 0.07, 0.34, m.sleeve, 0.02, -0.08, 0.2, grip);
  arm.rotation.x = -0.35;
  B(0.074, 0.03, 0.03, m.glove, 0.02, -0.058, 0.04, grip);
  return grip;
}

function leftHand(m: Mats, parent: THREE.Object3D, y: number, z: number) {
  const g = new THREE.Group();
  g.position.set(0, y, z);
  parent.add(g);
  B(0.06, 0.05, 0.07, m.glove, -0.012, -0.012, 0, g);
  B(0.05, 0.016, 0.06, m.glove, 0.018, 0.018, -0.005, g); // fingers wrapping over
  const arm = B(0.055, 0.055, 0.3, m.sleeve, -0.06, -0.08, 0.15, g, -0.35, -0.5, 0);
  void arm;
  return g;
}

function flash(parent: THREE.Object3D, pos: [number, number, number]) {
  const a = new THREE.Object3D();
  a.position.set(pos[0], pos[1], pos[2]);
  parent.add(a);
  return a;
}

export function buildPistol(): WeaponModel {
  const m = mats(0xd8a032, 0x2a2c30, 0x5a6068);
  const g = new THREE.Group();
  const slide = new THREE.Group();
  g.add(slide);
  B(0.028, 0.032, 0.195, m.dark, 0, 0.022, -0.02, slide);
  for (let i = 0; i < 6; i++) B(0.0285, 0.024, 0.003, m.frame, 0, 0.024, 0.055 + i * 0.006, slide);
  B(0.002, 0.012, 0.03, m.steel, 0.014, 0.028, -0.02, slide);
  B(0.006, 0.008, 0.006, m.dark, 0, 0.042, -0.11, slide);
  const dot = new THREE.MeshBasicMaterial({ color: 0x5dff7a });
  B(0.002, 0.002, 0.002, dot, 0, 0.044, -0.107, slide);
  B(0.02, 0.008, 0.008, m.dark, 0, 0.042, 0.068, slide);
  B(0.002, 0.002, 0.002, dot, -0.006, 0.044, 0.064, slide);
  B(0.002, 0.002, 0.002, dot, 0.006, 0.044, 0.064, slide);
  C(0.0075, 0.02, m.steel, 0, 0.024, -0.12, g);
  B(0.025, 0.02, 0.17, m.frame, 0, -0.004, -0.015, g);
  B(0.025, 0.008, 0.04, m.frame, 0, -0.016, -0.08, g);
  B(0.026, 0.003, 0.17, m.accent, 0, 0.006, -0.015, g);
  const guard = new THREE.Mesh(new THREE.TorusGeometry(0.018, 0.0035, 6, 16, Math.PI), m.frame);
  guard.rotation.set(0, Math.PI / 2, Math.PI);
  guard.position.set(0, -0.016, -0.005);
  g.add(guard);
  const grip = rightHand(m, g, -0.012, 0.045);
  B(0.03, 0.105, 0.045, m.frame, 0, -0.05, 0, grip);
  for (let i = 0; i < 5; i++) B(0.031, 0.004, 0.044, m.dark, 0, -0.02 - i * 0.016, 0, grip);
  const mag = new THREE.Group();
  grip.add(mag);
  B(0.022, 0.1, 0.034, m.steel, 0, -0.05, 0.002, mag);
  B(0.032, 0.012, 0.048, m.frame, 0, -0.106, 0.002, mag);
  return { group: g, action: slide, mag, flashAnchor: flash(g, WEAPONS.pistol.muzzle) };
}

export function buildSmg(): WeaponModel {
  const m = mats(0xffa21a, 0x23262b, 0x3d434b);
  const g = new THREE.Group();
  // receiver
  B(0.046, 0.06, 0.25, m.polymer, 0, 0.02, -0.06, g);
  B(0.048, 0.012, 0.25, m.dark, 0, 0.056, -0.06, g); // top rail
  for (let i = 0; i < 9; i++) B(0.05, 0.006, 0.008, m.dark, 0, 0.065, -0.17 + i * 0.026, g);
  B(0.047, 0.004, 0.2, m.accent, 0, 0.0, -0.06, g); // amber stripe
  // shroud + suppressor
  C(0.02, 0.1, m.dark, 0, 0.026, -0.23, g, 8);
  C(0.017, 0.07, m.polymer, 0, 0.026, -0.3, g, 16);
  // reflex sight
  B(0.03, 0.012, 0.04, m.dark, 0, 0.068, -0.02, g);
  B(0.004, 0.026, 0.004, m.dark, -0.014, 0.083, -0.03, g);
  B(0.004, 0.026, 0.004, m.dark, 0.014, 0.083, -0.03, g);
  B(0.032, 0.004, 0.004, m.dark, 0, 0.097, -0.03, g);
  const ret = new THREE.Mesh(new THREE.CircleGeometry(0.0016, 10), new THREE.MeshBasicMaterial({ color: 0xffb020 }));
  ret.position.set(0, 0.083, -0.031);
  g.add(ret);
  // charging handle (moves)
  const action = new THREE.Group();
  g.add(action);
  B(0.012, 0.012, 0.03, m.steel, -0.03, 0.04, -0.02, action);
  // foregrip
  B(0.022, 0.06, 0.026, m.polymer, 0, -0.03, -0.17, g);
  // magazine (straight, ahead of grip)
  const mag = new THREE.Group();
  mag.position.set(0, -0.01, -0.07);
  mag.rotation.x = 0.12;
  g.add(mag);
  B(0.022, 0.15, 0.03, m.dark, 0, -0.075, 0, mag);
  B(0.026, 0.012, 0.036, m.accent, 0, -0.152, 0, mag);
  // grip + hand
  const grip = rightHand(m, g, -0.006, 0.03, 0.25);
  B(0.03, 0.09, 0.04, m.polymer, 0, -0.045, 0, grip);
  // wire stock
  B(0.006, 0.006, 0.12, m.steel, -0.018, 0.03, 0.13, g);
  B(0.006, 0.006, 0.12, m.steel, 0.018, 0.03, 0.13, g);
  B(0.044, 0.05, 0.01, m.polymer, 0, 0.02, 0.19, g);
  leftHand(m, g, -0.04, -0.17);
  return { group: g, action, mag, flashAnchor: flash(g, WEAPONS.smg.muzzle), reticle: ret };
}

export function buildShotgun(): WeaponModel {
  const m = mats(0xff3b2f, 0x2b211b, 0x3a3f46);
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a2e1a, roughness: 0.5, metalness: 0.1 });
  const g = new THREE.Group();
  B(0.05, 0.068, 0.2, m.dark, 0, 0.012, -0.02, g); // receiver
  B(0.051, 0.004, 0.16, m.bright, 0, 0.0, -0.02, g); // engraved band
  C(0.015, 0.5, m.dark, 0, 0.03, -0.37, g, 16); // barrel
  C(0.012, 0.36, m.dark, 0, 0.0, -0.29, g, 12); // mag tube
  // heat shield with vents
  B(0.034, 0.014, 0.3, m.polymer, 0, 0.046, -0.36, g);
  for (let i = 0; i < 6; i++) B(0.036, 0.006, 0.02, m.dark, 0, 0.05, -0.24 - i * 0.045, g);
  B(0.004, 0.006, 0.004, new THREE.MeshBasicMaterial({ color: 0xff5a3a }), 0, 0.058, -0.6, g); // bead
  B(0.016, 0.01, 0.01, m.dark, 0, 0.052, 0.06, g); // ghost ring
  // side saddle with red shells
  B(0.008, 0.03, 0.09, m.polymer, -0.029, 0.012, -0.02, g);
  for (let i = 0; i < 4; i++) {
    const s = C(0.006, 0.05, new THREE.MeshStandardMaterial({ color: 0xc0281e, roughness: 0.5 }), -0.036, 0.012, -0.055 + i * 0.022, g, 8);
    s.rotation.set(0, 0, 0);
  }
  // pump (moves)
  const pump = new THREE.Group();
  g.add(pump);
  B(0.04, 0.036, 0.13, m.polymer, 0, -0.002, -0.27, pump);
  for (let i = 0; i < 5; i++) B(0.042, 0.004, 0.006, m.dark, 0, -0.002, -0.32 + i * 0.022, pump);
  leftHand(m, pump, -0.01, -0.27);
  // grip + stock
  const grip = rightHand(m, g, -0.01, 0.09, 0.35);
  B(0.032, 0.09, 0.042, wood, 0, -0.04, 0, grip);
  const stock = B(0.036, 0.06, 0.24, wood, 0, -0.005, 0.2, g);
  stock.rotation.x = 0.1;
  B(0.038, 0.066, 0.02, m.polymer, 0, -0.018, 0.32, g);
  return { group: g, action: pump, mag: null, flashAnchor: flash(g, WEAPONS.shotgun.muzzle) };
}

export function buildRifle(): WeaponModel {
  const m = mats(0x2bd9d0, 0x2c2f33, 0x464c54);
  const tan = new THREE.MeshStandardMaterial({ color: 0x8a7a5c, roughness: 0.6, metalness: 0.1 });
  const g = new THREE.Group();
  B(0.044, 0.05, 0.26, m.dark, 0, 0.03, -0.05, g); // upper
  B(0.04, 0.045, 0.18, tan, 0, -0.012, -0.02, g); // lower
  B(0.046, 0.01, 0.42, m.dark, 0, 0.06, -0.15, g); // rail
  for (let i = 0; i < 16; i++) B(0.05, 0.006, 0.01, m.dark, 0, 0.068, -0.34 + i * 0.026, g);
  B(0.045, 0.003, 0.2, m.accent, 0.0, 0.006, -0.05, g); // teal line
  // octagonal handguard
  const hg = C(0.03, 0.28, tan, 0, 0.03, -0.32, g, 8);
  hg.rotation.y = Math.PI / 8;
  for (let i = 0; i < 4; i++) B(0.064, 0.008, 0.024, m.dark, 0, 0.03, -0.24 - i * 0.055, g);
  C(0.009, 0.12, m.dark, 0, 0.03, -0.51, g, 10); // barrel
  B(0.024, 0.024, 0.06, m.dark, 0, 0.03, -0.585, g); // muzzle brake
  for (let i = 0; i < 3; i++) B(0.026, 0.006, 0.008, m.polymer, 0, 0.042, -0.57 - i * 0.014, g);
  // holo sight
  B(0.034, 0.014, 0.06, m.dark, 0, 0.072, -0.03, g);
  const frameMat = m.polymer;
  B(0.003, 0.044, 0.05, frameMat, -0.021, 0.1, -0.03, g);
  B(0.003, 0.044, 0.05, frameMat, 0.021, 0.1, -0.03, g);
  B(0.045, 0.004, 0.05, frameMat, 0, 0.123, -0.03, g);
  const ret = new THREE.Group();
  ret.position.set(0, 0.101, -0.041);
  const retMat = new THREE.MeshBasicMaterial({ color: 0xff3040 });
  ret.add(new THREE.Mesh(new THREE.CircleGeometry(0.0012, 10), retMat));
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.0085, 0.0095, 32), retMat);
  ret.add(ring);
  g.add(ret);
  // bolt carrier visible in ejection port (moves)
  const action = new THREE.Group();
  g.add(action);
  B(0.004, 0.016, 0.04, m.bright, 0.023, 0.032, -0.03, action);
  B(0.014, 0.01, 0.016, m.steel, 0, 0.06, 0.07, action); // charging handle
  // curved mag
  const mag = new THREE.Group();
  mag.position.set(0, -0.03, -0.06);
  g.add(mag);
  B(0.026, 0.09, 0.05, m.polymer, 0, -0.045, 0, mag, 0.1);
  B(0.026, 0.08, 0.048, m.polymer, 0, -0.12, -0.015, mag, 0.3);
  B(0.028, 0.012, 0.05, m.accent, 0, -0.16, -0.03, mag, 0.3);
  // grip, stock
  const grip = rightHand(m, g, -0.03, 0.06, 0.3);
  B(0.03, 0.09, 0.04, m.polymer, 0, -0.045, 0, grip);
  B(0.03, 0.03, 0.12, m.dark, 0, 0.03, 0.14, g); // buffer tube
  B(0.04, 0.07, 0.11, tan, 0, 0.012, 0.22, g);
  B(0.042, 0.08, 0.016, m.polymer, 0, 0.008, 0.28, g);
  leftHand(m, g, 0.005, -0.33);
  return { group: g, action, mag, flashAnchor: flash(g, WEAPONS.rifle.muzzle), reticle: ring as unknown as THREE.Mesh };
}

export function buildMarksman(): WeaponModel {
  const m = mats(0x6ad1ff, 0x3b3f2c, 0x2e3236);
  const olive = new THREE.MeshStandardMaterial({ color: 0x4c5238, roughness: 0.65, metalness: 0.1 });
  const g = new THREE.Group();
  B(0.048, 0.06, 0.3, m.dark, 0, 0.02, -0.04, g); // receiver
  C(0.012, 0.55, m.dark, 0, 0.028, -0.45, g, 16); // barrel
  for (let i = 0; i < 6; i++) B(0.026, 0.003, 0.05, m.polymer, 0, 0.04, -0.3 - i * 0.07, g); // flutes
  C(0.022, 0.12, m.dark, 0, 0.028, -0.76, g, 16); // suppressor
  B(0.046, 0.04, 0.4, olive, 0, -0.005, -0.28, g); // chassis forend
  // scope
  C(0.019, 0.26, m.dark, 0, 0.088, -0.04, g, 20);
  C(0.026, 0.07, m.dark, 0, 0.088, -0.2, g, 20, 0.019); // objective bell
  C(0.023, 0.05, m.dark, 0, 0.088, 0.11, g, 20); // eyepiece
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.024, 24), new THREE.MeshStandardMaterial({ color: 0x0a1a2a, emissive: 0x2a8fff, emissiveIntensity: 0.6, metalness: 0.9, roughness: 0.05 }));
  lens.position.set(0, 0.088, -0.236);
  lens.rotation.y = Math.PI;
  g.add(lens);
  C(0.009, 0.03, m.steel, 0, 0.115, -0.04, g, 12).rotation.set(0, 0, 0); // elevation turret
  const wt = C(0.009, 0.03, m.steel, 0.026, 0.088, -0.04, g, 12);
  wt.rotation.set(0, 0, Math.PI / 2);
  B(0.012, 0.03, 0.012, m.dark, 0, 0.065, -0.12, g); // mounts
  B(0.012, 0.03, 0.012, m.dark, 0, 0.065, 0.04, g);
  B(0.047, 0.002, 0.25, m.accent, 0, 0.051, -0.04, g);
  // bolt handle (cycles after each shot)
  const action = new THREE.Group();
  action.position.set(0.026, 0.03, 0.06);
  g.add(action);
  B(0.04, 0.008, 0.008, m.steel, 0.02, 0, 0, action);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.01, 10, 8), m.steel);
  knob.position.set(0.042, -0.004, 0);
  action.add(knob);
  // box mag
  const mag = new THREE.Group();
  mag.position.set(0, -0.02, -0.03);
  g.add(mag);
  B(0.03, 0.07, 0.06, m.polymer, 0, -0.035, 0, mag);
  // grip + stock with cheek riser
  const grip = rightHand(m, g, -0.02, 0.1, 0.3);
  B(0.03, 0.09, 0.042, olive, 0, -0.045, 0, grip);
  B(0.04, 0.07, 0.26, olive, 0, 0.0, 0.26, g);
  B(0.03, 0.022, 0.12, m.polymer, 0, 0.045, 0.24, g);
  B(0.042, 0.09, 0.018, m.polymer, 0, -0.005, 0.395, g);
  // folded bipod
  B(0.006, 0.006, 0.16, m.steel, -0.012, -0.03, -0.45, g);
  B(0.006, 0.006, 0.16, m.steel, 0.012, -0.03, -0.45, g);
  leftHand(m, g, -0.02, -0.3);
  return { group: g, action, mag, flashAnchor: flash(g, WEAPONS.marksman.muzzle), extra: action };
}

export function buildKnife(): WeaponModel {
  const m = mats(0xd8a032, 0x1e2024, 0x34383e);
  const g = new THREE.Group();
  const grip = rightHand(m, g, -0.01, 0.04, 0.15);
  B(0.026, 0.1, 0.03, m.polymer, 0, -0.04, 0, grip);
  const blade = new THREE.Group();
  g.add(blade);
  B(0.05, 0.012, 0.018, m.dark, 0, 0.012, 0.0, blade);
  B(0.004, 0.032, 0.17, m.bright, 0, 0.022, -0.09, blade);
  B(0.0035, 0.012, 0.05, m.bright, 0, 0.034, -0.19, blade, 0.35, 0, 0);
  B(0.0045, 0.006, 0.17, m.accent, 0, 0.008, -0.09, blade);
  return { group: g, action: blade, mag: null, flashAnchor: flash(g, WEAPONS.knife.muzzle) };
}

export function buildSpear(): WeaponModel {
  const m = mats(0x5fd0ff, 0x2a2c30, 0x6a6f76);
  const g = new THREE.Group();
  const shaft = new THREE.Group();
  g.add(shaft);
  C(0.009, 1.3, m.frame, 0, 0.02, -0.25, shaft);
  C(0.012, 0.14, m.polymer, 0, 0.02, 0.02, shaft);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.12, 8), m.bright);
  tip.rotation.x = -Math.PI / 2;
  tip.position.set(0, 0.02, -0.96);
  shaft.add(tip);
  for (const s of [-1, 1]) B(0.004, 0.03, 0.05, m.steel, s * 0.012, 0.02, -0.88, shaft, 0, 0, s * 0.4);
  rightHand(m, g, 0.0, 0.03, 0.05);
  return { group: g, action: shaft, mag: null, flashAnchor: flash(g, WEAPONS.spear.muzzle) };
}

/** A spear as a world object (thrown or lying on the ground), pointing along -Z. */
export function buildSpearProp(): THREE.Group {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a4a38, roughness: 0.8 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xc9ccd1, metalness: 0.9, roughness: 0.3 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.8, 6), wood);
  shaft.rotation.x = Math.PI / 2;
  g.add(shaft);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.22, 8), steel);
  tip.rotation.x = -Math.PI / 2;
  tip.position.z = -1.0;
  g.add(tip);
  g.traverse((o) => (o.castShadow = true));
  return g;
}

/** Pistol variants: the same frame with a different finish and barrel. */
function pistolVariant(id: WeaponId, frame: number, accent: number, extra: (g: THREE.Group, m: ReturnType<typeof mats>) => void): WeaponModel {
  const base = buildPistol();
  const m = mats(accent, frame, 0x4a5058);
  base.group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (!mat?.userData?.role) return;
    const role = mat.userData.role as keyof typeof m;
    if (m[role]) mesh.material = m[role];
  });
  extra(base.group, m);
  base.flashAnchor.position.set(...WEAPONS[id].muzzle);
  return base;
}

export const buildViper = () =>
  pistolVariant('viper', 0x2c3a2c, 0x5dff7a, (g, m) => {
    // compensator with ports
    B(0.03, 0.03, 0.04, m.dark, 0, 0.022, -0.135, g);
    for (let i = 0; i < 3; i++) B(0.031, 0.006, 0.006, m.accent, 0, 0.034, -0.125 - i * 0.012, g);
  });
export const buildNeedle = () =>
  pistolVariant('needle', 0xd8dade, 0x5fd0ff, (g, m) => {
    // long barrel and a mini red dot
    C(0.007, 0.09, m.steel, 0, 0.024, -0.17, g);
    B(0.018, 0.02, 0.03, m.dark, 0, 0.056, -0.03, g);
    B(0.012, 0.012, 0.002, new THREE.MeshBasicMaterial({ color: 0xff3030, transparent: true, opacity: 0.6 }), 0, 0.058, -0.045, g);
  });
export const buildMagnum = () =>
  pistolVariant('magnum', 0x5a5f66, 0xff6a2a, (g, m) => {
    // heavy barrel and cylinder
    B(0.034, 0.032, 0.12, m.bright, 0, 0.018, -0.13, g);
    C(0.02, 0.05, m.steel, 0, 0.012, 0.01, g);
    B(0.036, 0.005, 0.13, m.accent, 0, 0.0365, -0.12, g); // top rib, kept under the sight line
  });

function launcher(id: WeaponId, tubeColor: number, accent: number, rpg: boolean): WeaponModel {
  const m = mats(accent, tubeColor, 0x3a3f46);
  const g = new THREE.Group();
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.1, 18, 1, true), m.frame);
  tube.rotation.x = Math.PI / 2;
  tube.position.set(0, 0.04, -0.4);
  tube.castShadow = true;
  g.add(tube);
  const inner = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 18, 1, true), new THREE.MeshStandardMaterial({ color: 0x111111, side: THREE.BackSide }));
  inner.rotation.x = Math.PI / 2;
  inner.position.copy(tube.position);
  g.add(inner);
  for (const z of [-0.92, 0.12]) C(0.052, 0.05, m.dark, 0, 0.04, z, g);
  B(0.03, 0.05, 0.06, m.dark, 0, 0.1, -0.2, g); // sight
  B(0.006, 0.02, 0.004, m.accent, 0, 0.135, -0.2, g);
  const grip = rightHand(m, g, -0.02, 0.0, 0.05);
  B(0.03, 0.09, 0.04, m.polymer, 0, -0.045, 0, grip);
  B(0.03, 0.08, 0.04, m.polymer, 0, -0.03, -0.3, g); // front grip
  B(0.092, 0.012, 0.3, m.accent, 0, 0.04, -0.55, g);
  // the rocket sitting in the front of the tube
  const rocket = new THREE.Group();
  g.add(rocket);
  if (rpg) {
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 14), new THREE.MeshStandardMaterial({ color: 0x4d5530, roughness: 0.7 }));
    head.rotation.x = -Math.PI / 2;
    head.position.set(0, 0.04, -1.07);
    rocket.add(head);
    C(0.06, 0.08, m.dark, 0, 0.04, -0.96, rocket);
  } else {
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), m.dark);
    head.position.set(0, 0.04, -0.95);
    rocket.add(head);
  }
  return { group: g, action: rocket, mag: rocket, flashAnchor: flash(g, WEAPONS[id].muzzle) };
}
export const buildBazooka = () => launcher('bazooka', 0x3f4a2f, 0xffb21a, false);
export const buildRpg = () => launcher('rpg', 0x5a4632, 0xff4a2a, true);

/** A rocket in flight. */
export function buildRocketProp(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.5, 10), new THREE.MeshStandardMaterial({ color: 0x4a5230, roughness: 0.6 }));
  body.rotation.x = Math.PI / 2;
  g.add(body);
  const head = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.2, 10), new THREE.MeshStandardMaterial({ color: 0x2a2c30, metalness: 0.6 }));
  head.rotation.x = -Math.PI / 2;
  head.position.z = -0.34;
  g.add(head);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.35, 8), new THREE.MeshBasicMaterial({ color: 0xffa040 }));
  flame.rotation.x = Math.PI / 2;
  flame.position.z = 0.42;
  g.add(flame);
  const light = new THREE.PointLight(0xff9040, 12, 8, 2);
  light.position.z = 0.5;
  g.add(light);
  return g;
}

/** A long scope tube with bells, lens and turrets (shared by the store snipers). */
function scopeOn(m: ReturnType<typeof mats>, g: THREE.Group, y: number, z: number, len: number, r: number, lensColor = 0x2a8fff) {
  C(r, len, m.dark, 0, y, z, g, 20);
  C(r * 1.4, 0.07, m.dark, 0, y, z - len / 2 - 0.02, g, 20, r);
  C(r * 1.2, 0.05, m.dark, 0, y, z + len / 2 + 0.01, g, 20);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(r * 1.35, 24), new THREE.MeshStandardMaterial({ color: 0x0a1a2a, emissive: lensColor, emissiveIntensity: 0.6, metalness: 0.9, roughness: 0.05 }));
  lens.position.set(0, y, z - len / 2 - 0.056);
  lens.rotation.y = Math.PI;
  g.add(lens);
  C(r * 0.5, 0.03, m.steel, 0, y + r + 0.01, z, g, 12).rotation.set(0, 0, 0);
  const wt = C(r * 0.5, 0.03, m.steel, r + 0.01, y, z, g, 12);
  wt.rotation.set(0, 0, Math.PI / 2);
  B(0.012, y - 0.05, 0.012, m.dark, 0, (y + 0.05) / 2, z - len * 0.3, g);
  B(0.012, y - 0.05, 0.012, m.dark, 0, (y + 0.05) / 2, z + len * 0.3, g);
}

export function buildWarden(): WeaponModel {
  const m = mats(0xffb21a, 0x2a2c30, 0x3c4048);
  const tan = new THREE.MeshStandardMaterial({ color: 0x6e6450, roughness: 0.6, metalness: 0.1 });
  const g = new THREE.Group();
  B(0.046, 0.052, 0.28, m.dark, 0, 0.03, -0.05, g);
  B(0.042, 0.046, 0.2, tan, 0, -0.012, -0.02, g);
  B(0.046, 0.01, 0.44, m.dark, 0, 0.06, -0.16, g);
  const hg = C(0.032, 0.34, tan, 0, 0.03, -0.36, g, 8);
  hg.rotation.y = Math.PI / 8;
  for (let i = 0; i < 5; i++) B(0.068, 0.008, 0.022, m.dark, 0, 0.03, -0.24 - i * 0.055, g);
  C(0.011, 0.16, m.dark, 0, 0.032, -0.6, g, 12);
  B(0.03, 0.03, 0.07, m.dark, 0, 0.032, -0.69, g);
  B(0.047, 0.003, 0.22, m.accent, 0, 0.006, -0.05, g);
  scopeOn(m, g, 0.092, -0.06, 0.2, 0.018, 0xffb21a);
  const action = new THREE.Group();
  g.add(action);
  B(0.004, 0.016, 0.04, m.bright, 0.024, 0.032, -0.03, action);
  const mag = new THREE.Group();
  mag.position.set(0, -0.03, -0.07);
  g.add(mag);
  B(0.028, 0.1, 0.055, m.polymer, 0, -0.05, 0, mag, 0.08);
  B(0.03, 0.012, 0.055, m.accent, 0, -0.1, -0.005, mag, 0.08);
  const grip = rightHand(m, g, -0.03, 0.06, 0.3);
  B(0.03, 0.09, 0.04, m.polymer, 0, -0.045, 0, grip);
  B(0.04, 0.075, 0.2, tan, 0, 0.01, 0.2, g);
  B(0.03, 0.02, 0.1, m.polymer, 0, 0.05, 0.2, g);
  B(0.042, 0.085, 0.016, m.polymer, 0, 0.006, 0.3, g);
  leftHand(m, g, 0.005, -0.36);
  return { group: g, action, mag, flashAnchor: flash(g, WEAPONS.warden.muzzle) };
}

export function buildPhantom(): WeaponModel {
  const m = mats(0x6ad1ff, 0x1e2024, 0x2a2e33);
  const g = new THREE.Group();
  B(0.05, 0.06, 0.32, m.dark, 0, 0.02, -0.04, g);
  B(0.05, 0.05, 0.46, m.polymer, 0, -0.005, -0.32, g);
  for (let i = 0; i < 6; i++) B(0.052, 0.012, 0.03, m.dark, 0, 0.0, -0.18 - i * 0.06, g);
  C(0.012, 0.3, m.dark, 0, 0.03, -0.68, g, 14);
  C(0.024, 0.1, m.dark, 0, 0.03, -0.83, g, 16);
  B(0.051, 0.003, 0.26, m.accent, 0, 0.051, -0.04, g);
  scopeOn(m, g, 0.09, -0.05, 0.3, 0.021);
  const action = new THREE.Group();
  g.add(action);
  B(0.004, 0.018, 0.05, m.bright, 0.027, 0.025, -0.02, action);
  const mag = new THREE.Group();
  mag.position.set(0, -0.025, -0.05);
  g.add(mag);
  B(0.032, 0.08, 0.07, m.polymer, 0, -0.04, 0, mag);
  const grip = rightHand(m, g, -0.02, 0.1, 0.3);
  B(0.03, 0.09, 0.042, m.polymer, 0, -0.045, 0, grip);
  // skeleton stock
  B(0.012, 0.012, 0.26, m.dark, 0, 0.03, 0.26, g);
  B(0.012, 0.012, 0.24, m.dark, 0, -0.03, 0.27, g);
  B(0.042, 0.1, 0.02, m.polymer, 0, 0.0, 0.4, g);
  B(0.006, 0.006, 0.18, m.steel, -0.012, -0.035, -0.5, g);
  B(0.006, 0.006, 0.18, m.steel, 0.012, -0.035, -0.5, g);
  leftHand(m, g, -0.02, -0.34);
  return { group: g, action, mag, flashAnchor: flash(g, WEAPONS.phantom.muzzle) };
}

export function buildReaper(): WeaponModel {
  const m = mats(0xff4050, 0x2e3324, 0x2a2d30);
  const olive = new THREE.MeshStandardMaterial({ color: 0x3d4430, roughness: 0.65, metalness: 0.1 });
  const g = new THREE.Group();
  B(0.054, 0.066, 0.34, m.dark, 0, 0.02, -0.04, g);
  C(0.015, 0.68, m.dark, 0, 0.03, -0.54, g, 16);
  for (let i = 0; i < 8; i++) B(0.03, 0.003, 0.05, m.polymer, 0, 0.044, -0.34 - i * 0.07, g);
  B(0.05, 0.034, 0.08, m.dark, 0, 0.03, -0.92, g); // muzzle brake
  for (let i = 0; i < 3; i++) B(0.052, 0.006, 0.012, m.polymer, 0, 0.03, -0.9 - i * 0.022, g);
  B(0.05, 0.044, 0.46, olive, 0, -0.008, -0.3, g);
  B(0.055, 0.003, 0.28, m.accent, 0, 0.054, -0.04, g);
  scopeOn(m, g, 0.094, -0.04, 0.34, 0.024, 0xff4050);
  const action = new THREE.Group();
  action.position.set(0.03, 0.03, 0.07);
  g.add(action);
  B(0.045, 0.009, 0.009, m.steel, 0.022, 0, 0, action);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.012, 10, 8), m.steel);
  knob.position.set(0.048, -0.005, 0);
  action.add(knob);
  const mag = new THREE.Group();
  mag.position.set(0, -0.025, -0.03);
  g.add(mag);
  B(0.034, 0.06, 0.08, m.polymer, 0, -0.03, 0, mag);
  const grip = rightHand(m, g, -0.02, 0.1, 0.3);
  B(0.032, 0.09, 0.044, olive, 0, -0.045, 0, grip);
  B(0.046, 0.08, 0.3, olive, 0, 0.0, 0.28, g);
  B(0.034, 0.024, 0.14, m.polymer, 0, 0.05, 0.25, g);
  B(0.048, 0.1, 0.02, m.polymer, 0, -0.004, 0.44, g);
  B(0.007, 0.007, 0.2, m.steel, -0.013, -0.035, -0.55, g);
  B(0.007, 0.007, 0.2, m.steel, 0.013, -0.035, -0.55, g);
  leftHand(m, g, -0.02, -0.32);
  return { group: g, action, mag, flashAnchor: flash(g, WEAPONS.reaper.muzzle), extra: action };
}

export function buildHydra(): WeaponModel {
  const m = mats(0x9cff5a, 0x34382c, 0x3a3e44);
  const g = new THREE.Group();
  B(0.06, 0.07, 0.34, m.dark, 0, 0.03, -0.06, g);
  B(0.064, 0.02, 0.2, m.polymer, 0, 0.075, -0.04, g); // feed cover
  const sh = C(0.03, 0.3, m.dark, 0, 0.03, -0.38, g, 10); // heat shield
  sh.rotation.y = Math.PI / 10;
  for (let i = 0; i < 6; i++) C(0.032, 0.012, m.polymer, 0, 0.03, -0.26 - i * 0.045, g, 10);
  C(0.012, 0.16, m.dark, 0, 0.03, -0.6, g, 12);
  B(0.03, 0.03, 0.05, m.dark, 0, 0.03, -0.69, g);
  B(0.065, 0.003, 0.2, m.accent, 0, 0.0, -0.06, g);
  // holo sight
  B(0.034, 0.014, 0.06, m.dark, 0, 0.09, -0.06, g);
  B(0.003, 0.03, 0.04, m.polymer, -0.02, 0.11, -0.06, g);
  B(0.003, 0.03, 0.04, m.polymer, 0.02, 0.11, -0.06, g);
  const action = new THREE.Group();
  g.add(action);
  B(0.012, 0.012, 0.03, m.steel, 0.034, 0.03, 0.02, action);
  // ammo box + belt
  const mag = new THREE.Group();
  mag.position.set(-0.01, -0.03, -0.08);
  g.add(mag);
  B(0.07, 0.1, 0.1, m.polymer, -0.02, -0.05, 0, mag);
  B(0.072, 0.012, 0.1, m.accent, -0.02, -0.09, 0, mag);
  for (let i = 0; i < 5; i++) B(0.01, 0.014, 0.008, m.bright, 0.02, 0.005 - i * 0.01, 0.0, mag);
  const grip = rightHand(m, g, -0.03, 0.08, 0.3);
  B(0.032, 0.09, 0.042, m.polymer, 0, -0.045, 0, grip);
  B(0.05, 0.085, 0.22, m.polymer, 0, 0.01, 0.24, g);
  B(0.052, 0.095, 0.02, m.dark, 0, 0.006, 0.35, g);
  B(0.007, 0.007, 0.2, m.steel, -0.014, -0.02, -0.46, g); // bipod
  B(0.007, 0.007, 0.2, m.steel, 0.014, -0.02, -0.46, g);
  leftHand(m, g, 0.0, -0.36);
  return { group: g, action, mag, flashAnchor: flash(g, WEAPONS.hydra.muzzle) };
}

export function buildTempest(): WeaponModel {
  const m = mats(0xff7a1a, 0x232528, 0x3a3e44);
  const g = new THREE.Group();
  B(0.056, 0.07, 0.3, m.dark, 0, 0.02, -0.06, g);
  B(0.05, 0.05, 0.24, m.polymer, 0, -0.01, -0.3, g);
  C(0.018, 0.34, m.dark, 0, 0.035, -0.4, g, 14);
  C(0.024, 0.06, m.dark, 0, 0.035, -0.59, g, 14);
  B(0.057, 0.003, 0.2, m.accent, 0, 0.056, -0.06, g);
  B(0.012, 0.016, 0.02, m.bright, 0, 0.065, -0.5, g); // bead sight
  B(0.03, 0.02, 0.03, m.dark, 0, 0.065, 0.02, g); // rear sight
  const action = new THREE.Group();
  g.add(action);
  B(0.004, 0.02, 0.05, m.bright, 0.03, 0.025, -0.04, action);
  // drum
  const mag = new THREE.Group();
  mag.position.set(0, -0.05, -0.12);
  g.add(mag);
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.05, 18), m.polymer);
  drum.rotation.z = Math.PI / 2;
  drum.position.y = -0.04;
  mag.add(drum);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.054, 14), m.accent);
  cap.rotation.z = Math.PI / 2;
  cap.position.y = -0.04;
  mag.add(cap);
  const grip = rightHand(m, g, -0.03, 0.07, 0.3);
  B(0.032, 0.09, 0.042, m.polymer, 0, -0.045, 0, grip);
  B(0.046, 0.08, 0.2, m.polymer, 0, 0.0, 0.22, g);
  B(0.05, 0.09, 0.02, m.dark, 0, -0.004, 0.32, g);
  leftHand(m, g, -0.01, -0.32);
  return { group: g, action, mag, flashAnchor: flash(g, WEAPONS.tempest.muzzle) };
}

export function buildArc(): WeaponModel {
  const m = mats(0x3fe0ff, 0x16181c, 0x2a2e36);
  const coil = new THREE.MeshStandardMaterial({ color: 0x0a1a22, emissive: 0x3fe0ff, emissiveIntensity: 2.6, roughness: 0.3 });
  const g = new THREE.Group();
  B(0.056, 0.07, 0.34, m.dark, 0, 0.02, -0.04, g);
  // twin rails with glowing coils between them
  B(0.012, 0.03, 0.6, m.bright, -0.022, 0.03, -0.5, g);
  B(0.012, 0.03, 0.6, m.bright, 0.022, 0.03, -0.5, g);
  for (let i = 0; i < 8; i++) {
    const c = C(0.017, 0.022, coil, 0, 0.03, -0.26 - i * 0.07, g, 14);
    c.userData.coil = i;
  }
  B(0.07, 0.05, 0.05, m.dark, 0, 0.03, -0.82, g);
  B(0.058, 0.004, 0.3, coil, 0, 0.057, -0.04, g);
  scopeOn(m, g, 0.096, -0.05, 0.28, 0.022, 0x3fe0ff);
  const action = new THREE.Group();
  action.position.set(0.032, 0.03, 0.06);
  g.add(action);
  B(0.04, 0.012, 0.012, m.bright, 0.02, 0, 0, action);
  const mag = new THREE.Group();
  mag.position.set(0, -0.03, -0.04);
  g.add(mag);
  B(0.04, 0.07, 0.07, m.polymer, 0, -0.035, 0, mag);
  B(0.042, 0.016, 0.03, coil, 0, -0.04, 0, mag);
  const grip = rightHand(m, g, -0.02, 0.1, 0.3);
  B(0.032, 0.09, 0.044, m.polymer, 0, -0.045, 0, grip);
  B(0.046, 0.08, 0.28, m.polymer, 0, 0.0, 0.27, g);
  B(0.05, 0.1, 0.02, m.dark, 0, -0.004, 0.42, g);
  leftHand(m, g, -0.02, -0.34);
  return { group: g, action, mag, flashAnchor: flash(g, WEAPONS.arc.muzzle), extra: action };
}

export const MODEL_BUILDERS: Record<WeaponId, () => WeaponModel> = {
  viper: buildViper,
  needle: buildNeedle,
  magnum: buildMagnum,
  bazooka: buildBazooka,
  rpg: buildRpg,
  knife: buildKnife,
  spear: buildSpear,
  pistol: buildPistol,
  smg: buildSmg,
  shotgun: buildShotgun,
  rifle: buildRifle,
  marksman: buildMarksman,
  warden: buildWarden,
  phantom: buildPhantom,
  reaper: buildReaper,
  hydra: buildHydra,
  tempest: buildTempest,
  arc: buildArc,
};
