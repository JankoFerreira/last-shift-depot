// Profiles, the coin store, in-match upgrades and rockets (needs the Node server: npm run build && npm run preview).
import { signUp, emailFor } from './auth.mjs';
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL = process.env.GAME_URL || 'http://localhost:4173/';
const SHOTS = process.env.SHOTS_DIR || 'test-shots';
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
const NAME = 'Store' + Math.random().toString(36).slice(2, 6);

try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const A = await ctx.newPage();
  A.on('pageerror', (e) => errors.push(String(e)));
  await A.goto(`${URL}?test=1`);
  await A.waitForFunction(() => !!window.__lastShift);

  check('Signed out, the menu offers SIGN IN / CREATE PROFILE', (await A.locator('[data-testid=open-login-top]').count()) === 1);
  await signUp(A, NAME);
  check('A new profile starts with 3,000 coins', (await coins(A)) === 3000);
  check('The coin balance shows on the menu', /3[\s,.\u00a0\u202f]?000/.test(await A.locator('[data-testid=coins-top]').innerText()));

  // ---------------------------------------------------------------- store
  await A.click('[data-testid=open-store]');
  await A.waitForSelector('[data-testid=store-coins]:has-text("3,000"), [data-testid=store-coins]:has-text("3 000"), [data-testid=store-coins]:has-text("3000")');
  await A.screenshot({ path: `${SHOTS}/store-01-skins.png` });
  await A.click('[data-testid=buy-skin-desert]');
  await until(A, () => window.__lastShift.net?.account?.coins === 2940);
  check('Buying a 60-coin skin leaves 2,940 coins', true);
  check('A bought skin is equipped straight away', /EQUIPPED/.test(await A.locator('[data-testid=item-skin-desert]').innerText()));
  await until(A, () => window.__lastShift.net?.account?.coins === 2940);
  check('The game sees the new balance', true);
  await A.click('[data-testid=store-tab-gun]');
  check('You can’t buy what you can’t afford', await A.locator('[data-testid=buy-wpn-arc]').isDisabled());
  const r = await st(A, () => fetch('/api/game/buy', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ item: 'wpn-arc' }) }).then((r) => r.status));
  check('The server refuses it too', r === 400 || r === 402, `HTTP ${r}`);
  await A.click('[data-testid=store-tab-pistol]');
  check('Starting pistols are for sale', (await A.locator('[data-testid=item-pistol-magnum]').count()) === 1);
  await A.screenshot({ path: `${SHOTS}/store-02-pistols.png` });
  await A.click('[data-testid=store-tab-fav]');
  await A.click('[data-testid=fav-shotgun]');
  await until(A, () => window.__lastShift.profile?.equipped?.fav === 'shotgun');
  check('You can pick a favourite gun for quick swaps', true);
  await A.click('[data-testid=store-close]');

  // ---------------------------------------------------------------- a solo co-op match
  await A.click('[data-testid=mode-coop]');
  await A.click('[data-testid=create-room]');
  await A.waitForSelector('[data-testid=room]');
  await A.click('[data-testid=host-start]');
  await until(A, () => window.__lastShift.state === 'playing');
  await sleep(800);
  await A.keyboard.press('KeyU');
  await A.waitForSelector('[data-testid=upmenu]');
  check('U opens the upgrade menu in a match', true);
  await A.screenshot({ path: `${SHOTS}/store-03-upgrades.png` });
  const before = await st(A, () => window.__lastShift.vm.slots.join(','));
  await A.keyboard.press('Digit1');
  await until(A, () => window.__lastShift.vm.slots.includes('shotgun'), null, 10000);
  check('25 coins swaps your gun for your favourite', (await coins(A)) === 2915, `${before} → ${await st(A, () => window.__lastShift.vm.slots.join(','))}, coins ${await coins(A)}`);
  check('The favourite gun is in your hands', (await st(A, () => window.__lastShift.vm.id)) === 'shotgun');
  await until(A, () => !window.__lastShift.vm.busy);
  for (const [key, mod] of [['Digit2', 'scope'], ['Digit3', 'silencer'], ['Digit4', 'grip']]) {
    await A.keyboard.press('KeyU');
    await A.waitForSelector('[data-testid=upmenu]');
    await A.keyboard.press(key);
    await until(A, (m) => !!window.__lastShift.vm.mod[m], mod, 10000);
  }
  check('Scope, silencer and grip fit for 40 coins each', (await coins(A)) === 2795, `coins ${await coins(A)}`);
  check('A scope lets the gun zoom further', await st(A, () => window.__lastShift.vm.adsFov < window.__lastShift.vm.def.adsFov), `ADS FOV ${await st(A, () => window.__lastShift.vm.def.adsFov)} → ${await st(A, () => window.__lastShift.vm.adsFov)}`);
  check('A grip cuts recoil', (await st(A, () => window.__lastShift.vm.recoilMul)) < 1);
  await A.keyboard.press('KeyU');
  await A.waitForSelector('[data-testid=upmenu]');
  await A.keyboard.press('Digit2');
  await sleep(500);
  check('You can’t fit the same thing twice', (await coins(A)) === 2795);
  if (await A.locator('[data-testid=upmenu]').count()) await A.keyboard.press('KeyU');

  // ---------------------------------------------------------------- rockets
  await until(A, () => window.__lastShift.enemies.drones.length > 0, null, 90000);
  await st(A, () => {
    const g = window.__lastShift;
    g.vm.give('bazooka');
    g.vm.switchTo(g.vm.slots.indexOf('bazooka'));
  });
  await until(A, () => window.__lastShift.vm.id === 'bazooka' && !window.__lastShift.vm.busy);
  check('Rocket launchers are real weapons', (await st(A, () => window.__lastShift.vm.def.mode)) === 'rocket');
  const kills0 = await st(A, () => window.__lastShift.kills);
  let fired = false;
  for (let i = 0; i < 4 && !fired; i++) {
    await st(A, () => {
      const g = window.__lastShift;
      const d = g.enemies.drones[0];
      const o = g.camera.getWorldPosition(g.camera.position.clone());
      // pull the drone in front of us so the shot is fair, then aim
      d.pos?.set?.(o.x, o.y + 1.5, o.z - 14);
      const t = (d.pos || d.group.position);
      const dx = t.x - o.x, dy = t.y - o.y, dz = t.z - o.z;
      g.player.yaw = Math.atan2(-dx, -dz);
      g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    });
    await A.mouse.click(640, 360);
    await sleep(300);
    fired = (await st(A, () => window.__lastShift.rockets.list.length)) > 0 || (await st(A, () => window.__lastShift.kills)) > kills0;
  }
  check('Firing launches a rocket', fired);
  await until(A, (k) => window.__lastShift.kills > k, kills0, 15000).catch(() => {});
  check('A rocket blast kills a drone', (await st(A, () => window.__lastShift.kills)) > kills0);
  await A.screenshot({ path: `${SHOTS}/store-04-rocket.png` });

  // ---------------------------------------------------------------- permanent gun upgrades (a second profile)
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const D = await ctx2.newPage();
  D.on('pageerror', (e) => errors.push(String(e)));
  await D.goto(`${URL}?test=1`);
  await D.waitForFunction(() => !!window.__lastShift);
  await signUp(D, NAME + 'g');
  const mag0 = await st(D, () => window.__lastShift.vm.magOf('rifle'));
  await D.click('[data-testid=open-store]');
  await D.click('[data-testid=store-tab-att]');
  await D.click('[data-testid=attgun-rifle]');
  await D.screenshot({ path: `${SHOTS}/store-05-gun-upgrades.png` });
  check('Each gun has scope, grip, silencer and magazine upgrades', (await D.locator('.att-row').count()) === 4);
  check('The rifle offers four scopes', (await D.locator('[data-testid^=att-rifle-scope-]').count()) === 4);
  await D.click('[data-testid=buy-att-rifle-mag-1]');
  await until(D, () => window.__lastShift.vm.magOf('rifle') > 30, null, 10000);
  check('An extended mag holds 50% more rounds', (await st(D, () => window.__lastShift.vm.magOf('rifle'))) === Math.round(mag0 * 1.5), `${mag0} → ${await st(D, () => window.__lastShift.vm.magOf('rifle'))}`);
  await D.click('[data-testid=buy-att-rifle-scope-1]');
  await until(D, () => window.__lastShift.vm.attOf('rifle').scope === 1, null, 10000);
  check('A bought scope is fitted to the gun', true);
  check('Upgrades are saved on the profile', (await st(D, () => JSON.stringify(window.__lastShift.profile.equipped.att.rifle))) === '{"mag":1,"scope":1}');
  await D.click('[data-testid=att-rifle-scope-1] ~ .att-opt, .att-row:first-child .att-opt:first-of-type');
  await until(D, () => !window.__lastShift.vm.attOf('rifle').scope, null, 10000);
  check('You can take an upgrade off again', true);
  check('Coins: 3,000 − 50 − 40 = 2,910', (await coins(D)) === 2910);
  const r2 = await st(D, () => fetch('/api/game/equip', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slot: 'att', gun: 'rifle', kind: 'scope', tier: 4 }) }).then((r) => r.status));
  check('The server won’t fit an upgrade you haven’t bought', r2 === 400);

  // ---------------------------------------------------------------- premium guns (needs the server's data folder to top up coins)
  if (process.env.DATA_DIR) {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(`${process.env.DATA_DIR}/lastshift.db`);
    db.prepare('UPDATE game_profiles SET coins = coins + 5000 WHERE user_id = (SELECT id FROM auth_users WHERE email = ?)').run(emailFor(NAME + 'g'));
    db.close();
    await st(D, () => window.__lastShift.refreshAccount());
    await D.click('[data-testid=store-close]');
    await D.click('[data-testid=open-store]');
    await D.click('[data-testid=store-tab-gun]');
    await until(D, () => (window.__lastShift.net?.account?.coins ?? 0) >= 5000, null, 15000);
    check('Six premium guns are for sale', (await D.locator('[data-testid^=item-wpn-]').count()) === 6);
    await D.screenshot({ path: `${SHOTS}/store-06-premium-guns.png` });
    const d0 = await coins(D);
    await D.click('[data-testid=buy-wpn-warden]');
    await until(D, () => window.__lastShift.profile?.owned.includes('wpn-warden'), null, 10000);
    check('Buying a premium gun costs its full price', (await coins(D)) === d0 - 1000, `${d0} → ${await coins(D)}`);
    check('…and makes it your favourite', (await st(D, () => window.__lastShift.profile.equipped.fav)) === 'warden');
    await D.click('[data-testid=store-close]');
    await D.click('[data-testid=mode-solo]').catch(() => {});
    check('Owned premium guns show up in the menu', (await D.locator('[data-testid=weapon-warden]').count()) === 1 && (await D.locator('[data-testid=weapon-reaper]').count()) === 0);
    await D.click('[data-testid=weapon-warden]');
    await D.click('[data-testid=play]');
    await until(D, () => window.__lastShift.state === 'playing', null, 60000);
    check('You can play a mission with it', (await st(D, () => window.__lastShift.vm.id)) === 'warden');
    const r3 = await st(D, () => fetch('/api/game/equip', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slot: 'fav', item: 'arc' }) }).then((r) => r.status));
    check('You can’t make a gun you don’t own your favourite', r3 === 400);
  }
} catch (e) {
  check('Store test completed without exceptions', false, String(e).slice(0, 500));
}

check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} store checks passed.`);
process.exit(failed.length ? 1 : 0);
