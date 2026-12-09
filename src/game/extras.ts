// Everything else coins can buy: vehicles, cosmetics, battle call-ins, mystery crates,
// weapon mastery and map weather. Pure data so the server can check prices.

// ---------------------------------------------------------------- vehicles
export type VehicleId = 'quad' | 'boat';
export const VEHICLES: Record<VehicleId, { name: string; price: number; blurb: string; top: number; accel: number; turn: number; water: boolean; land: boolean }> = {
  quad: { name: 'Raptor Quad Bike', price: 600, blurb: 'Four-wheel quad bike: 24 m/s flat out, climbs hills, runs things over.', top: 24, accel: 11, turn: 1.9, water: false, land: true },
  boat: { name: 'Marlin Speedboat', price: 450, blurb: 'Fast on rivers and lakes, crawls on land. Sharks can’t catch you.', top: 26, accel: 12, turn: 1.6, water: true, land: false },
};
/** seconds between spawning your vehicle */
export const VEHICLE_COOLDOWN = 45;

// ---------------------------------------------------------------- cosmetics (everyone in the match sees them)
export type CosSlot = 'tracer' | 'icon' | 'killfx' | 'death' | 'dance';
export interface Cosmetic {
  id: string;
  slot: CosSlot;
  name: string;
  price: number;
  blurb: string;
  /** tracer colour(s) / icon text / effect or sound key */
  value: string;
  crate?: boolean;
}
export const COSMETICS: Cosmetic[] = [
  { id: 'tr-red', slot: 'tracer', name: 'Red Tracers', price: 80, blurb: 'Your bullets leave red streaks.', value: '#ff3a3a' },
  { id: 'tr-green', slot: 'tracer', name: 'Toxic Tracers', price: 80, blurb: 'Acid green streaks.', value: '#6aff3a' },
  { id: 'tr-purple', slot: 'tracer', name: 'Void Tracers', price: 120, blurb: 'Deep purple streaks.', value: '#b04aff' },
  { id: 'tr-gold', slot: 'tracer', name: 'Gold Tracers', price: 200, blurb: 'Every shot looks expensive.', value: '#ffd24a' },
  { id: 'tr-rainbow', slot: 'tracer', name: 'Rainbow Tracers', price: 350, blurb: 'Each shot a different colour.', value: 'rainbow' },
  { id: 'ic-skull', slot: 'icon', name: 'Skull', price: 40, blurb: 'A skull next to your kills in the kill feed.', value: '☠' },
  { id: 'ic-flame', slot: 'icon', name: 'Flame', price: 60, blurb: 'Your kills burn in the feed.', value: '🔥' },
  { id: 'ic-bolt', slot: 'icon', name: 'Lightning', price: 60, blurb: 'Fast hands.', value: '⚡' },
  { id: 'ic-crown', slot: 'icon', name: 'Crown', price: 120, blurb: 'For the king of the island.', value: '👑' },
  { id: 'ic-dragon', slot: 'icon', name: 'Dragon', price: 150, blurb: 'Rare and loud.', value: '🐉' },
  { id: 'ic-ghost', slot: 'icon', name: 'Ghost', price: 0, blurb: 'Crate exclusive.', value: '👻', crate: true },
  { id: 'fx-confetti', slot: 'killfx', name: 'Confetti Pop', price: 100, blurb: 'Your victims burst into confetti.', value: 'confetti' },
  { id: 'fx-lightning', slot: 'killfx', name: 'Lightning Strike', price: 180, blurb: 'A bolt from the sky hits whoever you kill.', value: 'lightning' },
  { id: 'fx-fire', slot: 'killfx', name: 'Inferno', price: 180, blurb: 'Your kills go up in a fireball.', value: 'fire' },
  { id: 'fx-void', slot: 'killfx', name: 'Black Hole', price: 0, blurb: 'Crate exclusive: victims get sucked into the void.', value: 'void', crate: true },
  { id: 'ds-trombone', slot: 'death', name: 'Sad Trombone', price: 60, blurb: 'Wah wah wahhh when you go down.', value: 'trombone' },
  { id: 'ds-scream', slot: 'death', name: 'Wilhelm-ish Scream', price: 60, blurb: 'A long, dramatic scream.', value: 'scream' },
  { id: 'ds-robot', slot: 'death', name: 'Robot Shutdown', price: 80, blurb: 'Powering dowwwn…', value: 'robot' },
  { id: 'ds-boom', slot: 'death', name: 'Self Destruct', price: 120, blurb: 'You blow up (harmlessly) when you die.', value: 'boom' },
  { id: 'dn-spin', slot: 'dance', name: 'Victory Spin', price: 80, blurb: 'Press B to spin on the spot. Also plays when you win.', value: 'spin' },
  { id: 'dn-jump', slot: 'dance', name: 'Jumping Jacks', price: 80, blurb: 'Press B for jumping jacks.', value: 'jacks' },
  { id: 'dn-wave', slot: 'dance', name: 'The Wave', price: 100, blurb: 'Press B to wave at the person you just beat.', value: 'wave' },
  { id: 'dn-floss', slot: 'dance', name: 'Floss', price: 200, blurb: 'Press B. You know the one.', value: 'floss' },
];
export const COS_BY_ID: Record<string, Cosmetic> = Object.fromEntries(COSMETICS.map((c) => [c.id, c]));

