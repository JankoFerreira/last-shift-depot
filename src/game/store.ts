// The coin store: things you buy once with coins and keep on your profile.
// Prices are checked on the server (server/app.ts imports this file).

export type StoreKind = 'skin' | 'gunskin' | 'pistol';

export interface StoreItem {
  id: string;
  kind: StoreKind;
  name: string;
  price: number;
  blurb: string;
  /** skins: armour colour, visor colour, pattern */
  colors?: { armor: number; visor: number; accent?: number; pattern?: 'camo' | 'stripes' | 'plain' | 'metal' };
  /** pistols: the weapon id it gives you */
  weapon?: string;
}

export const STORE: StoreItem[] = [
  // character skins (everyone in co-op and battle sees these)
  { id: 'skin-desert', kind: 'skin', name: 'Desert Ops', price: 60, blurb: 'Sand camo with a teal visor.', colors: { armor: 0xb59a6a, visor: 0x3fe0d0, pattern: 'camo' } },
  { id: 'skin-urban', kind: 'skin', name: 'Urban Grey', price: 60, blurb: 'Concrete grey with a red visor.', colors: { armor: 0x7c8088, visor: 0xff4050, pattern: 'camo' } },
  { id: 'skin-arctic', kind: 'skin', name: 'Arctic', price: 80, blurb: 'Snow white with an ice-blue visor.', colors: { armor: 0xe6eaee, visor: 0x7fd8ff, pattern: 'plain' } },
  { id: 'skin-tiger', kind: 'skin', name: 'Tiger Stripe', price: 120, blurb: 'Orange and black stripes. Loud.', colors: { armor: 0xd9822b, visor: 0xffe14a, accent: 0x161616, pattern: 'stripes' } },
  { id: 'skin-neon', kind: 'skin', name: 'Neon Runner', price: 150, blurb: 'Black armour with a glowing pink visor.', colors: { armor: 0x1b1c22, visor: 0xff3fd0, accent: 0x5fd0ff, pattern: 'plain' } },
  { id: 'skin-gold', kind: 'skin', name: 'Gold Plated', price: 400, blurb: 'For people who win a lot of pots.', colors: { armor: 0xd4a531, visor: 0xffffff, pattern: 'metal' } },
  // gun skins (your guns, first person)
  { id: 'gun-carbon', kind: 'gunskin', name: 'Carbon Fibre', price: 50, blurb: 'Matte black weave on every gun.', colors: { armor: 0x1d1f23, visor: 0x5fd0ff, pattern: 'plain' } },
  { id: 'gun-desert', kind: 'gunskin', name: 'Desert Tan', price: 50, blurb: 'Flat dark earth furniture.', colors: { armor: 0x9c7f55, visor: 0xffb21a, pattern: 'plain' } },
  { id: 'gun-arctic', kind: 'gunskin', name: 'Arctic Camo', price: 80, blurb: 'White and grey splinter camo.', colors: { armor: 0xd8dde2, visor: 0x7fd8ff, pattern: 'camo' } },
  { id: 'gun-dragon', kind: 'gunskin', name: 'Dragon Red', price: 150, blurb: 'Deep red with glowing orange accents.', colors: { armor: 0x8a1c1c, visor: 0xff7a1a, pattern: 'plain' } },
  { id: 'gun-gold', kind: 'gunskin', name: 'Solid Gold', price: 300, blurb: 'Every gun dipped in gold.', colors: { armor: 0xd4a531, visor: 0xfff0b0, pattern: 'metal' } },
  // starting pistols (your sidearm in missions, and what you spawn with in battle)
  { id: 'pistol-viper', kind: 'pistol', name: 'Viper P-9', price: 120, blurb: 'Fast-firing pistol: 2× the fire rate, a bit less punch.', weapon: 'viper' },
  { id: 'pistol-needle', kind: 'pistol', name: 'Needle M-4', price: 150, blurb: 'Pinpoint accurate, longer range, harder hits.', weapon: 'needle' },
  { id: 'pistol-magnum', kind: 'pistol', name: 'Ironclad .50', price: 180, blurb: 'Hand cannon: 60 damage a shot, slow and loud.', weapon: 'magnum' },
];

export const STORE_BY_ID: Record<string, StoreItem> = Object.fromEntries(STORE.map((s) => [s.id, s]));

/** In-match upgrades paid with coins (battle and missions). */
export const UPGRADES = {
  swap: { name: 'Swap to your favourite gun', price: 1 },
  scope: { name: 'Scope', price: 2 },
  silencer: { name: 'Silencer', price: 2 },
  grip: { name: 'Grip', price: 2 },
} as const;
export type UpgradeId = keyof typeof UPGRADES;

export interface Profile {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'user';
  coins: number;
  wins: number;
  owned: string[];
  equipped: { skin: string; gunskin: string; pistol: string; fav: string };
}

export const STARTING_COINS = 100;
