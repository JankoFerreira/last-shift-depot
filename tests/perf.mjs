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
const NA = 'Pa' + tag;
const NB = 'Pb' + tag;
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





const OUT = process.env.OUT || 'perf';
const fps = (page, secs = 6) => st(page, (secs) => new Promise((res) => setTimeout(() => { const P = window.__lastShift.perf; res({ upd: +P.update.toFixed(1), world: +P.world.toFixed(1), render: +P.render.toFixed(1), frame: +P.frame.toFixed(0), calls: P.calls, tris: P.tris }); }, secs * 1000)), secs);
try {
  const A = await open();
  await signUp(A, NA);
  await A.click('[data-testid=mode-coop]');
  await A.click('[data-testid=create-room]');
  await A.waitForSelector('[data-testid=room]');
  const code = (await A.locator('[data-testid=room]').innerText()).trim();
  await A.click('[data-testid=room-battle]');
  await A.click(`[data-testid=field-${process.env.FIELD || 'ember'}]`);
  await A.click('[data-testid=practice-on]');
  const B = await open(`&room=${code}`);
  await signUp(B, NB);
  await B.waitForSelector('[data-testid=join-room]');
  await B.click('[data-testid=join-room]');
  await until(A, () => document.querySelector('[data-testid=roster]')?.getAttribute('data-count') === '2');
  await A.click('[data-testid=host-start]');
  await until(A, () => !!window.__lastShift.battle, null, 150000);
  await until(B, () => !!window.__lastShift.battle, null, 150000);
  for (let i = 0; i < 200; i++) {
    for (const p of [A, B]) await st(p, () => { const bt = window.__lastShift.battle; bt.buildT = 0; bt.readyT = 0; });
    if ((await st(A, () => window.__lastShift.battle.phase)) === 'fight') break;
    await sleep(500);
  }
  // B: lowest load so it disturbs the measurement as little as possible
  await st(B, () => { window.__lastShift.setQuality('low'); window.__lastShift.renderer.setSize(64, 64, false); });
  await st(A, () => { const b = window.__lastShift.battle; b.checkWinner = () => {}; const g = window.__lastShift; const r = b.field.respawns[0]; g.player.pos.set(r.x, g.world.heightAt(r.x, r.z), r.z); g.player.yaw = 0.6; g.player.pitch = -0.04; g.debug.invulnerable = true; });
  await sleep(2000);
  const out = {};
  for (const q of ['low', 'medium', 'high']) {
    await st(A, (q) => window.__lastShift.setQuality(q), q);
    await sleep(2500);
    out[q] = await fps(A);
    await A.screenshot({ path: `/tmp/perf/${OUT}-${q}.png` });
  }
  console.log('PERF', process.env.FIELD || 'ember', JSON.stringify(out));
} catch (e) { console.log('ERR', String(e).slice(0, 400)); }
await browser.close();
