import { AMMO, AMMO_GUNS, AMMO_IDS, ATT_TIER_KILLS, ammoId, type AmmoId } from './ammo';
// The coin store: things you buy once with coins and keep on your profile.
// Prices are checked on the server (server/app.ts imports this file).
import type { SkinColors } from './skins';
import { ATT_GUNS, ATT_GUN_NAMES, ATT_TIERS, attId, type AttKind, type AttSet } from './attachments';
import { COSMETICS, CRATE_SKINS, FRESH_COINS, TITLES, VARIANTS, VEHICLES, type CosSlot } from './extras';
import { HELMETS, VESTS } from './armor';

export type StoreKind = 'skin' | 'gunskin' | 'pistol' | 'att' | 'ammo' | 'gun' | 'vehicle' | 'cosmetic' | 'variant' | 'armor' | 'helmet' | 'title';

export interface StoreItem {
  id: string;
  kind: StoreKind;
  name: string;
  price: number;
  blurb: string;
  /** skins: armour colour, visor colour, pattern */
  colors?: SkinColors;
  /** pistols: the weapon id it gives you; attachments: the gun it fits */
  weapon?: string;
  /** attachments: which kind and tier */
  att?: AttKind;
  tier?: number;
  /** special rounds (kind 'ammo') */
  ammo?: AmmoId;
  /** kills with `weapon` needed before it can be bought */
  kills?: number;
  /** cosmetics: which slot */
  slot?: CosSlot;
  /** only from mystery crates, can't be bought */
  crate?: boolean;
}

