// The December update: daily reward, treasure chests, kill-locked attachments and special rounds,
// trenches and barbed wire, climbing to any height, foxhole peeking, burning, and leaving a battle forfeits it.
//   DATA_DIR=/tmp/x PORT=4173 node server/index.mjs   and   DATA_DIR=/tmp/x node tests/update.mjs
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
const NA = 'Ua' + tag;
const NB = 'Ub' + tag;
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





const setEq = (name, patch) => {
  const db = new DatabaseSync(`${DATA}/lastshift.db`);
  const row = db.prepare('SELECT equipped FROM game_profiles WHERE user_id = (SELECT id FROM auth_users WHERE email = ?)').get(emailFor(name));
  db.prepare('UPDATE game_profiles SET equipped = ? WHERE user_id = (SELECT id FROM auth_users WHERE email = ?)').run(JSON.stringify({ ...JSON.parse(row.equipped || '{}'), ...patch }), emailFor(name));
  db.close();
};

try {
  const A = await open();
  globalThis.__A = A;
  await signUp(A, NA);

  // ---------------------------------------------------------------- daily reward
  await A.waitForSelector('[data-testid=daily]');
  const c0 = await coins(A);
  await A.click('[data-testid=daily]');
  await until(A, (c) => window.__lastShift.net.account.coins === c + 300, c0, 10000);
  await A.waitForSelector('[data-testid=daily-wait]');
  check('The daily reward gives 300 coins', true, `${c0} → ${c0 + 300}`);
  const again = await api(A, '/daily', {});
  check('…once a day', again.status === 400 && /Already/.test(again.json.error));

  // ---------------------------------------------------------------- kill-locked attachments and ammo
  const lockedBuy = await api(A, '/buy', { item: 'att-rifle-scope-2' });
  check('Better attachments are locked until you have kills with that gun', lockedBuy.status === 400 && /10 kills/.test(lockedBuy.json.error), lockedBuy.json.error);
  const lockedAmmo = await api(A, '/buy', { item: 'ammo-rifle-hp' });
  check('Special rounds are locked too', lockedAmmo.status === 400);
  setEq(NA, { mastery: { rifle: 30 }, chests: 2 });
  topUp(NA, 3000);
  await st(A, () => window.__lastShift.refreshAccount());
  await A.click('[data-testid=open-store]');
  await A.click('[data-testid=store-tab-att]');
  await A.click('[data-testid=attgun-rifle]');
  check('The store shows what’s still locked (tier 4 needs 50 kills)', (await A.locator('[data-testid=lock-att-rifle-scope-4]').count()) === 1 && (await A.locator('[data-testid=lock-att-rifle-scope-2]').count()) === 0);
  await A.click('[data-testid=buy-att-rifle-scope-3]');
  await until(A, () => window.__lastShift.profile?.owned.includes('att-rifle-scope-3'), null, 10000);
  check('With 30 kills, tier 3 can be bought (it still costs coins)', true);
  await A.click('[data-testid=store-tab-ammo]');
  await A.click('[data-testid=ammogun-rifle]');
  check('Incendiary still needs 50 kills', (await A.locator('[data-testid=lock-ammo-rifle-inc]').count()) === 1);
  await A.screenshot({ path: `${SHOTS}/update-01-ammo.png` });
  await A.click('[data-testid=buy-ammo-rifle-ap]');
  await until(A, () => window.__lastShift.profile?.equipped.ammo?.rifle === 'ap', null, 10000);
  check('Buying armour-piercing rounds loads them into the rifle', true);
  await A.click('[data-testid=buy-ammo-rifle-hp]');
  await until(A, () => window.__lastShift.profile?.equipped.ammo?.rifle === 'hp', null, 10000);
  await A.click('[data-testid=equip-ammo-rifle-ap]');
  await until(A, () => window.__lastShift.profile?.equipped.ammo?.rifle === 'ap', null, 10000);
  check('You can switch between rounds you own', true);
  // treasure chests
  await A.click('[data-testid=store-tab-crates]');
  check('Treasure chests show in the store', (await A.locator('[data-testid=chest-count]').innerText()) === '2');
  await A.click('[data-testid=open-chest]');
  await A.waitForSelector('[data-testid=crate-prize]', { timeout: 15000 });
  await until(A, () => document.querySelector('[data-testid=chest-count]')?.textContent === '1');
  check('Opening a chest gives a prize', true, await A.locator('[data-testid=crate-box]').innerText());
  await A.screenshot({ path: `${SHOTS}/update-02-chest.png` });
  await A.click('[data-testid=store-close]');
  setEq(NA, { mastery: { rifle: 120 } });
  await st(A, () => window.__lastShift.refreshAccount());
  const exp = await api(A, '/buy', { item: 'ammo-rifle-exp' });
  await st(A, () => window.__lastShift.refreshAccount());
  await until(A, () => window.__lastShift.profile?.equipped.ammo?.rifle === 'exp', null, 10000);
  const mag = await st(A, () => window.__lastShift.vm.magOf('rifle'));
  check('Explosive tips cost you magazine size', exp.status === 200 && mag === 21, `rifle mag ${mag} (30 normally)`);
  await api(A, '/equip', { slot: 'ammo', gun: 'rifle', item: 'inc' }).then(() => api(A, '/buy', { item: 'ammo-rifle-inc' }));
  await st(A, () => window.__lastShift.refreshAccount());

  // ---------------------------------------------------------------- a paid battle on the farm
  await A.click('[data-testid=mode-coop]');
  await A.click('[data-testid=create-room]');
  await A.waitForSelector('[data-testid=room]');
  const code = (await A.locator('[data-testid=room]').innerText()).trim();
  await A.click('[data-testid=room-battle]');
  await A.click('[data-testid=field-farm]');
  await A.click('[data-testid=bet-250]');
  const B = await open(`&room=${code}`);
  await signUp(B, NB);
  await B.waitForSelector('[data-testid=join-room]');
  await B.click('[data-testid=join-room]');
  await until(A, () => document.querySelector('[data-testid=roster]')?.getAttribute('data-count') === '2');
  // the host picks a longer build phase
  await A.click('[data-testid=build-90]');
  await until(B, () => window.__lastShift.net.build === 90, null, 10000);
  check('The host can pick a longer build time (everyone sees it)', true);
  // B pays A's entry
  await B.click(`[data-testid=sponsor-${NA}]`);
  await until(A, (n) => new RegExp(`PAID BY ${n.toUpperCase()}`).test(document.querySelector(`[data-testid=stk-${window.__lastShift.playerName}]`)?.textContent ?? document.querySelector('[data-testid=stakes]')?.textContent ?? ''), NB, 10000);
  check('A player can pay another player’s entry (the lobby shows who pays)', true);
  const a0 = await coins(A);
  const b0 = await coins(B);
  await A.click('[data-testid=host-start]');
  await until(A, () => !!window.__lastShift.battle, null, 120000);
  await until(B, () => !!window.__lastShift.battle, null, 120000);
  const aId = await st(A, () => window.__lastShift.localId);
  const bId = await st(B, () => window.__lastShift.localId);
  await until(B, (n) => window.__lastShift.net.account.coins === n - 500, b0, 15000);
  check('The sponsor pays both entries; the sponsored player pays nothing', (await coins(A)) === a0, `A ${a0} → ${await coins(A)}, B ${b0} → ${await coins(B)}`);
  check('The build phase lasts what the host picked', (await st(A, () => window.__lastShift.battle.buildLen)) === 90 && (await st(B, () => window.__lastShift.battle.buildT)) > 60);

  // build phase: a trench and barbed wire
  await st(A, () => window.__lastShift.battle.placeItem('trench', 30, 30, 0));
  await st(A, () => window.__lastShift.battle.placeItem('barbed', 10, 40, 0));
  await until(A, () => window.__lastShift.battle.placeables.list.length === 2, null, 10000);
  check('Trenches and barbed wire can be built in the build phase', true);
  const cols = await st(A, () => window.__lastShift.battle.placeables.list.find((p) => p.item === 'trench').colliders.length);
  check('A trench has earth walls and sandbags that stop bullets', cols >= 4, `${cols} solid parts`);
  for (let i = 0; i < 160; i++) {
    for (const p of [A, B]) await st(p, () => { const bt = window.__lastShift.battle; bt.buildT = 0; bt.readyT = 0; });
    if ((await st(A, () => window.__lastShift.battle.phase)) === 'fight' && (await st(B, () => window.__lastShift.battle.phase)) === 'fight') break;
    await sleep(500);
  }
  for (const p of [A, B]) await st(p, () => { const b = window.__lastShift.battle; b.checkWinner = () => {}; for (const a of b.animals.list) if (a.state !== 'dead') b.animals.damage(a, 9999, 'test'); });
  await until(B, () => window.__lastShift.battle.placeables.list.some((p) => p.item === 'trench' && p.colliders.length >= 4), null, 15000);
  check('Everyone gets the trench once the fight starts', true);
  await A.screenshot({ path: `${SHOTS}/update-03-trench.png` });
  // walk into the barbed wire
  const hb0 = await st(B, () => { const g = window.__lastShift; g.invulnT = 0; g.player.pos.set(10, g.world.heightAt(10, 40), 40); g.player.vel.set(0, 0, 0); return g.player.health; });
  await sleep(2500);
  const wire = await st(B, () => ({ hp: window.__lastShift.player.health, slow: window.__lastShift.battle.moveMul }));
  check('Barbed wire slows you to a crawl and cuts you', wire.hp < hb0 && wire.slow < 1, JSON.stringify(wire));
  await st(B, () => { const g = window.__lastShift; const f = g.battle.field.respawns.find((r) => g.world.heightAt(r.x, r.z) > (g.battle.field.water ?? -99) + 1) ?? g.battle.field.respawns[0]; g.player.pos.set(f.x, g.world.heightAt(f.x, f.z), f.z); g.player.vel.set(0, 0, 0); g.player.health = 100; });
  await sleep(600);

  // incendiary rounds set you on fire
  await st(B, (a) => { const g = window.__lastShift; g.invulnT = 0; const p = g.player.pos; g.battle.onNet(a, { t: 'bhit', dmg: 5, head: false, w: 'rifle', f: [p.x, p.y, p.z - 10], am: 'inc' }); }, aId);
  const burn0 = await st(B, () => ({ t: window.__lastShift.battle.burnT, hp: window.__lastShift.player.health, wet: window.__lastShift.battle.isWading }));
  await until(B, (h) => window.__lastShift.player.health < h - 1, burn0.hp, 30000).catch(() => {});
  const burn1 = await st(B, () => window.__lastShift.player.health);
  check('Incendiary rounds set you on fire (damage over time)', burn0.t > 0 && burn1 < burn0.hp, `${Math.round(burn0.hp)} → ${Math.round(burn1)}${burn0.wet ? ' (in water!)' : ''}`);
  await until(A, (b) => window.__lastShift.remotes.get(b)?.burning === true, bId, 10000).then(() => check('Others see you burning', true), () => check('Others see you burning', false));
  await st(B, () => { window.__lastShift.player.health = 100; window.__lastShift.battle.burnT = 0; });

  // treasure in a paid battle is a chest
  const ch0 = await st(A, () => window.__lastShift.profile?.equipped.chests ?? 0);
  await st(A, () => window.__lastShift.battle['earn']('treasure', { id: '0' }));
  await until(A, (n) => (window.__lastShift.profile?.equipped.chests ?? 0) === n + 1, ch0, 10000);
  check('Digging up treasure in a paid battle gives a treasure chest', true);

  // ---------------------------------------------------------------- climb to any height
  const tree = await st(A, () => { const g = window.__lastShift; const p = g.player.pos; let best = null, bd = 1e9; for (const t of g.world.trees) { const d = Math.hypot(t.x - p.x, t.z - p.z); if (d < bd && Math.abs(t.x) < 70 && Math.abs(t.z) < 70) { bd = d; best = t; } } return best; });
  await st(A, (t) => { const g = window.__lastShift; g.player.pos.set(t.x + 1.1, g.world.heightAt(t.x + 1.1, t.z), t.z); g.player.vel.set(0, 0, 0); g.player.yaw = Math.PI / 2; }, tree);
  await until(A, () => window.__lastShift.player.grounded, null, 10000);
  await A.keyboard.press('KeyH');
  await until(A, () => window.__lastShift.battle.hiding.mode === 'tree', null, 20000);
  const h0 = await st(A, () => window.__lastShift.battle.hiding.treeH);
  await A.keyboard.down('KeyW');
  await until(A, (h) => window.__lastShift.battle.hiding.treeH > h + 1.5, h0, 30000);
  await A.keyboard.up('KeyW');
  const h1 = await st(A, () => window.__lastShift.battle.hiding.treeH);
  await sleep(1200);
  const h2 = await st(A, () => window.__lastShift.battle.hiding.treeH);
  check('W climbs and you stop wherever you let go', h1 > h0 + 1.5 && Math.abs(h2 - h1) < 0.05, `${h0.toFixed(1)} → ${h1.toFixed(1)} m, still ${h2.toFixed(1)} m`);
  await A.keyboard.down('KeyS');
  await until(A, (h) => window.__lastShift.battle.hiding.treeH < h - 0.6, h2, 30000);
  await A.keyboard.up('KeyS');
  check('S climbs back down', true);
  await A.keyboard.press('KeyH');
  await until(A, () => window.__lastShift.battle.hiding.mode === '', null, 20000);

  // ---------------------------------------------------------------- foxhole: peek up, duck down, own clumps hidden
  const dig = await st(A, () => { const g = window.__lastShift; const h = g.battle.hiding; for (let i = 0; i < 400; i++) { const x = (Math.random() * 2 - 1) * 35, z = (Math.random() * 2 - 1) * 35; const p = new g.player.pos.constructor(x, g.world.heightAt(x, z), z); if (!h['cantDig'](p) && !g.world.trees.some((t) => Math.hypot(t.x - x, t.z - z) < 3)) return [x, z]; } return null; });
  await st(A, (d) => { const g = window.__lastShift; g.player.pos.set(d[0], g.world.heightAt(d[0], d[1]), d[1]); g.player.vel.set(0, 0, 0); }, dig);
  await until(A, () => window.__lastShift.player.grounded, null, 10000);
  await A.keyboard.down('KeyH');
  await until(A, () => window.__lastShift.battle.hiding.mode === 'hole', null, 120000);
  await A.keyboard.up('KeyH');
  const s0 = await st(A, () => window.__lastShift.battle.hiding.sink);
  await A.keyboard.down('KeyS');
  await until(A, () => window.__lastShift.battle.hiding.sink >= 1.85, null, 30000);
  await A.keyboard.up('KeyS');
  await A.keyboard.down('KeyW');
  await until(A, () => window.__lastShift.battle.hiding.sink <= 0.9, null, 30000);
  await A.keyboard.up('KeyW');
  check('In a foxhole, S ducks right down and W stands up to peek', s0 > 1 && s0 < 1.6);
  const clumps = await st(A, () => window.__lastShift.battle.hiding.holes[0].mesh.children.filter((o) => o.userData.bush).map((o) => o.visible));
  check('Your own foxhole’s leaf clumps don’t block your view', clumps.length > 0 && clumps.every((v) => !v));
  await until(B, () => window.__lastShift.battle.hiding.holes.length === 1, null, 15000);
  const seen = await st(B, () => window.__lastShift.battle.hiding.holes[0].mesh.children.filter((o) => o.userData.bush).every((o) => o.visible));
  check('…but the other player still sees them', seen);
  await A.keyboard.press('KeyH');
  await until(A, () => window.__lastShift.battle.hiding.mode === '', null, 20000);

  // ---------------------------------------------------------------- leaving forfeits
  const aBefore = await coins(A);
  await B.close();
  await until(A, () => window.__lastShift.battle?.phase === 'over', null, 30000);
  await until(A, () => window.__lastShift.battle?.myPrize !== null, null, 15000);
  const prize = await st(A, () => window.__lastShift.battle.myPrize);
  check('When the other player leaves, you win the battle and the prize', prize === 500, `prize ${prize}`);
  check('…the player who left loses their entry', (await coins(A)) >= aBefore + 500, `A ${aBefore} → ${await coins(A)} (entry was 250, started on ${a0})`);
  await until(A, () => window.__lastShift.state === 'victory', null, 90000);
  await A.screenshot({ path: `${SHOTS}/update-04-forfeit.png` });
} catch (e) {
  try { console.log('DBG', await st(globalThis.__A, () => { const g = window.__lastShift; const h = g.battle?.hiding; return JSON.stringify({ state: g.state, phase: g.battle?.phase, mode: h?.mode, treeH: h?.treeH, sink: h?.sink, prompt: g.battle?.prompt() }); })); } catch {}
  check('Update test completed without exceptions', false, String(e).slice(0, 600));
}

check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} update checks passed.`);
process.exit(failed.length ? 1 : 0);
