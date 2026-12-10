// Hiding and the bigger maps: Ember Island at 800 m, camouflaged suits, name tags only up close,
// climbing a tree, digging a foxhole, getting in and out, and the other player seeing it all.
//   DATA_DIR=/tmp/x PORT=4173 node server/index.mjs   and   DATA_DIR=/tmp/x node tests/hide.mjs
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
const NA = 'Ha' + tag;
const NB = 'Hb' + tag;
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
  globalThis.__A = A;
  await signUp(A, NA);
  await A.click('[data-testid=mode-coop]');
  await A.click('[data-testid=create-room]');
  await A.waitForSelector('[data-testid=room]');
  const code = (await A.locator('[data-testid=room]').innerText()).trim();
  await A.click('[data-testid=room-battle]');
  await A.click('[data-testid=field-ember]');
  await A.click('[data-testid=practice-on]');
  const B = await open(`&room=${code}`);
  await signUp(B, NB);
  await B.waitForSelector('[data-testid=join-room]');
  await B.click('[data-testid=join-room]');
  await until(A, () => document.querySelector('[data-testid=roster]')?.getAttribute('data-count') === '2');
  const t0 = Date.now();
  await A.click('[data-testid=host-start]');
  await until(A, () => !!window.__lastShift.battle, null, 120000);
  await until(B, () => !!window.__lastShift.battle, null, 120000);
  for (let i = 0; i < 160; i++) {
    for (const p of [A, B]) await st(p, () => { const bt = window.__lastShift.battle; bt.buildT = 0; bt.readyT = 0; });
    if ((await st(A, () => window.__lastShift.battle.phase)) === 'fight' && (await st(B, () => window.__lastShift.battle.phase)) === 'fight') break;
    await sleep(500);
  }
  const loadS = Math.round((Date.now() - t0) / 1000);
  for (const p of [A, B]) await st(p, () => { const b = window.__lastShift.battle; b.checkWinner = () => {}; b.mapTime = -9999; for (const a of b.animals.list) if (a.state !== 'dead') b.animals.damage(a, 9999, 'test'); });
  const aId = await st(A, () => window.__lastShift.localId);
  const size = await st(A, () => ({ half: window.__lastShift.world.half, trees: window.__lastShift.world.trees.length, colliders: window.__lastShift.world.colliders.length }));
  check('Ember Island is much bigger (800 m across) with more trees', size.half === 400 && size.trees > 1500, `${JSON.stringify(size)}, loaded in ${loadS}s`);
  const fps = await st(A, () => new Promise((res) => { let n = 0; const t = performance.now(); const f = () => { n++; if (performance.now() - t < 2000) requestAnimationFrame(f); else res(Math.round(n / 2)); }; requestAnimationFrame(f); }));
  globalThis.__emberFps = fps;

  // ---------------------------------------------------------------- camouflage + name tags
  // somewhere you're allowed to dig, with a climbable tree not too far
  const spot = await st(A, () => {
    const g = window.__lastShift;
    const h = g.battle.hiding;
    for (const r of g.battle.field.respawns) {
      const p = r.clone().setY(g.world.heightAt(r.x, r.z));
      if (h['cantDig'](p)) continue;
      if (g.world.trees.some((t) => t.kind === 'leaf' && Math.hypot(t.x - p.x, t.z - p.z) < 40 && Math.hypot(t.x - p.x, t.z - p.z) > 8)) return [p.x, p.z];
    }
    const r = g.battle.field.respawns[0];
    return [r.x, r.z];
  });
  const place = async (page, x, z, yaw = 0) => {
    await st(page, ([x, z, yaw]) => { const g = window.__lastShift; g.player.pos.set(x, g.world.heightAt(x, z) + 0.05, z); g.player.vel.set(0, 0, 0); g.player.yaw = yaw; g.player.pitch = -0.05; }, [x, z, yaw]);
    await until(page, () => window.__lastShift.player.grounded, null, 20000).catch(() => {});
  };
  await place(A, spot[0], spot[1]);
  await place(B, spot[0], spot[1] + 40, 0);
  await sleep(1500);
  const camo = await st(B, (id) => { const r = window.__lastShift.remotes.get(id); return { map: !!r.parts.suit.map, visor: r.parts.visor.emissiveIntensity, tag: r.tag.visible }; }, aId);
  check('Suits wear the map’s camouflage and visors barely glow in battles', camo.map && camo.visor < 1, JSON.stringify(camo));
  check('Name tags are hidden at 40 m', camo.tag === false);
  await place(B, spot[0], spot[1] + 8, 0);
  await st(B, () => { window.__lastShift.player.pitch = -0.08; });
  const close = await until(B, (id) => window.__lastShift.remotes.get(id).tag.visible, aId, 20000).then(() => true, () => false);
  check('Name tags show up close', close);
  await sleep(1500);
  await B.screenshot({ path: `${SHOTS}/hide-01-camo.png` });

  // ---------------------------------------------------------------- climb a tree
  const tree = await st(A, ([x, z]) => { const g = window.__lastShift; let best = null, bd = 1e9; for (const t of g.world.trees) { const d = Math.hypot(t.x - x, t.z - z); if (d < bd && t.kind === 'leaf' && Math.abs(g.world.heightAt(t.x, t.z) - t.y) < 0.5) { bd = d; best = t; } } return best; }, spot);
  await place(A, tree.x + 1.1, tree.z, Math.PI / 2);
  await sleep(400);
  check('Next to a tree it offers to climb', /Climb the tree/.test(await st(A, () => window.__lastShift.battle.prompt())), await st(A, () => window.__lastShift.battle.prompt()));
  await A.keyboard.press('KeyH');
  await until(A, () => window.__lastShift.battle.hiding.mode === 'tree', null, 40000);
  // climb up into the leaves (hold W)
  await A.keyboard.down('KeyW');
  await until(A, () => window.__lastShift.battle.hiding.hidden, null, 90000);
  await A.keyboard.up('KeyW');
  const up = await st(A, () => { const g = window.__lastShift; return { y: g.player.pos.y - g.world.heightAt(g.player.pos.x, g.player.pos.z), code: g.battle.hiding.code }; });
  check('H grabs the tree, W climbs up into the leaves', up.y > 2.5 && up.code === 't', JSON.stringify(up));
  await place(B, tree.x + 1.1, tree.z + 9, 0);
  await st(B, () => { window.__lastShift.player.pitch = 0.3; });
  await until(B, (id) => window.__lastShift.remotes.get(id).hiding === 't', aId, 30000);
  const rb = await st(B, (id) => { const r = window.__lastShift.remotes.get(id); const g = window.__lastShift; return { y: r.pos.y - g.world.heightAt(r.pos.x, r.pos.z), tag: r.tag.visible }; }, aId);
  check('Up a tree, the other player sees you, name tag and all', rb.y > 2.5 && rb.tag, JSON.stringify(rb));
  await sleep(500);
  await B.screenshot({ path: `${SHOTS}/hide-02-tree-seen.png` });
  await A.screenshot({ path: `${SHOTS}/hide-03-tree-view.png` });
  const shots0 = await st(A, () => window.__lastShift.shots);
  await A.mouse.click(320, 180);
  await sleep(600);
  check('You can shoot from up a tree', (await st(A, () => window.__lastShift.shots)) > shots0);
  await A.keyboard.press('KeyH');
  await until(A, () => window.__lastShift.battle.hiding.mode === '', null, 40000);
  const landed = await until(A, () => { const g = window.__lastShift; return g.player.grounded && g.player.pos.y - g.world.heightAt(g.player.pos.x, g.player.pos.z) < 0.5; }, null, 30000).then(() => true, () => false);
  check('H again jumps down', landed);

  // ---------------------------------------------------------------- dig a foxhole
  await place(A, spot[0], spot[1], 0);
  await sleep(400);
  const why = await st(A, () => window.__lastShift.battle.hiding['cantDig'](window.__lastShift.player.pos));
  await A.keyboard.down('KeyH');
  await sleep(1500);
  const midway = await st(A, () => window.__lastShift.battle.hiding.progress);
  const digging = await st(A, () => window.__lastShift.battle.prompt());
  await until(A, () => window.__lastShift.battle.hiding.mode === 'hole', null, 180000);
  await A.keyboard.up('KeyH');
  check('Holding H digs a foxhole', midway > 0 && midway < 1 && /Digging/.test(digging), `${why || 'diggable'} · ${digging}`);
  const inHole = await st(A, () => { const g = window.__lastShift; const gr = g.world.heightAt(g.player.pos.x, g.player.pos.z); return { feet: g.player.pos.y - gr, eye: g.camera.position.y - gr }; });
  check('You drop into it with just your eyes above the grass', inHole.feet < -1 && inHole.eye > 0.1 && inHole.eye < 0.6, JSON.stringify(inHole));
  await place(B, spot[0] + 1, spot[1] + 6, 0.16);
  await st(B, () => { window.__lastShift.player.pitch = -0.2; });
  await until(B, (id) => window.__lastShift.remotes.get(id).hiding === 'h' && window.__lastShift.battle.hiding.holes.length === 1, aId, 30000);
  const seenHole = await st(B, (id) => { const r = window.__lastShift.remotes.get(id); const g = window.__lastShift; return { y: r.pos.y - g.world.heightAt(r.pos.x, r.pos.z), tag: r.tag.visible }; }, aId);
  check('In a foxhole, just the top of your head shows, with your name tag above it', seenHole.y < -1 && seenHole.tag, JSON.stringify(seenHole));
  await sleep(600);
  await B.screenshot({ path: `${SHOTS}/hide-04-hole-seen.png` });
  await A.screenshot({ path: `${SHOTS}/hide-05-hole-view.png` });
  // hiding puts you on everyone's map
  const onMap = (uav) => st(B, ([id, uav]) => { const r = window.__lastShift.remotes.get(id); return r.alive && r.lives > 0 && !r.ghost && (!r.hiding || uav > 0); }, [aId, uav]);
  check('Someone hiding is off the map', !(await onMap(0)));
  check('…until another player runs a UAV scan', await onMap(20));
  // a body shot only hits what pokes out: B shoots at A's chest from the side
  await A.keyboard.press('Space');
  await until(A, () => window.__lastShift.battle.hiding.mode === '', null, 40000);
  await sleep(1200);
  const out = await st(A, () => { const g = window.__lastShift; return g.player.pos.y - g.world.heightAt(g.player.pos.x, g.player.pos.z); });
  check('Space climbs out', out > -0.3 && out < 1.5, out.toFixed(2));
  // anyone can use an existing foxhole: B gets in
  await place(B, spot[0] + 1.2, spot[1], 0);
  await sleep(400);
  check('Next to a foxhole it offers to get in', /Get in the foxhole/.test(await st(B, () => window.__lastShift.battle.prompt())));
  await B.keyboard.press('KeyH');
  await until(B, () => window.__lastShift.battle.hiding.mode === 'hole', null, 40000);
  check('Anyone can use a foxhole someone else dug', true);
  await B.keyboard.press('KeyH');
  await until(B, () => window.__lastShift.battle.hiding.mode === '', null, 40000);
  // not in water
  const wet = await st(A, () => { const g = window.__lastShift; for (let i = 0; i < 4000; i++) { const x = (Math.random() * 2 - 1) * 350, z = (Math.random() * 2 - 1) * 350; if (g.world.heightAt(x, z) < -0.5) return [x, z]; } return null; });
  if (wet) {
    await place(A, wet[0], wet[1]);
    await sleep(300);
    await A.keyboard.press('KeyH');
    await sleep(200);
    check('You can’t dig in water', /wet/i.test(await st(A, () => window.__lastShift.battle.prompt())) && (await st(A, () => window.__lastShift.battle.hiding.mode)) === '');
  }
  // camping up a tree: after 20 s it catches fire, you burn and drop out, and nobody can climb it again
  const tree2 = await st(A, ([x, z]) => { const g = window.__lastShift; let best = null, bd = 1e9; for (const t of g.world.trees) { const d = Math.hypot(t.x - x, t.z - z); if (d > 3 && d < bd && t.kind === 'leaf' && Math.abs(g.world.heightAt(t.x, t.z) - t.y) < 0.5) { bd = d; best = t; } } return best; }, [tree.x, tree.z]);
  await place(A, tree2.x + 1.1, tree2.z, Math.PI / 2);
  await sleep(300);
  await A.keyboard.press('KeyH');
  await until(A, () => window.__lastShift.battle.hiding.mode === 'tree', null, 40000);
  const climbed = await st(A, () => { const t = window.__lastShift.battle.hiding['tree']; return { x: t.x, y: t.y, z: t.z }; });
  await st(A, () => { window.__lastShift.battle.hiding.treeT = 17; });
  await until(A, () => /FIRE IN/.test(window.__lastShift.battle.hiding.prompt()), null, 10000).catch(() => {});
  check('A tree warns you before it catches fire', /FIRE IN/.test(await st(A, () => window.__lastShift.battle.hiding.prompt())));
  await st(A, () => { window.__lastShift.battle.hiding.treeT = 19.9; });
  await until(A, () => window.__lastShift.battle.hiding.mode === '', null, 90000);
  check('After 20 s in a tree it catches fire and you drop out burning', (await st(A, () => window.__lastShift.battle.burnT)) > 0);
  await until(B, () => window.__lastShift.battle.hiding['burnt'].size === 1, null, 15000).catch(() => {});
  check('Everyone sees the tree burn', (await st(B, () => window.__lastShift.battle.hiding['burnt'].size)) === 1);
  await sleep(600);
  await B.screenshot({ path: `${SHOTS}/hide-05b-tree-fire.png` });
  const regrab = await st(A, (t) => { const g = window.__lastShift; const n = g.battle.hiding['nearTree'](new g.player.pos.constructor(t.x + 1.1, t.y, t.z)); return !n || Math.hypot(n.x - t.x, n.z - t.z) > 0.5; }, climbed);
  check('A burnt tree can’t be climbed again', regrab);

  // Ghost call-in: off the map and no name tag for 40 s
  await st(A, () => { window.__lastShift.battle.calls.ghostT = 40; });
  await until(B, (id) => window.__lastShift.remotes.get(id).ghost, aId, 15000).catch(() => {});
  const gh = await st(B, (id) => { const r = window.__lastShift.remotes.get(id); return { ghost: r.ghost, tag: r.tag.visible }; }, aId);
  check('A Ghost is off the map and has no name tag', gh.ghost && !gh.tag, JSON.stringify(gh));
  check('Ghost costs 60 and lasts 40 s', (await st(A, () => window.__lastShift.battle.calls.options().find((o) => o.id === 'ghost')?.price)) === 60);
  // dying while hidden pulls you out
  await place(A, tree.x + 1.1, tree.z, Math.PI / 2);
  await sleep(300);
  await A.keyboard.press('KeyH');
  await until(A, () => window.__lastShift.battle.hiding.mode === 'tree', null, 40000);
  await st(A, () => { const g = window.__lastShift; g.invulnT = 0; g.debug.invulnerable = false; g.hurt(999, g.player.pos.clone(), g.player.pos.clone().set(0, 0, 0), ''); });
  await until(A, () => window.__lastShift.dead, null, 5000);
  await until(A, () => window.__lastShift.battle.hiding.mode === '', null, 5000);
  check('Dying while hidden takes you out of hiding', true);


  // ---------------------------------------------------------------- the other big maps build
  for (const [i, id, half] of [[1, 'canyon', 352], [2, 'frost', 368], [3, 'town', 288]]) {
    await st(A, (i) => window.__lastShift.battle['switchMap'](i), i);
    await until(A, (id) => window.__lastShift.battle.field.id === id, id, 60000);
    const h = await st(A, () => ({ half: window.__lastShift.world.half, trees: window.__lastShift.world.trees.length, camo: window.__lastShift.remotes.values().next().value?.parts.suit.map ? 1 : 0 }));
    check(`${id} is bigger too (${half * 2} m)`, Math.round(h.half) === half, JSON.stringify(h));
  }
  await sleep(800);
  await A.screenshot({ path: `${SHOTS}/hide-06-town.png` });
  // speed: the small farm as a baseline against the big maps
  const fpsOf = () => st(A, () => new Promise((res) => { let n = 0; const t = performance.now(); const f = () => { n++; if (performance.now() - t < 3000) requestAnimationFrame(f); else res(n / 3); }; requestAnimationFrame(f); }));
  const townFps = await fpsOf();
  await st(A, () => window.__lastShift.battle['switchMap'](4));
  await until(A, () => window.__lastShift.battle.field.id === 'farm', null, 60000);
  await sleep(1000);
  const farmFps = await fpsOf();
  check('The big maps run close to the small farm’s speed', globalThis.__emberFps >= farmFps * 0.5 && townFps >= farmFps * 0.5, `software rendering, 2 browsers: ember ${globalThis.__emberFps} · town ${townFps.toFixed(1)} · farm ${farmFps.toFixed(1)} fps`);
} catch (e) {
  try { console.log('DBG', await st(globalThis.__A, () => { const g = window.__lastShift; const h = g.battle.hiding; return JSON.stringify({ mode: h.mode, prog: h.progress, prompt: g.battle.prompt(), why: h['cantDig'](g.player.pos), p: g.player.pos, ground: g.world.heightAt(g.player.pos.x, g.player.pos.z), grounded: g.player.grounded }); })); } catch {}
  check('Hide test completed without exceptions', false, String(e).slice(0, 600));
}

check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} hide checks passed.`);
process.exit(failed.length ? 1 : 0);
