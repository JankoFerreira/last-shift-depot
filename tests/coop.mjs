// Two-browser co-op check against the Node server (npm run build && npm run preview).
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL = process.env.GAME_URL || 'http://localhost:4173/';
const SHOTS = process.env.SHOTS_DIR || 'test-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const results = [];
const log = (...a) => console.log(...a);
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
async function open(qs) {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${URL}?test=1${qs}`);
  await page.waitForFunction(() => !!window.__lastShift);
  return page;
}
const st = (page, fn, arg) => page.evaluate(fn, arg);
const tag = Math.random().toString(36).slice(2, 6);
async function signIn(page, name) {
  await page.fill('[data-testid=name]', name + tag);
  await page.fill('[data-testid=pin]', '2468');
  await page.click('[data-testid=sign-in]');
  await page.waitForSelector('[data-testid=coins]');
}
const until = (page, fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { polling: 100, timeout });

try {
  // ---------------------------------------------------------------- lobby
  const A = await open('');
  await A.click('[data-testid=mode-coop]');
  await signIn(A, 'Alpha');
  await A.click('[data-testid=create-room]');
  await A.waitForSelector('[data-testid=room]');
  const code = (await A.locator('[data-testid=room]').innerText()).trim();
  check('Host creates a room and gets a 4-letter code', /^[A-Z]{4}$/.test(code), code);

  const B = await open(`&room=${code}`);
  await signIn(B, 'Bravo');
  check('Invite link pre-fills the room code', (await B.inputValue('[data-testid=room-code]')) === code);
  await B.click('[data-testid=join-room]');
  await until(A, () => document.querySelector('[data-testid=roster]')?.getAttribute('data-count') === '2');
  await until(B, () => document.querySelector('[data-testid=roster]')?.getAttribute('data-count') === '2');
  check('Both players see each other in the lobby', true);
  check('Only the host gets the Start button', (await A.locator('[data-testid=host-start]').count()) === 1 && (await B.locator('[data-testid=host-start]').count()) === 0);
  const bad = await open('');
  await bad.click('[data-testid=mode-coop]');
  await signIn(bad, 'Charlie');
  await bad.fill('[data-testid=room-code]', 'ZZZZ');
  await bad.click('[data-testid=join-room]');
  await bad.waitForSelector('.neterr', { timeout: 10000 });
  check('Joining a room that does not exist shows an error', /room|found/i.test(await bad.locator('.neterr').innerText()), await bad.locator('.neterr').innerText());
  await bad.context().close();
  await A.screenshot({ path: `${SHOTS}/coop-01-lobby.png` });

  // ---------------------------------------------------------------- start
  await A.click('[data-testid=host-start]');
  await until(B, () => window.__lastShift.state === 'playing');
  check('Host start drops both players into arena 1', (await st(A, () => window.__lastShift.state)) === 'playing' && (await st(B, () => window.__lastShift.arena)) === 0);
  const bId = await st(B, () => window.__lastShift.localId);
  const aId = await st(A, () => window.__lastShift.localId);

  await until(B, () => window.__lastShift.enemies.drones.length > 0, null, 90000);
  check('Client sees the host’s drones', true, `${await st(B, () => window.__lastShift.enemies.drones.length)} on client`);

  // teammates are visible to each other
  await st(B, () => {
    const g = window.__lastShift;
    g.player.pos.set(6, 0, 18);
  });
  await until(A, ({ id }) => {
    const r = window.__lastShift.remotes.get(id);
    return r && Math.abs(r.pos.x - 6) < 0.6 && Math.abs(r.pos.z - 18) < 0.6;
  }, { id: bId });
  check('Host sees the client’s avatar move', true);
  check('Client sees the host as a teammate', (await st(B, ({ id }) => window.__lastShift.remotes.has(id), { id: aId })) === true);

  // ---------------------------------------------------------------- client kills an enemy on the host
  await st(A, () => (window.__lastShift.debug.freezeEnemies = true));
  const target = await st(B, () => {
    const g = window.__lastShift;
    const d = g.enemies.drones[0];
    g.net.host({ t: 'hit', k: 'd', id: d.id, dmg: 9999, p: [d.pos.x, d.pos.y, d.pos.z] });
    return d.id;
  });
  await until(B, () => window.__lastShift.kills >= 1);
  const gone = await st(A, ({ id }) => !window.__lastShift.enemies.drones.some((d) => d.id === id && d.hp > 0), { id: target });
  check('A client’s hit kills the drone on the host and credits the client', gone, `client kills ${await st(B, () => window.__lastShift.kills)}`);
  await sleep(500);
  check('Team score is shared with the client', (await st(B, () => window.__lastShift.score)) > 0 && (await st(B, () => window.__lastShift.score)) === (await st(A, () => window.__lastShift.score)));

  // ---------------------------------------------------------------- damage routing + co-op death
  await st(A, ({ id }) => window.__lastShift.damagePlayer(id, 30, new window.__lastShift.player.pos.constructor(0, 1, 0), new window.__lastShift.player.pos.constructor()), { id: bId });
  await until(B, () => window.__lastShift.player.health <= 70);
  check('Enemy damage computed on the host reaches the client', true);
  await st(B, () => (window.__lastShift.invulnT = 0));
  await st(A, ({ id }) => window.__lastShift.damagePlayer(id, 999, new window.__lastShift.player.pos.constructor(0, 1, 0), new window.__lastShift.player.pos.constructor()), { id: bId });
  await until(B, () => window.__lastShift.dead === true);
  await sleep(400);
  check('A downed client spectates while the host keeps playing', (await st(A, () => window.__lastShift.state)) === 'playing' && (await B.locator('[data-testid=downed]').count()) === 1);
  await B.screenshot({ path: `${SHOTS}/coop-02-downed.png` });
  await st(B, () => (window.__lastShift.respawnT = 0.2));
  await until(B, () => !window.__lastShift.dead && window.__lastShift.player.health === 100);
  check('Downed player respawns', true);

  // ---------------------------------------------------------------- objective shared
  await st(B, () => window.__lastShift.debugToPoint(0));
  await B.keyboard.down('KeyE');
  await until(A, () => window.__lastShift.objectives.progress[0] > 0.1, null, 90000);
  await B.keyboard.up('KeyE');
  await sleep(600);
  check('Client repairing a generator advances the host’s objective', true, `host progress ${(await st(A, () => window.__lastShift.objectives.progress[0])).toFixed(2)}, client sees ${(await st(B, () => window.__lastShift.objectives.progress[0])).toFixed(2)}`);

  // ---------------------------------------------------------------- extraction needs everyone
  await st(A, () => {
    const g = window.__lastShift;
    g.debug.invulnerable = true;
    g.debugCompleteObjective();
  });
  await until(B, () => window.__lastShift.objectives.phase === 'extract');
  check('Objective completion switches both players to extraction', true);
  await st(A, () => window.__lastShift.debugToExtraction());
  await sleep(5000);
  check('Extraction waits for every living player', (await st(A, () => window.__lastShift.state)) === 'playing');
  await st(B, () => {
    window.__lastShift.debug.invulnerable = true;
    window.__lastShift.debugToExtraction();
  });
  await until(B, () => window.__lastShift.state === 'intermission', null, 60000);
  check('Both players extracted reach the armory together', (await st(A, () => window.__lastShift.state)) === 'intermission');
  check('Only the host can deploy', (await B.locator('[data-testid=continue]').count()) === 0 && (await A.locator('[data-testid=continue]').count()) === 1);
  await A.click('[data-testid=continue]');
  await until(B, () => window.__lastShift.state === 'playing' && window.__lastShift.arena === 1, null, 60000);
  check('Host deploy moves the whole squad to the Outskirts', true);
  await sleep(1500);
  await B.screenshot({ path: `${SHOTS}/coop-03-outskirts.png` });
} catch (e) {
  check('Co-op test completed without exceptions', false, String(e).slice(0, 400));
}

check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
log(`\n${results.length - failed.length}/${results.length} co-op checks passed.`);
process.exit(failed.length ? 1 : 0);
