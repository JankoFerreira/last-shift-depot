// Special ammunition and kill-locked upgrades. Kills with a gun unlock its better attachments and
// its special rounds; you still have to buy them. Every special round has a drawback.
// Pure data (the server checks prices and kill counts through store.ts / server/app.ts).

export type AmmoId = 'hp' | 'ap' | 'inc' | 'exp';

export interface AmmoDef {
  name: string;
  short: string;
  /** kills with this gun needed before you can buy it */
  kills: number;
  price: number;
  pro: string;
  con: string;
  /** damage multiplier on every hit */
  dmg: number;
  /** bonus multiplier against targets with no armour (robots, drones, unarmoured players) */
  bare: number;
  /** how much of its normal share armour soaks from these rounds */
  armorSoak: number;
  /** whether ceramic plates can still stop a killing shot */
  platesWork: boolean;
  /** magazine and fire-rate multipliers */
  mag: number;
  rate: number;
  /** tracer colour forced on (everyone sees where you shoot from) */
  tracer?: number;
}

export const AMMO: Record<AmmoId, AmmoDef> = {
  hp: {
    name: 'Hollow Point',
    short: 'HP',
    kills: 10,
    price: 150,
    pro: '+25% damage to anything without armour',
    con: 'Armour soaks 60% more of every hit',
    dmg: 1,
    bare: 1.25,
    armorSoak: 1.6,
    platesWork: true,
    mag: 1,
    rate: 1,
  },
  ap: {
    name: 'Armour-Piercing',
    short: 'AP',
    kills: 25,
    price: 300,
    pro: 'Goes through armour, and plates can’t save them',
    con: '15% less damage',
    dmg: 0.85,
    bare: 1,
    armorSoak: 0.3,
    platesWork: false,
    mag: 1,
    rate: 1,
  },
  inc: {
    name: 'Incendiary',
    short: 'INC',
    kills: 50,
    price: 450,
    pro: 'Sets players on fire: 3 damage a second for 4 seconds',
    con: '10% less damage, and bright orange tracers give your position away',
    dmg: 0.9,
    bare: 1,
    armorSoak: 1,
    platesWork: true,
    mag: 1,
    rate: 1,
    tracer: 0xff7a1a,
  },
  exp: {
    name: 'Explosive Tip',
    short: 'EXP',
    kills: 100,
    price: 700,
    pro: 'Each hit bursts: 35% splash damage to anyone within 2 m',
    con: '30% smaller magazine and 15% slower fire rate',
    dmg: 1,
    bare: 1,
    armorSoak: 1,
    platesWork: true,
    mag: 0.7,
    rate: 1.15,
  },
};
export const AMMO_IDS = Object.keys(AMMO) as AmmoId[];
/** Guns that can take special rounds. */
export const AMMO_GUNS = ['smg', 'shotgun', 'rifle', 'marksman', 'warden', 'phantom', 'reaper', 'hydra', 'tempest', 'arc', 'pistol', 'viper', 'needle', 'magnum'];

/** Burning (incendiary): damage per second and how long. */
export const BURN_DPS = 3;
export const BURN_TIME = 4;
/** Explosive tips: splash radius and share of the hit. */
export const SPLASH_R = 2;
export const SPLASH_SHARE = 0.35;

export const ammoId = (gun: string, a: AmmoId) => `ammo-${gun}-${a}`;
export function parseAmmo(id: string): { gun: string; ammo: AmmoId } | null {
  const m = /^ammo-([a-z]+)-(hp|ap|inc|exp)$/.exec(id);
  if (!m || !AMMO_GUNS.includes(m[1])) return null;
  return { gun: m[1], ammo: m[2] as AmmoId };
}

/** Kills with a gun needed to buy an attachment tier for it (tier 1 is open to everyone). */
export const ATT_TIER_KILLS = [0, 0, 10, 25, 50];