// ---------------------------------------------------------------- battle call-ins (bought during a fight)
export type CallId = 'uav' | 'airdrop' | 'mortar' | 'drone' | 'ghost';
export const CALLS: Record<CallId, { name: string; price: number; key: string; blurb: string }> = {
  uav: { name: 'UAV scan', price: 40, key: '1', blurb: 'Everyone on your map for 20 s.' },
  airdrop: { name: 'Airdrop', price: 100, key: '2', blurb: 'A supply crate parachutes where you aim. Anyone can grab it.' },
  mortar: { name: 'Mortar strike', price: 120, key: '3', blurb: 'Six shells hit where you aim, after 3 s.' },
  drone: { name: 'Attack drone', price: 200, key: '4', blurb: 'A drone follows you for 45 s and shoots at anyone near.' },
  ghost: { name: 'Ghost', price: 60, key: '6', blurb: 'Off everyone’s map, and no name tag, for 40 s.' },
};
export const BOUNTY_AMOUNTS = [25, 50, 100];

// ---------------------------------------------------------------- weapon mastery
export const MASTERY_GUNS = ['smg', 'shotgun', 'rifle', 'marksman', 'warden', 'phantom', 'reaper', 'hydra', 'tempest', 'arc', 'pistol', 'viper', 'needle', 'magnum'];
export const MASTERY_LEVELS = [
  // skip = what skipping used to cost (removed); kept only so old skips can be refunded
  { level: 1, kills: 10, name: 'Bronze', skip: 150 },
  { level: 2, kills: 25, name: 'Silver', skip: 300 },
  { level: 3, kills: 50, name: 'Gold', skip: 500 },
  { level: 4, kills: 100, name: 'Diamond', skip: 900 },
  { level: 5, kills: 200, name: 'Dark Matter', skip: 1500 },
];
export function masteryLevel(kills: number) {
  let l = 0;
  for (const m of MASTERY_LEVELS) if (kills >= m.kills) l = m.level;
  return l;
}
/** the gun-skin colours for each mastery camo (SkinColors shape) */
export const MASTERY_CAMOS: Record<number, { armor: number; visor: number; pattern: 'metal' | 'hex' | 'digital'; accent?: number; palette?: number[]; animated?: boolean }> = {
  1: { armor: 0xa0663a, visor: 0xffa060, pattern: 'metal' },
  2: { armor: 0xc8ccd2, visor: 0xffffff, pattern: 'metal' },
  3: { armor: 0xe0b23a, visor: 0xfff0b0, pattern: 'metal' },
  4: { armor: 0x9fe8ff, visor: 0xd8fbff, pattern: 'hex', accent: 0xffffff, palette: [0x6fc8ec, 0xc8f4ff] },
  5: { armor: 0x14101e, visor: 0xb04aff, pattern: 'hex', accent: 0xff3fd0, palette: [0x2a1a40, 0x0a0812], animated: true },
};

// ---------------------------------------------------------------- map weather (the host's unlock applies to the room)
export type VariantId = 'day' | 'night' | 'storm';
export const VARIANTS: Record<Exclude<VariantId, 'day'>, { name: string; price: number; blurb: string }> = {
  night: { name: 'Night maps', price: 400, blurb: 'Every battle map after dark: moonlight, torches on your guns, muzzle flashes light the trees.' },
  storm: { name: 'Storm maps', price: 400, blurb: 'Every battle map in a thunderstorm: heavy rain, fog, lightning and thunder.' },
};

