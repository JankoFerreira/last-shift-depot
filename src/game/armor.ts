// Body armour and helmets: bought in the store, worn in battles and co-op.
// Pure data and maths (server/app.ts reads the prices through store.ts).

export type VestId = 'armor-kevlar' | 'armor-plate' | 'armor-jugg';
export type HelmetId = 'helm-ballistic' | 'helm-titan';

export interface VestDef {
  name: string;
  price: number;
  blurb: string;
  /** armour points you start every life with */
  armor: number;
  /** share of each body hit the armour takes */
  absorb: number;
  /** ceramic plates: stop one shot that would have killed you, then shatter */
  plates: boolean;
  /** explosions are multiplied by this */
  blast: number;
  /** movement speed multiplier */
  weight: number;
  /** short code sent to other players so they see it */
  code: 'k' | 'p' | 'j';
}

export interface HelmetDef {
  name: string;
  price: number;
  blurb: string;
  /** headshot damage is multiplied by this while the helmet is on */
  head: number;
  /** headshots it takes before it's knocked off */
  hits: number;
  code: 'b' | 't';
}

export const VESTS: Record<VestId, VestDef> = {
  'armor-kevlar': {
    name: 'Kevlar Vest',
    price: 350,
    blurb: '50 armour every life. Takes half of every body hit. Light, no slow-down.',
    armor: 50,
    absorb: 0.5,
    plates: false,
    blast: 1,
    weight: 1,
    code: 'k',
  },
  'armor-plate': {
    name: 'Plate Carrier',
    price: 1200,
    blurb: '100 armour, takes 60% of body hits. Ceramic plates stop ONE killing shot (yes, even the railgun), then shatter.',
    armor: 100,
    absorb: 0.6,
    plates: true,
    blast: 0.85,
    weight: 0.97,
    code: 'p',
  },
  'armor-jugg': {
    name: 'Juggernaut Suit',
    price: 3000,
    blurb: '200 armour, takes 70% of body hits, plates stop a killing shot, explosions do half. You move 10% slower and everyone can see you coming.',
    armor: 200,
    absorb: 0.7,
    plates: true,
    blast: 0.5,
    weight: 0.9,
    code: 'j',
  },
};

export const HELMETS: Record<HelmetId, HelmetDef> = {
  'helm-ballistic': {
    name: 'Ballistic Helmet',
    price: 500,
    blurb: 'Headshots do 40% less, and your vest protects you from them too. Knocked off after 2 headshots.',
    head: 0.6,
    hits: 2,
    code: 'b',
  },
  'helm-titan': {
    name: 'Titan Face Shield',
    price: 1400,
    blurb: 'Full face shield: headshots do 55% less. Takes 3 headshots before it comes off.',
    head: 0.45,
    hits: 3,
    code: 't',
  },
};

export const VEST_BY_CODE = Object.fromEntries(Object.entries(VESTS).map(([id, v]) => [v.code, id])) as Record<string, VestId>;
export const HELMET_BY_CODE = Object.fromEntries(Object.entries(HELMETS).map(([id, h]) => [h.code, id])) as Record<string, HelmetId>;

/** In-match refill (U, 6): vest back to full, plates and helmet back on. */
export const ARMOR_REFILL_PRICE = 75;
/** Without a vest, plates you pick up or buy give you this much. */
export const BARE_ARMOR = 50;
/** An armour plate pickup on the map. */
export const PLATE_PICKUP = 25;
/** Health you're left on when ceramic plates stop a killing shot. */
export const PLATE_SAVE_HP = 10;

export interface ArmorState {
  armor: number;
  /** ceramic plates still intact */
  plates: boolean;
  /** headshots the helmet can still take (0 = no helmet) */
  helm: number;
}

export interface HitResult {
  /** damage to health */
  health: number;
  /** plates stopped a killing shot */
  saved: boolean;
  /** helmet was knocked off by this hit */
  helmOff: boolean;
  /** armour took some of it */
  absorbed: number;
}

/**
 * Work out what a hit does. Mutates `s`.
 * Headshots without a helmet go straight to health. Plates only save you while you
 * still have armour, and only on hits that would kill you.
 */
export function armorHit(
  s: ArmorState,
  vest: VestDef | null,
  helmet: HelmetDef | null,
  dmg: number,
  hp: number,
  kind: '' | 'head' | 'blast',
  ammo?: { armorSoak: number; platesWork: boolean; bare: number } | null,
): HitResult {
  const res: HitResult = { health: dmg, saved: false, helmOff: false, absorbed: 0 };
  // hollow points hit harder on bare targets
  if (ammo && ammo.bare !== 1 && s.armor <= 0 && (kind !== 'head' || !helmet || s.helm <= 0)) dmg *= ammo.bare;
  if (kind === 'head') {
    if (!helmet || s.helm <= 0) {
      res.health = dmg;
      return res;
    }
    dmg *= helmet.head;
    s.helm--;
    res.helmOff = s.helm <= 0;
  }
  if (kind === 'blast' && vest) dmg *= vest.blast;
  if (s.armor > 0) {
    const absorb = Math.min(0.95, (vest?.absorb ?? 0.5) * (ammo?.armorSoak ?? 1));
    const soak = Math.min(s.armor, dmg * absorb);
    s.armor -= soak;
    dmg -= soak;
    res.absorbed = soak;
  }
  res.health = dmg;
  if (dmg >= hp && s.plates && (ammo?.platesWork ?? true) && (s.armor > 0 || res.absorbed > 0)) {
    // the plates take it and shatter
    res.health = Math.max(0, hp - PLATE_SAVE_HP);
    res.saved = true;
    s.plates = false;
    s.armor = 0;
  }
  return res;
}