export const STORE: StoreItem[] = [
  // character skins (everyone in co-op and battle sees these)
  { id: 'skin-desert', kind: 'skin', name: 'Desert Ops', price: 60, blurb: 'Sand camo with a teal visor.', colors: { armor: 0xc2a678, visor: 0x3fe0d0, pattern: 'camo', palette: [0x9c7f55, 0x6e5a3c] } },
  { id: 'skin-urban', kind: 'skin', name: 'Urban Grey', price: 60, blurb: 'Concrete blocks with a red visor.', colors: { armor: 0x8a8e95, visor: 0xff4050, pattern: 'urban', palette: [0x5d6168, 0x3a3d42, 0xb4b8bd] } },
  { id: 'skin-woodland', kind: 'skin', name: 'Woodland', price: 70, blurb: 'Classic forest camo. Disappears in the trees.', colors: { armor: 0x5b6b3a, visor: 0xb6ff5a, pattern: 'camo', palette: [0x3b4a26, 0x7a6440, 0x1f2416] } },
  { id: 'skin-jungle', kind: 'skin', name: 'Jungle Tiger', price: 90, blurb: 'Green tiger stripes for the long grass.', colors: { armor: 0x6f7f3e, visor: 0xffe14a, accent: 0x1c2412, pattern: 'stripes', palette: [0x1c2412] } },
  { id: 'skin-digital', kind: 'skin', name: 'Digital Forest', price: 90, blurb: 'Pixel camo in four greens and browns.', colors: { armor: 0x6b7350, visor: 0x5fd0ff, pattern: 'digital', palette: [0x4a5236, 0x857452, 0x2b2f22] } },
  { id: 'skin-desert-digital', kind: 'skin', name: 'Desert Digital', price: 90, blurb: 'Pixel sand camo.', colors: { armor: 0xc9b48a, visor: 0xff8a1a, pattern: 'digital', palette: [0xa58d64, 0x7d6a4a, 0xe0d2ae] } },
  { id: 'skin-multicam', kind: 'skin', name: 'Multicam', price: 110, blurb: 'Blends in almost anywhere on the island.', colors: { armor: 0x9a8c66, visor: 0x7fd8ff, pattern: 'multicam', palette: [0x6f6a46, 0x4f4a32, 0xb7a77e, 0x3a3226] } },
  { id: 'skin-arctic', kind: 'skin', name: 'Arctic', price: 80, blurb: 'Snow splinter with an ice-blue visor.', colors: { armor: 0xe6eaee, visor: 0x7fd8ff, pattern: 'splinter', palette: [0xb8c2cc, 0x8d98a3] } },
  { id: 'skin-snow-digital', kind: 'skin', name: 'Snow Digital', price: 100, blurb: 'White pixel camo with grey blocks.', colors: { armor: 0xeef1f4, visor: 0x9cff5a, pattern: 'digital', palette: [0xc3cbd3, 0x8e98a2] } },
  { id: 'skin-night', kind: 'skin', name: 'Night Ops', price: 120, blurb: 'Black and charcoal splinter. Made for the dark.', colors: { armor: 0x2a2d33, visor: 0x3fe0d0, pattern: 'splinter', palette: [0x17191d, 0x3d424a] } },
  { id: 'skin-tiger', kind: 'skin', name: 'Tiger Stripe', price: 120, blurb: 'Orange and black stripes. Loud.', colors: { armor: 0xd9822b, visor: 0xffe14a, accent: 0x161616, pattern: 'stripes' } },
  { id: 'skin-ember', kind: 'skin', name: 'Volcanic', price: 140, blurb: 'Charcoal and lava-red camo from the crater.', colors: { armor: 0x2e2a28, visor: 0xff5a1a, pattern: 'camo', palette: [0x7a1e10, 0x161412, 0xc23a14] } },
  { id: 'skin-reef', kind: 'skin', name: 'Reef Digital', price: 140, blurb: 'Navy and sea-blue pixels.', colors: { armor: 0x2f4a6b, visor: 0xffffff, pattern: 'digital', palette: [0x1d3048, 0x4b7aa3, 0x111d2c] } },
  { id: 'skin-neon', kind: 'skin', name: 'Neon Runner', price: 150, blurb: 'Black hex armour with a glowing pink visor.', colors: { armor: 0x1b1c22, visor: 0xff3fd0, accent: 0x5fd0ff, pattern: 'hex', palette: [0x24262e, 0x15161b] } },
  { id: 'skin-gold', kind: 'skin', name: 'Gold Plated', price: 400, blurb: 'For people who win a lot of pots.', colors: { armor: 0xd4a531, visor: 0xffffff, pattern: 'metal' } },
  // gun skins (your guns: you see them, and so does everyone else)
  { id: 'gun-carbon', kind: 'gunskin', name: 'Carbon Fibre', price: 50, blurb: 'Matte black weave on every gun.', colors: { armor: 0x1d1f23, visor: 0x5fd0ff, pattern: 'hex', palette: [0x26292e, 0x141518] } },
  { id: 'gun-desert', kind: 'gunskin', name: 'Desert Tan', price: 50, blurb: 'Flat dark earth furniture.', colors: { armor: 0x9c7f55, visor: 0xffb21a, pattern: 'plain' } },
  { id: 'gun-woodland', kind: 'gunskin', name: 'Woodland', price: 60, blurb: 'Forest camo to match the trees.', colors: { armor: 0x5b6b3a, visor: 0xb6ff5a, pattern: 'camo', palette: [0x3b4a26, 0x7a6440, 0x1f2416] } },
  { id: 'gun-digital', kind: 'gunskin', name: 'Digital', price: 70, blurb: 'Grey pixel camo.', colors: { armor: 0x7c8088, visor: 0xff4050, pattern: 'digital', palette: [0x50545b, 0xa4a8ae, 0x2c2f33] } },
  { id: 'gun-arctic', kind: 'gunskin', name: 'Arctic Camo', price: 80, blurb: 'White and grey splinter camo.', colors: { armor: 0xd8dde2, visor: 0x7fd8ff, pattern: 'splinter', palette: [0xa9b2bb, 0x7d8690] } },
  { id: 'gun-tiger', kind: 'gunskin', name: 'Tiger', price: 100, blurb: 'Orange and black stripes.', colors: { armor: 0xd9822b, visor: 0xffe14a, accent: 0x161616, pattern: 'stripes' } },
  { id: 'gun-multicam', kind: 'gunskin', name: 'Multicam', price: 100, blurb: 'Five-colour blotches.', colors: { armor: 0x9a8c66, visor: 0x7fd8ff, pattern: 'multicam', palette: [0x6f6a46, 0x4f4a32, 0xb7a77e, 0x3a3226] } },
  { id: 'gun-dragon', kind: 'gunskin', name: 'Dragon Red', price: 150, blurb: 'Lava camo with glowing orange accents.', colors: { armor: 0x8a1c1c, visor: 0xff7a1a, pattern: 'camo', palette: [0x5a1010, 0x2a0a0a, 0xc23a14] } },
  { id: 'gun-gold', kind: 'gunskin', name: 'Solid Gold', price: 300, blurb: 'Every gun dipped in gold.', colors: { armor: 0xd4a531, visor: 0xfff0b0, pattern: 'metal' } },
  // premium guns: pick them in the menu, set one as your favourite for U swaps in battles
  { id: 'wpn-tempest', kind: 'gun', name: 'Tempest AA-24', price: 750, blurb: 'Full-auto drum shotgun: 12 shells of 9 pellets. Clears rooms.', weapon: 'tempest' },
  { id: 'wpn-warden', kind: 'gun', name: 'Warden DMR-9', price: 1000, blurb: 'A Vanguard and a sniper in one: full-auto, 4× scope, 34 damage a round.', weapon: 'warden' },
  { id: 'wpn-hydra', kind: 'gun', name: 'Hydra M-60X', price: 1100, blurb: 'Belt-fed LMG: 100 rounds at 750 a minute.', weapon: 'hydra' },
  { id: 'wpn-phantom', kind: 'gun', name: 'Phantom SR-12', price: 1400, blurb: 'Semi-auto sniper: 10 rounds of 110 damage, 6× scope.', weapon: 'phantom' },
  { id: 'wpn-reaper', kind: 'gun', name: 'Reaper .338 HX', price: 2000, blurb: 'Heavy sniper: 240 damage a shot, 10× scope, one body shot kills.', weapon: 'reaper' },
  { id: 'wpn-arc', kind: 'gun', name: 'Arc RX-1 Railgun', price: 3500, blurb: 'Legendary railgun: 380 damage, pin-point at any range, 8× scope.', weapon: 'arc' },
  // starting pistols (your sidearm in missions, and what you spawn with in battle)
  { id: 'pistol-viper', kind: 'pistol', name: 'Viper P-9', price: 120, blurb: 'Full-auto machine pistol: 20 rounds, 900 a minute. Hold the trigger.', weapon: 'viper' },
  { id: 'pistol-needle', kind: 'pistol', name: 'Needle M-4', price: 150, blurb: '55 damage, pin-point accurate, extra headshot damage, quick reload.', weapon: 'needle' },
  { id: 'pistol-magnum', kind: 'pistol', name: 'Ironclad .50', price: 180, blurb: 'Hand cannon: 95 damage a shot, one-shots most heads.', weapon: 'magnum' },
];