// ---------------------------------------------------------------- mystery crates
export const CRATE_PRICE = 100;
/** crate-only character skins (shifting colours) */
export const CRATE_SKINS = [
  { id: 'skin-aurora', name: 'Aurora', blurb: 'Crate exclusive: colours that slowly shift like the northern lights.', colors: { armor: 0x2a6a6a, visor: 0x7affc8, pattern: 'hex' as const, accent: 0x9affea, palette: [0x1a4a5a, 0x3a8a7a], animated: true } },
  { id: 'skin-inferno', name: 'Inferno', blurb: 'Crate exclusive: glowing lava armour.', colors: { armor: 0x2a1410, visor: 0xff6a1a, pattern: 'camo' as const, palette: [0xc23a14, 0x5a1608, 0xff8a2a], animated: true } },
  { id: 'skin-glitch', name: 'Glitch', blurb: 'Crate exclusive: digital armour that flickers.', colors: { armor: 0x15151c, visor: 0x3affff, pattern: 'digital' as const, palette: [0xff3fd0, 0x3affff, 0x22222c], animated: true } },
];

// ---------------------------------------------------------------- battle entry and prizes
// Each battle map has an entry price (charged once, the map breaks are free). Prizes are paid
// as multiples of the entry, by finishing place, and never add up to more than everyone paid in:
// coins can't be farmed. (Dec 2026, replacing stakes and the doubled pot.)
export const BATTLE_ENTRY: Record<string, number> = {
  farm: 0,
  town: 0,
  canyon: 0,
  frost: 0,
  ember: 0,
};
/** Prize multiples of the entry, 1st place first, by how many players paid in. */
export const PRIZE_SHARES: Record<number, number[]> = {
  1: [1],
  2: [2, 0],
  3: [2, 1, 0],
  4: [2.2, 1.3, 0.5, 0],
};
/**
 * Outskirts Farm and Ghost Town are free to play: the host can put up a bet instead (everyone pays it, up to
 * 1,000). The winner doubles their bet; with 3 or 4 players the runners-up get their bet back.
 */
export const BET_MAPS = ['farm', 'town', 'canyon', 'frost', 'ember'];
export const BET_OPTIONS = [0, 100, 250, 500];
export const BET_SHARES: Record<number, number[]> = {
  1: [1],
  2: [2, 0],
  3: [2, 1, 0],
  4: [2, 1, 1, 0],
};
/** What a battle on this map costs each player (the host's bet on the free maps). */
export const entryFor = (field: string, bet = 0) => (BET_MAPS.includes(field) ? (BET_OPTIONS.includes(bet) ? bet : 0) : (BATTLE_ENTRY[field] ?? 0));
export function prizesFor(players: number, entry: number, field = '') {
  const n = Math.max(1, Math.min(4, players));
  const shares = BET_MAPS.includes(field) ? BET_SHARES[n] : PRIZE_SHARES[n];
  return shares.map((s) => Math.round(s * entry));
}
/** Battle bonuses (headshots, animals, treasure) are capped at this share of the entry (and 100). Practice pays none. */
export const BONUS_SHARE = 0.2;
export const bonusCap = (entry: number) => Math.min(100, Math.round(entry * BONUS_SHARE));

/** Coins everyone starts with (and what the season reset puts everyone back to). */
export const FRESH_COINS = 3000;
/** Each time you use the same call-in in one match it costs this much more. */
export const CALL_ESCALATION = 1.5;
export const callPrice = (base: number, used: number) => Math.round(base * CALL_ESCALATION ** used);

// ---------------------------------------------------------------- prestige titles
/** Shown before your name on name tags, the scoreboard and the lobby. A coin sink for big balances. */
export const TITLES: Record<string, { name: string; price: number; gold?: boolean }> = {
  'title-rookie': { name: 'Rookie Slayer', price: 2500 },
  'title-sharp': { name: 'Sharpshooter', price: 5000 },
  'title-ghost': { name: 'Ghost', price: 8000 },
  'title-railgod': { name: 'Rail God', price: 12000 },
  'title-untouchable': { name: 'Untouchable', price: 20000 },
  'title-legend': { name: 'Legend', price: 40000, gold: true },
};

// ---------------------------------------------------------------- daily reward
export const DAILY_REWARD = 300;
/** Days roll over at midnight South African time (UTC+2). */
const SAST = 2 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;
export const dayStart = (t: number) => Math.floor((t + SAST) / DAY) * DAY - SAST;
export const nextDay = (t: number) => dayStart(t) + DAY;

// ---------------------------------------------------------------- treasure chests
/** Digging up treasure in a paid battle gives a chest; open it in the store (CRATES tab). */
export const CHEST_COINS = [100, 150, 200, 250, 300, 400];

/** Build phase lengths the host can pick (seconds). */
export const BUILD_TIMES = [30, 60, 90, 120];
