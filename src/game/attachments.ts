// Gun attachments you buy once in the store and keep: scopes, grips, silencers and magazines,
// each in tiers, per gun. Pure data so the server can check prices (server/app.ts imports it).

export type AttKind = 'scope' | 'grip' | 'silencer' | 'mag';
export const ATT_KINDS: AttKind[] = ['scope', 'grip', 'silencer', 'mag'];

export interface AttTier {
  tier: number;
  name: string;
  price: number;
  blurb: string;
}

export const ATT_TIERS: Record<AttKind, AttTier[]> = {
  scope: [
    { tier: 1, name: 'Red Dot', price: 40, blurb: '1.4× zoom with a clean dot.' },
    { tier: 2, name: 'Holo 2×', price: 70, blurb: '2× zoom, wide view.' },
    { tier: 3, name: 'ACOG 4×', price: 120, blurb: '4× scope for mid-range fights.' },
    { tier: 4, name: 'Sniper 8×', price: 180, blurb: '8× scope for the long shots.' },
  ],
  grip: [
    { tier: 1, name: 'Vertical Grip', price: 40, blurb: '25% less recoil.' },
    { tier: 2, name: 'Angled Grip', price: 80, blurb: '45% less recoil, tighter spread.' },
  ],
  silencer: [
    { tier: 1, name: 'Suppressor', price: 50, blurb: 'Quiet shots, 8% less damage.' },
    { tier: 2, name: 'Pro Suppressor', price: 100, blurb: 'Quiet shots, no damage lost.' },
  ],
  mag: [
    { tier: 1, name: 'Extended Mag', price: 50, blurb: '50% more rounds per magazine.' },
    { tier: 2, name: 'Drum Mag', price: 100, blurb: 'Double the rounds per magazine.' },
  ],
};

/** Which tiers each gun can take. */
export const ATT_GUNS: Record<string, Partial<Record<AttKind, number[]>>> = {
  smg: { scope: [1, 2], grip: [1, 2], silencer: [1, 2], mag: [1, 2] },
  shotgun: { scope: [1], grip: [1, 2], silencer: [1], mag: [1, 2] },
  rifle: { scope: [1, 2, 3, 4], grip: [1, 2], silencer: [1, 2], mag: [1, 2] },
  marksman: { scope: [4], grip: [1, 2], silencer: [1, 2], mag: [1, 2] }, // already has a 4× scope
  warden: { grip: [1, 2], silencer: [1, 2], mag: [1, 2] },
  phantom: { grip: [1, 2], silencer: [1, 2], mag: [1, 2] },
  reaper: { grip: [1, 2], silencer: [1, 2], mag: [1] },
  hydra: { scope: [1, 2, 3], grip: [1, 2], mag: [1] },
  tempest: { scope: [1], grip: [1, 2], mag: [1, 2] },
  arc: { grip: [1, 2], mag: [1] },
  pistol: { scope: [1], silencer: [1, 2], mag: [1, 2] },
  viper: { scope: [1], silencer: [1, 2], mag: [1, 2] },
  needle: { scope: [1, 2], silencer: [1, 2], mag: [1, 2] },
  magnum: { scope: [1, 2], silencer: [1], mag: [1] },
};

export const ATT_GUN_NAMES: Record<string, string> = {
  smg: 'Hornet SMG',
  shotgun: 'Breacher shotgun',
  rifle: 'Vanguard rifle',
  marksman: 'Longshot marksman',
  warden: 'Warden DMR',
  phantom: 'Phantom sniper',
  reaper: 'Reaper heavy sniper',
  hydra: 'Hydra LMG',
  tempest: 'Tempest auto shotgun',
  arc: 'Arc railgun',
  pistol: 'Nightjar pistol',
  viper: 'Viper pistol',
  needle: 'Needle pistol',
  magnum: 'Ironclad .50',
};

export const attId = (gun: string, kind: AttKind, tier: number) => `att-${gun}-${kind}-${tier}`;

export function parseAtt(id: string): { gun: string; kind: AttKind; tier: number } | null {
  const m = /^att-([a-z]+)-(scope|grip|silencer|mag)-(\d)$/.exec(id);
  if (!m) return null;
  const tier = Number(m[3]);
  if (!ATT_GUNS[m[1]]?.[m[2] as AttKind]?.includes(tier)) return null;
  return { gun: m[1], kind: m[2] as AttKind, tier };
}

export function attTier(kind: AttKind, tier: number) {
  return ATT_TIERS[kind].find((t) => t.tier === tier) ?? null;
}

/** Attachments on one gun: tier per kind (0 = none). */
export type AttSet = Partial<Record<AttKind, number>>;

/** What each tier does. */
export const ATT_EFFECT = {
  /** ADS field of view per scope tier (the base camera is 75°) */
  scopeFov: [0, 54, 40, 22, 11],
  /** scopes this strong use the full-screen scope overlay */
  overlayFrom: 3,
  recoil: [1, 0.75, 0.55],
  spread: [1, 0.9, 0.78],
  silencerDamage: [1, 0.92, 1],
  mag: [1, 1.5, 2],
};