// crate-only skins, vehicles, cosmetics and map weather
for (const c of CRATE_SKINS) STORE.push({ id: c.id, kind: 'skin', name: c.name, price: 0, blurb: c.blurb, colors: c.colors, crate: true });
for (const [id, v] of Object.entries(VEHICLES)) STORE.push({ id: `veh-${id}`, kind: 'vehicle', name: v.name, price: v.price, blurb: v.blurb });
for (const c of COSMETICS) STORE.push({ id: c.id, kind: 'cosmetic', name: c.name, price: c.price, blurb: c.blurb, slot: c.slot, crate: c.crate });
for (const [id, v] of Object.entries(VESTS)) STORE.push({ id, kind: 'armor', name: v.name, price: v.price, blurb: v.blurb });
for (const [id, h] of Object.entries(HELMETS)) STORE.push({ id, kind: 'helmet', name: h.name, price: h.price, blurb: h.blurb });
for (const gun of AMMO_GUNS) for (const a of AMMO_IDS) STORE.push({ id: ammoId(gun, a), kind: 'ammo', name: AMMO[a].name, price: AMMO[a].price, blurb: `${AMMO[a].pro}. But: ${AMMO[a].con.toLowerCase()}.`, weapon: gun, ammo: a, kills: AMMO[a].kills });
for (const [id, t] of Object.entries(TITLES)) STORE.push({ id, kind: 'title', name: t.name, price: t.price, blurb: t.gold ? 'Gold, glowing title before your name. The flex of all flexes.' : 'Shown before your name on name tags, the scoreboard and in the lobby.' });
for (const [id, v] of Object.entries(VARIANTS)) STORE.push({ id: `var-${id}`, kind: 'variant', name: v.name, price: v.price, blurb: v.blurb });

// gun attachments: every tier each gun can take
for (const [gun, kinds] of Object.entries(ATT_GUNS))
  for (const [kind, tiers] of Object.entries(kinds) as [AttKind, number[]][])
    for (const tier of tiers) {
      const t = ATT_TIERS[kind].find((x) => x.tier === tier)!;
      STORE.push({ id: attId(gun, kind, tier), kind: 'att', name: t.name, price: t.price, blurb: `${t.blurb} For the ${ATT_GUN_NAMES[gun]}.`, weapon: gun, att: kind, tier, kills: ATT_TIER_KILLS[tier] || undefined });
    }

export const STORE_BY_ID: Record<string, StoreItem> = Object.fromEntries(STORE.map((s) => [s.id, s]));

/** In-match upgrades paid with coins (battle and missions). */
export const UPGRADES = {
  swap: { name: 'Swap to your favourite gun', price: 25 },
  scope: { name: 'Scope', price: 40 },
  silencer: { name: 'Silencer', price: 40 },
  grip: { name: 'Grip', price: 40 },
  mag: { name: 'Bigger magazine', price: 30 },
  armor: { name: 'Armour plates', price: 75 },
} as const;
/** Swapping to a premium store gun mid-match costs this instead. */
export const PREMIUM_SWAP_PRICE = 75;
export type UpgradeId = keyof typeof UPGRADES;

export interface Profile {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'user';
  coins: number;
  wins: number;
  owned: string[];
  equipped: {
    skin: string;
    gunskin: string;
    pistol: string;
    fav: string;
    att: Record<string, AttSet>;
    tracer: string;
    icon: string;
    killfx: string;
    death: string;
    dance: string;
    /** body armour and helmet you wear ('' for none) */
    armor: string;
    helmet: string;
    /** prestige title id ('' for none) */
    title: string;
    /** unopened treasure chests (from battle treasure) */
    chests: number;
    /** special rounds loaded per gun */
    ammo: Record<string, AmmoId>;
    /** mastery camo level chosen per gun */
    gcamo: Record<string, number>;
    /** kills per gun (server-counted) */
    mastery: Record<string, number>;
  };
}

export const STARTING_COINS = FRESH_COINS;
