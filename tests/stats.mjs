// Stats: shots, hits, kills, deaths, headshot kills, who killed whom, the Tab scoreboard,
// the end-of-battle scoreboard, the STATS screen (career, rivals, weapons, leaderboard).
//   DATA_DIR=/tmp/x PORT=4173 node server/index.mjs   and   DATA_DIR=/tmp/x node tests/stats.mjs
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
const NA = 'Sa' + tag;
const NB = 'Sb' + tag;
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



// make `victim` die to `by` (as if shot), and wait for it to land
const killBy = async (victim, by, head = false) => {
  await st(victim, ([by, head]) => { const g = window.__lastShift; g.invulnT = 0; g.debug.invulnerable = false; const p = g.player.pos; g.battle.onNet(by, { t: 'bhit', dmg: 999, head, w: 'rifle', f: [p.x, p.y, p.z - 10] }); }, [by, head]);
  await until(victim, () => window.__lastShift.dead, null, 5000);
  await sleep(300);
  await st(victim, () => (window.__lastShift.respawnT = 0.1));
  await until(victim, () => !window.__lastShift.dead, null, 20000);
  await st(victim, () => { window.__lastShift.invulnT = 0; });
};

try {
  const A = await open();
  globalThis.__A = A;
  await signUp(A, NA);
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
  for (const p of [A, B]) await st(p, () => { const b = window.__lastShift.battle; b.checkWinner = () => {}; b.lives = 9; for (const a of b.animals.list) if (a.state !== 'dead') b.animals.damage(a, 9999, 'test'); });
  const aId = await st(A, () => window.__lastShift.localId);
  const bId = await st(B, () => window.__lastShift.localId);

  // ---------------------------------------------------------------- real shots: 2 hits and a miss
  await st(B, () => { const g = window.__lastShift; g.player.pos.set(4, g.world.heightAt(4, 26), 26); g.player.vel.set(0, 0, 0); g.debug.invulnerable = true; });
  await st(A, () => { const g = window.__lastShift; g.player.pos.set(-4, g.world.heightAt(-4, 26), 26); g.player.vel.set(0, 0, 0); g.player.yaw = -Math.PI / 2; g.player.pitch = -0.08; });
  await until(A, (id) => { const r = window.__lastShift.remotes.get(id); return r && Math.abs(r.pos.x - 4) < 0.3; }, bId);
  await sleep(400);
  for (let i = 0; i < 2; i++) {
    const h0 = await st(A, () => { const g = window.__lastShift; g.player.yaw = -Math.PI / 2; g.player.pitch = -0.08; return g.hits; });
    await sleep(150);
    await A.mouse.click(320, 180);
    await until(A, (h) => window.__lastShift.hits > h, h0, 5000);
    await sleep(700);
  }
  await st(A, () => { window.__lastShift.player.yaw = Math.PI / 2; }); // face away
  await sleep(300);
  await A.mouse.click(320, 180);
  await sleep(700);
  const counted = await st(A, () => ({ s: window.__lastShift.shots, h: window.__lastShift.hits }));
  check('Shots and hits are counted as you play', counted.s >= 3 && counted.h >= 2, JSON.stringify(counted));
  await st(B, () => { window.__lastShift.debug.invulnerable = false; });

  // ---------------------------------------------------------------- kills: A gets 2 (one headshot), B gets 1
  await killBy(B, aId, true);
  await killBy(B, aId, false);
  await killBy(A, bId, false);
  await st(A, () => window.__lastShift.flushStats());
  await st(B, () => window.__lastShift.flushStats());
  await sleep(800);

  // ---------------------------------------------------------------- Tab scoreboard
  await A.keyboard.down('Tab');
  await until(A, (n) => { const r = window.__lastShift.scores?.find((x) => x.name === n); return r && r.k === 2 && r.d === 1 && r.hk === 1 && r.s >= 3 && r.h >= 2; }, NA, 8000);
  await A.waitForSelector('[data-testid=tab-scores]');
  const rowA = await A.locator(`[data-testid=score-${NA}]`).evaluate((el) => ({ k: el.dataset.k, d: el.dataset.d }));
  check('Holding Tab shows the match scoreboard (kills, deaths, accuracy)', rowA.k === '2' && rowA.d === '1', JSON.stringify(rowA));
  await A.screenshot({ path: `${SHOTS}/stats-01-tab.png` });
  await A.keyboard.up('Tab');
  await until(A, () => !document.querySelector('[data-testid=tab-scores]'), null, 3000);
  check('Letting go of Tab hides it', true);

  // ---------------------------------------------------------------- career on the server
  const sa = (await api(A, '/stats')).json;
  check('Career kills, deaths and headshot kills are saved', sa.kills === 2 && sa.deaths === 1 && sa.hsKills === 1 && sa.battles === 1, JSON.stringify({ k: sa.kills, d: sa.deaths, hk: sa.hsKills, b: sa.battles }));
  check('Career shots, hits and accuracy are saved', sa.shots >= 3 && sa.hits >= 2 && sa.acc > 0 && sa.acc < 100, JSON.stringify({ s: sa.shots, h: sa.hits, acc: sa.acc }));
  const rv = sa.rivals.find((r) => r.name === NB);
  check('Who you killed and who killed you is tracked', rv && rv.killed === 2 && rv.killedBy === 1, JSON.stringify(sa.rivals));
  check('Kills are counted per gun', (sa.weapons.find((w) => w.id === 'rifle')?.k ?? 0) === 2, JSON.stringify(sa.weapons));
  check('Best kill streak is saved', sa.streak === 2, `streak ${sa.streak}`);
  const sb = (await api(B, '/stats')).json;
  check('The other player sees the same rivalry from their side', sb.kills === 1 && sb.deaths === 2 && sb.rivals[0]?.killed === 1 && sb.rivals[0]?.killedBy === 2);
  // the server clamps silly numbers
  await st(A, () => window.__lastShift.net.serverMsg({ t: 'stat', s: 999999, h: 999999, hd: 5, dmg: 1e9, rk: 9999, w: { rifle: { s: 1e6, h: 1e6, hd: 1e6 } } }));
  await sleep(600);
  const sa2 = (await api(A, '/stats')).json;
  check('The server won’t accept padded stats', sa2.shots - sa.shots === 400 && sa2.robots - sa.robots === 60 && sa2.dmg - sa.dmg === 15000, JSON.stringify({ s: sa2.shots - sa.shots, rk: sa2.robots - sa.robots }));

  // ---------------------------------------------------------------- end of battle scoreboard
  await st(A, () => { const b = window.__lastShift.battle; delete b.checkWinner; });
  await st(B, () => { const b = window.__lastShift.battle; b.lives = 1; });
  await killBy(B, aId).catch(() => {});
  await until(A, () => window.__lastShift.state === 'victory', null, 90000);
  await A.waitForSelector('.screen.end [data-testid=scoreboard]', { timeout: 15000 });
  check('The end-of-battle screen shows the scoreboard', true);
  await sleep(1200);
  await A.screenshot({ path: `${SHOTS}/stats-02-end.png` });

  // ---------------------------------------------------------------- the STATS screen
  await st(A, () => window.__lastShift.quitToMenu());
  await A.waitForSelector('[data-testid=open-stats]', { timeout: 20000 });
  await A.click('[data-testid=open-stats]');
  await A.waitForSelector('[data-testid=career-kills]');
  const ck = await A.locator('[data-testid=career-kills] b').innerText();
  check('STATS shows your career', ck === '3', `kills ${ck}`);
  check('It names your favourite victim and your nemesis', (await A.locator('[data-testid=fav-victim]').innerText()).includes(NB) && (await A.locator('[data-testid=nemesis]').innerText()).includes(NB));
  await A.screenshot({ path: `${SHOTS}/stats-03-career.png` });
  await A.click('[data-testid=stats-tab-rivals]');
  await A.click(`[data-testid=rival-${NB}] button`);
  await A.waitForSelector('[data-testid=verdict]');
  check('Head to head compares you with a rival', /BETTER|EDGE|EVEN/.test(await A.locator('[data-testid=verdict]').innerText()));
  await A.screenshot({ path: `${SHOTS}/stats-04-rivals.png` });
  await A.click('[data-testid=stats-tab-weapons]');
  check('Per-gun stats are listed', (await A.locator('[data-testid=weapon-stats] tbody tr').count()) >= 1);
  await A.click('[data-testid=stats-tab-board]');
  await A.waitForSelector('[data-testid=leaderboard] tbody tr');
  const names = await A.locator('[data-testid=leaderboard] tbody').innerText();
  check('The leaderboard lists both players', names.includes(NA) && names.includes(NB));
  await A.click('[data-testid=sort-kd]');
  await A.screenshot({ path: `${SHOTS}/stats-05-board.png` });
} catch (e) {
  try { console.log('DBG', await st(globalThis.__A, () => { const g = window.__lastShift; const r = [...g.remotes.values()][0]; return JSON.stringify({ s: g.shots, h: g.hits, w: g.vm.id, ammo: g.vm.currentAmmo, me: g.player.pos, r: r && [r.pos, r.alive], dead: g.dead, phase: g.battle?.phase, en: g.input.enabled, held: g.scoresHeld, scores: g.scores }); })); } catch {}
  check('Stats test completed without exceptions', false, String(e).slice(0, 500));
}

check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} stats checks passed.`);
process.exit(failed.length ? 1 : 0);
