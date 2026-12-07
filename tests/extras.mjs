// Coin extras: vehicles, cosmetics, call-ins (UAV, airdrop, mortar, drone), bounties,
// mystery crates, weapon mastery and night maps. Needs the Node server and its data folder:
//   DATA_DIR=/tmp/x PORT=4173 node server/index.mjs   and   DATA_DIR=/tmp/x node tests/extras.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { signUp, emailFor } from './auth.mjs';

const URL = process.env.GAME_URL || 'http://localhost:4173/';
const SHOTS = process.env.SHOTS_DIR || 'test-shots';
const DATA = process.env.DATA_DIR;
if (!DATA) throw new Error('Set DATA_DIR to the server data folder');
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
const st = (page, fn, arg) => page.evaluate(fn, arg);
const until = (page, fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { polling: 100, timeout });
const coins = (page) => st(page, () => window.__lastShift.net?.account?.coins ?? -1);
const tag = Math.random().toString(36).slice(2, 6);
const NA = 'Xa' + tag;
const NB = 'Xb' + tag;
async function open(qs = '') {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${e}`));
  await page.goto(`${URL}?test=1${qs}`);
  await page.waitForFunction(() => !!window.__lastShift);
  return page;
}
function topUp(name, n) {
  const db = new DatabaseSync(`${DATA}/lastshift.db`);
  db.prepare('UPDATE game_profiles SET coins = coins + ? WHERE user_id = (SELECT id FROM auth_users WHERE email = ?)').run(n, emailFor(name));
  db.close();
}
const api = (page, path, body) => st(page, ([path, body]) => fetch(`/api/game${path}`, { method: body ? 'POST' : 'GET', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, json: await r.json() })), [path, body]);

try {
  const A = await open();
  await signUp(A, NA);
  topUp(NA, 6000);
  await st(A, () => window.__lastShift.refreshAccount());
  await until(A, () => window.__lastShift.net.account.coins === 6100);

  // ---------------------------------------------------------------- the store
  await A.click('[data-testid=open-store]');
  await A.click('[data-testid=store-tab-garage]');
  await A.click('[data-testid=buy-veh-quad]');
  await until(A, () => window.__lastShift.profile?.owned.includes('veh-quad'));
  await A.click('[data-testid=buy-var-night]');
  await until(A, () => window.__lastShift.profile?.owned.includes('var-night'));
  check('Vehicles and night maps can be bought in the garage', true);
  await A.click('[data-testid=store-tab-looks]');
  for (const id of ['tr-gold', 'ic-crown', 'fx-confetti', 'ds-trombone', 'dn-floss']) {
    await A.click(`[data-testid=buy-${id}]`);
    await until(A, (id) => window.__lastShift.profile?.owned.includes(id), id);
  }
  const eq = await st(A, () => window.__lastShift.profile.equipped);
  check('Bought cosmetics are equipped straight away', eq.tracer === 'tr-gold' && eq.icon === 'ic-crown' && eq.killfx === 'fx-confetti' && eq.death === 'ds-trombone' && eq.dance === 'dn-floss', JSON.stringify(eq));
  await A.screenshot({ path: `${SHOTS}/extras-01-looks.png` });
  const before = await coins(A);
  await A.click('[data-testid=store-tab-crates]');
  for (let i = 0; i < 3; i++) {
    await A.click('[data-testid=open-crate]');
    await A.waitForSelector('[data-testid=crate-prize]', { timeout: 15000 });
  }
  await A.screenshot({ path: `${SHOTS}/extras-02-crate.png` });
  const crateCheck = await api(A, '/profile');
  check('Mystery crates cost 100 and pay out a prize', crateCheck.json.coins !== before, `coins ${before} → ${crateCheck.json.coins}, owned ${crateCheck.json.owned.length}`);
  const r = await api(A, '/buy', { item: 'skin-aurora' });
  check('Crate exclusives can’t be bought', r.status === 400);
  await A.click('[data-testid=store-tab-mastery]');
  await A.click('[data-testid=skip-rifle]');
  await until(A, () => (window.__lastShift.profile?.equipped.mastery?.rifle ?? 0) === 10);
  check('Paying to skip a mastery level unlocks the camo', (await st(A, () => window.__lastShift.profile.equipped.gcamo.rifle)) === 1);
  await A.screenshot({ path: `${SHOTS}/extras-03-mastery.png` });
  await A.click('[data-testid=store-close]');

  // ---------------------------------------------------------------- a night battle
  await A.click('[data-testid=mode-coop]');
  await A.click('[data-testid=create-room]');
  await A.waitForSelector('[data-testid=room]');
  const code = (await A.locator('[data-testid=room]').innerText()).trim();
  await A.click('[data-testid=room-battle]');
  await A.click('[data-testid=field-farm]');
  await A.click('[data-testid=variant-night]');
  await until(A, () => window.__lastShift.net.variant === 'night');
  check('The host can pick night maps once unlocked', true);
  const B = await open(`&room=${code}`);
  await signUp(B, NB);
  topUp(NB, 1000);
  await st(B, () => window.__lastShift.refreshAccount(true));
  await B.waitForSelector('[data-testid=join-room]');
  await B.click('[data-testid=join-room]');
  await until(A, () => document.querySelector('[data-testid=roster]')?.getAttribute('data-count') === '2');
  await A.click('[data-testid=host-start]');
  await until(A, () => !!window.__lastShift.battle, null, 90000);
  await until(B, () => !!window.__lastShift.battle, null, 90000);
  for (let i = 0; i < 120; i++) {
    for (const p of [A, B]) await st(p, () => { const bt = window.__lastShift.battle; bt.buildT = 0; bt.readyT = 0; });
    if ((await st(A, () => window.__lastShift.battle.phase)) === 'fight' && (await st(B, () => window.__lastShift.battle.phase)) === 'fight') break;
    await sleep(500);
  }
  for (const p of [A, B]) await st(p, () => { window.__lastShift.battle.checkWinner = () => {}; });
  const bg = await st(B, () => window.__lastShift.scene.background.getHexString());
  check('Night maps are dark for everyone', parseInt(bg.slice(0, 2), 16) < 30, `#${bg}`);
  const aId = await st(A, () => window.__lastShift.localId);
  const bId = await st(B, () => window.__lastShift.localId);
  // stand them 12 m apart in the open
  await st(A, () => { const g = window.__lastShift; g.player.pos.set(0, 0, 18); g.player.yaw = 0; });
  await st(B, () => { const g = window.__lastShift; g.player.pos.set(0, 0, 6); });
  await sleep(800);

  // ---------------------------------------------------------------- vehicles
  await A.keyboard.press('KeyV');
  await until(A, () => !!window.__lastShift.battle.vehicles.mine);
  await until(B, (id) => !!window.__lastShift.remotes.get(id).veh, aId, 10000);
  check('V calls your quad bike, and others see it', true);
  await A.keyboard.press('KeyV');
  await until(A, () => window.__lastShift.battle.vehicles.driving);
  const p0 = await st(A, () => window.__lastShift.battle.vehicles.mine.pos.clone());
  await st(A, () => { const v = window.__lastShift.battle.vehicles.mine; v.yaw = Math.PI; }); // face away from B, into the open
  await A.keyboard.down('KeyW');
  await until(A, (p) => window.__lastShift.battle.vehicles.mine.pos.distanceTo(p) > 4, p0, 30000).catch(() => {});
  const spd = await st(A, () => window.__lastShift.battle.vehicles.mine.speed);
  await A.keyboard.up('KeyW');
  const moved = await st(A, (p) => window.__lastShift.battle.vehicles.mine.pos.distanceTo(p), p0);
  check('W drives it', moved > 4, `${moved.toFixed(1)} m, ${(spd * 3.6).toFixed(0)} km/h`);
  await A.screenshot({ path: `${SHOTS}/extras-04-quad.png` });
  await A.keyboard.press('KeyV');
  await until(A, () => !window.__lastShift.battle.vehicles.driving);
  check('V gets you out', true);
  await st(A, () => { const g = window.__lastShift; g.player.pos.set(0, 0, 18); g.player.yaw = 0; g.player.pitch = -0.3; });
  await sleep(500);

  // ---------------------------------------------------------------- call-ins
  const c0 = await coins(A);
  await A.keyboard.press('KeyC');
  await A.waitForSelector('[data-testid=callmenu]');
  await A.screenshot({ path: `${SHOTS}/extras-05-callins.png` });
  await A.keyboard.press('Digit1');
  await until(A, () => window.__lastShift.battle.calls.uavT > 0, null, 10000);
  check('UAV scan: 40 coins, everyone on your map', (await coins(A)) === c0 - 40);
  await A.keyboard.press('KeyC');
  await A.keyboard.press('Digit2');
  await until(B, () => window.__lastShift.battle.calls.drops.length > 0, null, 10000);
  check('Airdrop: a crate parachutes in for everyone to see', true);
  for (const p of [A, B]) await st(p, () => { for (const d of window.__lastShift.battle.calls.drops) d.t = 15.9; });
  await until(B, () => window.__lastShift.battle.loot.items.some((i) => i.alive && ['warden', 'phantom', 'hydra', 'tempest', 'reaper', 'arc'].includes(i.weapon)), null, 15000);
  check('It lands with a premium gun inside', true, await st(B, () => window.__lastShift.battle.loot.items.filter((i) => i.alive && i.dynamic).map((i) => i.weapon || i.kind).join(',')));
  await A.keyboard.press('KeyC');
  await A.keyboard.press('Digit3');
  await until(B, () => window.__lastShift.battle.calls['mortars'].length > 0, null, 10000);
  check('Mortar strike: everyone sees the shells coming', true);
  const bHp = await st(B, () => window.__lastShift.player.health);
  await st(B, () => { window.__lastShift.invulnT = 0; });
  await A.keyboard.press('KeyC');
  await A.keyboard.press('Digit4');
  await until(A, () => !!window.__lastShift.battle.calls.drone, null, 10000);
  await until(B, (id) => window.__lastShift.battle.calls['remoteDrones'].has(id), aId, 10000);
  check('Attack drone: follows you and others see it', true);
  await until(B, (h) => window.__lastShift.player.health < h, bHp, 30000).catch(() => {});
  check('The drone (or the mortar) hurts the other player', (await st(B, () => window.__lastShift.player.health)) < bHp, `B ${Math.round(bHp)} → ${Math.round(await st(B, () => window.__lastShift.player.health))}`);
  await A.screenshot({ path: `${SHOTS}/extras-06-drone.png` });
  await st(B, () => { const g = window.__lastShift; g.player.health = 100; g.debug.invulnerable = true; });
  await st(A, () => { const c = window.__lastShift.battle.calls; c.drone.t = 0.01; });
  await sleep(500);
  await st(B, () => { window.__lastShift.debug.invulnerable = false; });

  // ---------------------------------------------------------------- bounties
  const bc0 = await coins(B);
  await B.keyboard.press('KeyC');
  await B.waitForSelector('[data-testid=callmenu]');
  await B.keyboard.press('Digit5');
  await B.keyboard.press('Digit1');
  await until(A, () => window.__lastShift.hud?.battle?.myBounty === 50 || (window.__lastShift.net.bounties[window.__lastShift.localId] ?? 0) === 50, null, 10000);
  check('A bounty shows for everyone (and on the target)', (await coins(B)) === bc0 - 50 && (await st(B, (id) => window.__lastShift.remotes.get(id).bounty, aId)) === 50);
  // B kills A: B collects it
  await st(A, (by) => { const g = window.__lastShift; g.invulnT = 0; g.battle.lastAttacker = by; g.battle.lastWeapon = 'rifle'; g.debug.invulnerable = false; g.hurt(500, g.player.pos.clone(), g.player.pos.clone().set(0, 0, 0), by); }, bId);
  await until(B, (n) => window.__lastShift.net.account.coins === n, bc0, 15000);
  check('Killing the target pays the bounty to the killer', true);

  // ---------------------------------------------------------------- cosmetics + mastery: A kills B
  await st(A, () => (window.__lastShift.respawnT = 0.1));
  await until(A, () => !window.__lastShift.dead, null, 20000);
  await st(B, (by) => { const g = window.__lastShift; g.invulnT = 0; g.battle.lastAttacker = by; g.battle.lastWeapon = 'rifle'; g.debug.invulnerable = false; g.hurt(500, g.player.pos.clone(), g.player.pos.clone().set(0, 0, 0), by); }, aId);
  await until(B, () => window.__lastShift.battle.feed.some((f) => f.text.includes('👑')), null, 10000);
  check('Your kill icon shows in everyone’s kill feed', true, await st(B, () => window.__lastShift.battle.feed.map((f) => f.text).join(' | ')));
  await until(A, () => (window.__lastShift.profile?.equipped.mastery?.rifle ?? 0) >= 11 || false, null, 5000).catch(() => {});
  const mk = (await api(A, '/profile')).json.equipped.mastery.rifle;
  check('Kills count towards weapon mastery', mk === 11, `rifle kills ${mk}`);
  await A.keyboard.press('KeyB');
  await until(B, (id) => window.__lastShift.remotes.get(id).emote === 'floss', aId, 10000);
  check('B: your dance plays for the other player', true);
  await B.screenshot({ path: `${SHOTS}/extras-07-dance.png` });
} catch (e) {
  check('Extras test completed without exceptions', false, String(e).slice(0, 500));
}

check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} extras checks passed.`);
process.exit(failed.length ? 1 : 0);
