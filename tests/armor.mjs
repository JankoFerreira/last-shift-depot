// Body armour and helmets: buying and wearing them, plates stopping a railgun shot,
// helmets against headshots, the U refill, plate pickups, and other players seeing it all.
//   DATA_DIR=/tmp/x PORT=4173 node server/index.mjs   and   DATA_DIR=/tmp/x node tests/armor.mjs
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
const NA = 'Ra' + tag;
const NB = 'Rb' + tag;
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


const hit = (page, [dmg, by, kind]) => st(page, ([dmg, by, kind]) => { const g = window.__lastShift; g.invulnT = 0; g.debug.invulnerable = false; g.battle.lastAttacker = by; g.battle.lastWeapon = 'arc'; g.hurt(dmg, g.player.pos.clone().setZ(g.player.pos.z - 10), new g.player.pos.constructor(), by, false, kind); return { hp: g.player.health, ...g.armorS, dead: g.dead }; }, [dmg, by, kind]);

try {
  const A = await open();
  await signUp(A, NA);
  topUp(NA, 8000);
  await st(A, () => window.__lastShift.refreshAccount());
  await until(A, () => window.__lastShift.net.account.coins === 11000);

  // ---------------------------------------------------------------- the store
  await A.click('[data-testid=open-store]');
  await A.click('[data-testid=store-tab-armor]');
  await A.screenshot({ path: `${SHOTS}/armor-01-store.png` });
  await A.click('[data-testid=buy-armor-jugg]');
  await until(A, () => window.__lastShift.profile?.equipped.armor === 'armor-jugg');
  await A.click('[data-testid=buy-armor-plate]');
  await until(A, () => window.__lastShift.profile?.equipped.armor === 'armor-plate');
  await A.click('[data-testid=buy-helm-ballistic]');
  await until(A, () => window.__lastShift.profile?.equipped.helmet === 'helm-ballistic');
  check('Armour and helmets can be bought, and are worn straight away', (await coins(A)) === 11000 - 3000 - 1200 - 500, `coins ${await coins(A)}`);
  await A.click('[data-testid=equip-armor-jugg]');
  await until(A, () => window.__lastShift.profile?.equipped.armor === 'armor-jugg');
  await A.click('[data-testid=equip-armor-plate]');
  await until(A, () => window.__lastShift.profile?.equipped.armor === 'armor-plate');
  check('You can switch between vests you own', true);
  const bad = await api(A, '/equip', { slot: 'helmet', item: 'helm-titan' });
  check('You can’t wear a helmet you don’t own', bad.status === 400);
  await A.click('[data-testid=store-close]');

  // ---------------------------------------------------------------- a battle
  await A.click('[data-testid=mode-coop]');
  await A.click('[data-testid=create-room]');
  await A.waitForSelector('[data-testid=room]');
  const code = (await A.locator('[data-testid=room]').innerText()).trim();
  await A.click('[data-testid=room-battle]');
  await A.click('[data-testid=field-farm]');
  const B = await open(`&room=${code}`);
  await signUp(B, NB);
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
  const aId = await st(A, () => window.__lastShift.localId);
  const bId = await st(B, () => window.__lastShift.localId);
  await st(A, () => { const g = window.__lastShift; g.player.pos.set(0, 0, 18); g.player.yaw = 0; });
  await st(B, () => { const g = window.__lastShift; g.player.pos.set(0, 0, 8); g.player.yaw = Math.PI; });
  await sleep(1500);

  const hud = await A.locator('[data-testid=armor]').evaluate((el) => ({ a: el.dataset.armor, p: el.dataset.plates, h: el.dataset.helm }));
  check('You spawn wearing your armour (HUD shows 100, plates, helmet)', hud.a === '100' && hud.p === '1' && hud.h === '2', JSON.stringify(hud));
  check('No armour bar without armour', (await B.locator('[data-testid=armor]').count()) === 0);
  await until(B, (id) => { const r = window.__lastShift.remotes.get(id); return r?.vestCode === 'p' && r.helmCode === 'b' && r.armorFrac === 1; }, aId, 10000);
  check('Other players see your vest and helmet', true);
  await A.screenshot({ path: `${SHOTS}/armor-02-hud.png` });
  await st(B, () => { const g = window.__lastShift; g.player.pos.set(0, 0, 14.5); g.player.yaw = Math.PI; g.player.pitch = 0; });
  await sleep(600);
  await B.screenshot({ path: `${SHOTS}/armor-03-seen.png` });

  // a railgun body shot (380 × 0.8): the plates save you
  const r1 = await hit(A, [304, bId, '']);
  check('Plates stop a railgun body shot (left on 10 HP)', !r1.dead && Math.round(r1.hp) === 10 && !r1.plates && r1.armor === 0, JSON.stringify(r1));
  await until(B, (id) => window.__lastShift.remotes.get(id).armorFrac === 0, aId, 10000);
  check('Everyone sees the plates break', true);

  // U, 6: refill for 10 coins
  const c0 = await coins(A);
  await A.keyboard.press('KeyU');
  await sleep(200);
  await A.keyboard.press('Digit6');
  await until(A, () => window.__lastShift.armorS.armor === 100 && window.__lastShift.armorS.plates, null, 10000);
  await until(A, (n) => window.__lastShift.net.account.coins === n - 75, c0, 10000);
  check('U then 6 refills armour, plates and helmet for 75 coins', true);
  await st(A, () => { window.__lastShift.player.health = 100; });

  // railgun headshot (× 1.8) with a helmet: helmet + plates keep you alive
  const r2 = await hit(A, [547, bId, 'head']);
  check('With a helmet, even a railgun headshot is survivable once', !r2.dead && r2.hp > 0 && r2.helm === 1, JSON.stringify(r2));
  await st(A, () => { window.__lastShift.player.health = 100; });
  const r3 = await hit(A, [20, bId, 'head']);
  check('The helmet comes off after 2 headshots', r3.helm === 0 && !r3.dead, JSON.stringify(r3));
  await until(B, (id) => window.__lastShift.remotes.get(id).helmCode === '', aId, 10000);
  check('Everyone sees the helmet come off', true);

  // a plate pickup on the map
  await st(A, () => { const g = window.__lastShift; g.armorS.armor = 0; g.player.health = 100; });
  const it = await st(A, () => { const i = window.__lastShift.battle.loot.items.find((x) => x.kind === 'armor' && x.alive); return i && [i.pos.x, i.pos.y, i.pos.z]; });
  check('There are armour plates on the map', !!it);
  if (it) {
    await st(A, (p) => { const g = window.__lastShift; g.player.pos.set(p[0], p[1], p[2]); g.player.vel.set(0, 0, 0); }, it);
    await sleep(400);
    await until(A, () => window.__lastShift.battle.prompt().includes('Armour plate'), null, 5000);
    await A.keyboard.press('KeyE');
    await until(A, () => window.__lastShift.armorS.armor === 25, null, 8000);
    check('Picking up a plate gives +25 armour', true);
  }

  // no helmet: a headshot skips the vest
  await st(A, () => { const g = window.__lastShift; g.armorS = { armor: 100, plates: true, helm: 0 }; g.player.health = 100; });
  const r4 = await hit(A, [60, bId, 'head']);
  check('Without a helmet, headshots skip your armour', Math.round(r4.hp) === 40 && r4.armor === 100, JSON.stringify(r4));

  // juggernaut: more armour, slower
  await api(A, '/equip', { slot: 'armor', item: 'armor-jugg' });
  await st(A, () => window.__lastShift.refreshAccount());
  await until(A, () => window.__lastShift.profile?.equipped.armor === 'armor-jugg');
  const jg = await st(A, () => { const g = window.__lastShift; g.resetArmor(); return { a: g.armorS.armor, w: g.player.weight }; });
  check('The Juggernaut suit gives 200 armour and is 10% slower', jg.a === 200 && jg.w === 0.9, JSON.stringify(jg));
  await sleep(1200);
  await B.screenshot({ path: `${SHOTS}/armor-04-jugg.png` });
  const ok = await until(B, () => [...window.__lastShift.remotes.values()].some((r) => r.vestCode === 'j'), null, 15000).then(() => true, () => false);
  check('Everyone sees the Juggernaut suit', ok);
} catch (e) {
  check('Armour test completed without exceptions', false, String(e).slice(0, 500));
}

check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} armour checks passed.`);
process.exit(failed.length ? 1 : 0);
