// The battle shop: what you can buy and place during the 30-second build phase.
// Prices are checked again on the server (server/index.mjs keeps the same table).

export type ShopId = 'mine' | 'wire' | 'bear' | 'spikes' | 'barbed' | 'wall' | 'trench' | 'shelter' | 'tower' | 'stash';

export interface ShopItem {
  id: ShopId;
  name: string;
  price: number;
  /** trap: hidden, goes off once · hazard: everyone sees it, it stays (barbed wire) · build: cover */
  kind: 'trap' | 'hazard' | 'build' | 'stash';
  blurb: string;
  /** footprint half-size in metres (x, z) before rotation, for placement checks */
  half: [number, number];
}

export const SHOP: ShopItem[] = [
  { id: 'mine', name: 'Landmine', price: 15, kind: 'trap', blurb: 'Buried. Blows up whoever steps on it, you included.', half: [0.4, 0.4] },
  { id: 'wire', name: 'Tripwire', price: 10, kind: 'trap', blurb: 'A 5 m wire at ankle height with a grenade on the end.', half: [2.6, 0.3] },
  { id: 'bear', name: 'Bear trap', price: 12, kind: 'trap', blurb: 'Snaps shut: 35 damage and stuck for 3 seconds.', half: [0.45, 0.45] },
  { id: 'spikes', name: 'Spike pit', price: 12, kind: 'trap', blurb: 'Covered pit: 50 damage and slows you down.', half: [0.9, 0.9] },
  { id: 'barbed', name: 'Barbed wire', price: 10, kind: 'hazard', blurb: 'A 5 m coil of razor wire. Slows anyone crossing it to a crawl and cuts them. It stays.', half: [2.5, 0.45] },
  { id: 'wall', name: 'Barricade', price: 8, kind: 'build', blurb: 'A 4 m wooden wall for cover.', half: [2, 0.2] },
  { id: 'trench', name: 'Trench', price: 20, kind: 'build', blurb: 'An 8 m trench with earth walls and sandbags. Crouch in it and bullets can’t touch you.', half: [4, 1.6] },
  { id: 'shelter', name: 'Hideout', price: 25, kind: 'build', blurb: 'A small hut with a door and a window slit.', half: [1.7, 1.7] },
  { id: 'tower', name: 'Sniper tower', price: 35, kind: 'build', blurb: 'A 5 m platform with stairs. See them coming.', half: [1.6, 2.6] },
  { id: 'stash', name: 'Private stash', price: 30, kind: 'stash', blurb: 'A hidden crate only you can see: rifle, ammo, medkit.', half: [0.5, 0.4] },
];

export const SHOP_BY_ID = Object.fromEntries(SHOP.map((s) => [s.id, s])) as Record<ShopId, ShopItem>;
export const MAX_PLACED = 10;
export const BUILD_TIME = 30;
