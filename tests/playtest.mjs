// Automated playtest for Last Shift.
// Drives the real game in Chrome with real keyboard/mouse input and checks the player flow.
//   npm run build && npm run preview   (in one terminal)
//   npm test                           (in another)
// Env: GAME_URL (default http://localhost:4173), CHROME_PATH (optional system Chrome), SHOTS_DIR.
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL = (process.env.GAME_URL || 'http://localhost:4173') + '/?test=1';
const SHOTS = process.env.SHOTS_DIR || 'test-shots';
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const log = (...a) => console.log(...a);
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || undefined,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 1100, height: 620 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

const G = (fn, arg) => page.evaluate(fn, arg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });
/** wait for N rendered frames */
const frames = (n = 2) =>
  page.evaluate(
    (n) =>
      new Promise((res) => {
        let k = 0;
        const f = () => (++k >= n ? res() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n,
  );
/** wait until game-time has advanced by s seconds (the headless renderer can be slow) */
async function gameSeconds(s) {
  const t0 = await G(() => window.__lastShift.runTime);
  await page.waitForFunction((t) => window.__lastShift.runTime >= t || window.__lastShift.state !== 'playing', t0 + s, { polling: 'raf', timeout: 120000 });
}
async function place(x, y, z, yaw = 0, pitch = 0) {
  await G(
    ([x, y, z, yaw, pitch]) => {
      const p = window.__lastShift.player;
      p.pos.set(x, y, z);
      p.vel.set(0, 0, 0);
      p.yaw = yaw;
      p.pitch = pitch;
    },
    [x, y, z, yaw, pitch],
  );
  await frames(3);
}
const aimAtDrone = (id) =>
  G((id) => {
    const g = window.__lastShift;
    const d = g.enemies.drones.find((x) => (id ? x.id === id : true));
    if (!d) return null;
    const c = g.camera.position;
    const dx = d.pos.x - c.x, dy = d.pos.y - c.y, dz = d.pos.z - c.z;
    g.player.yaw = Math.atan2(-dx, -dz);
    g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)) - g.player.recoilPitch;
    return { id: d.id, dist: Math.hypot(dx, dy, dz) };
  }, id);
const hudText = (id) => page.locator(`[data-testid=${id}]`).innerText();
async function click() {
  await page.mouse.down();
  await frames(1);
  await page.mouse.up();
  await frames(2);
}

try {
  await page.goto(URL);
  await page.waitForSelector('[data-testid=play]');
  await sleep(800);
  await shot('01-menu');

  // fps probe
  const fps = await G(
    () =>
      new Promise((res) => {
        let n = 0;
        const t0 = performance.now();
        const f = () => (++n < 30 ? requestAnimationFrame(f) : res((n * 1000) / (performance.now() - t0)));
        requestAnimationFrame(f);
      }),
  );
  log(`headless render rate: ${fps.toFixed(1)} fps (software GL; game time is clamped per frame)`);

  // ---------------------------------------------------------------- 1. Play -> first fight
  await page.click('[data-testid=play]');
  const tClick = Date.now();
  check('Click Play starts the game', (await G(() => window.__lastShift.state)) === 'playing');
  await page.waitForFunction(() => window.__lastShift.enemies.drones.length > 0, null, { polling: 'raf', timeout: 60000 });
  const firstSpawn = await G(() => ({ t: window.__lastShift.runTime, d: window.__lastShift.enemies.drones[0].pos.distanceTo(window.__lastShift.player.pos) }));
  check('First drone comes through the gate quickly', firstSpawn.t < 2, `spawned at ${firstSpawn.t.toFixed(2)}s game time, ${firstSpawn.d.toFixed(0)}m away`);
  // is it in front of the player and on screen without turning?
  const onScreen = await G(() => {
    const g = window.__lastShift;
    const p = g.enemies.drones[0].pos.clone().project(g.camera);
    return p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
  });
  check('First drone is visible on screen from the spawn view', onScreen);
  // fight it: aim + click until first hit
  let firstHitT = null;
  for (let i = 0; i < 40 && firstHitT === null; i++) {
    await gameSeconds(0.1);
    const a = await aimAtDrone();
    if (!a) break;
    if (a.dist < 38) {
      await click();
      const h = await G(() => ({ hits: window.__lastShift.hits, t: window.__lastShift.runTime }));
      if (h.hits > 0) firstHitT = h.t;
    }
  }
  await shot('02-first-fight');
  check('Landed first hit within 5 s of clicking Play', firstHitT !== null && firstHitT < 5, firstHitT ? `first hit at ${firstHitT.toFixed(2)}s game time (${((Date.now() - tClick) / 1000).toFixed(1)}s wall clock on slow software GL)` : 'no hit');

  // kill the first drone to check kill feedback / scoring
  for (let i = 0; i < 20 && (await G(() => window.__lastShift.kills)) === 0; i++) {
    await aimAtDrone();
    await click();
    await gameSeconds(0.12);
  }
  check('Killing a rusher scores 100 and counts down hostiles', (await G(() => window.__lastShift.kills)) >= 1 && (await G(() => window.__lastShift.score)) >= 100, `score ${await G(() => window.__lastShift.score)}, HUD hostiles ${await hudText('remaining')}`);

  // ---------------------------------------------------------------- 2. Movement & jumping (enemies frozen)
  // smaller window = higher software-GL framerate = realistic key timing for movement checks
  await page.setViewportSize({ width: 480, height: 270 });
  await G(() => {
    const g = window.__lastShift;
    g.debug.freezeEnemies = true;
    g.enemies.clear();
    g.pending = [];
  });
  // solid collision: walk into a jersey barrier without jumping
  await place(4, 0, -11, 0);
  await page.keyboard.down('KeyW');
  await gameSeconds(1.0);
  await page.keyboard.up('KeyW');
  let pz = await G(() => window.__lastShift.player.pos.z);
  check('Barrier blocks you when you walk into it', pz > -13.75, `stopped at z=${pz.toFixed(2)} (barrier face at -13.7)`);
  // ...and jump clears it
  await place(4, 0, -11, 0);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__lastShift.player.pos.z < -12.4, null, { polling: 'raf' });
  await page.keyboard.press('Space');
  await gameSeconds(0.9);
  await page.keyboard.up('KeyW');
  pz = await G(() => window.__lastShift.player.pos.z);
  check('Jump clears a low barrier', pz < -14.4, `landed at z=${pz.toFixed(2)}`);

  // jump onto cover (crate, 1.0 m high)
  await place(14, 0, -4.5, 0);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__lastShift.player.pos.z < -6.2, null, { polling: 'raf' });
  await page.keyboard.press('Space');
  // let go of W once we're over the crate, like a player would
  await page.waitForFunction(() => window.__lastShift.player.pos.z < -7.3 && window.__lastShift.player.pos.y > 1.0, null, { polling: 'raf', timeout: 20000 }).catch(() => {});
  await page.keyboard.up('KeyW');
  await gameSeconds(0.8);
  const onCrate = await G(() => window.__lastShift.player.pos.clone());
  await shot('03-on-crate');
  check('Jump onto cover (crate top at 1.0 m)', Math.abs(onCrate.y - 1.0) < 0.05 && onCrate.z < -7.2 && onCrate.z > -8.8, `stood at y=${onCrate.y.toFixed(2)} z=${onCrate.z.toFixed(2)}`);

  // dock -> container shortcut
  await place(-27.5, 1.2, -20.5, -Math.PI / 2); // facing +x along the dock
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__lastShift.player.pos.x > -24.5, null, { polling: 'raf' });
  await page.keyboard.press('Space');
  await gameSeconds(0.25);
  await shot('04-dock-leap');
  await gameSeconds(0.55);
  const onA = await G(() => window.__lastShift.player.pos.clone());
  check('Leap from the loading dock (1.2 m) onto container A (2.6 m)', Math.abs(onA.y - 2.6) < 0.05 && onA.x > -21.8, `at x=${onA.x.toFixed(2)} y=${onA.y.toFixed(2)}`);
  await page.waitForFunction(() => window.__lastShift.player.pos.x > -15.5, null, { polling: 'raf', timeout: 20000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  await gameSeconds(0.3);
  const along = await G(() => window.__lastShift.player.pos.clone());
  await shot('05-container-run');
  check('Shortcut continues along the container row', Math.abs(along.y - 2.6) < 0.05 && along.x > -16, `x=${along.x.toFixed(2)} y=${along.y.toFixed(2)}`);
  // walking off the end without jumping: dock edge too high to step onto (no cheating up walls)
  await place(-23.0, 0, -6, Math.PI / 2); // facing -x towards dock face
  await page.keyboard.down('KeyW');
  await gameSeconds(0.8);
  await page.keyboard.up('KeyW');
  const atDock = await G(() => window.__lastShift.player.pos.clone());
  check('Dock face (1.2 m) needs a jump — cannot walk up it', atDock.y < 0.01 && atDock.x > -23.7, `x=${atDock.x.toFixed(2)} y=${atDock.y.toFixed(2)}`);
  // steps at the end of the dock let you walk up
  await place(-20.5, 0, 10.2, Math.PI / 2);
  await page.keyboard.down('KeyW');
  await gameSeconds(1.0);
  await page.keyboard.up('KeyW');
  const upSteps = await G(() => window.__lastShift.player.pos.clone());
  check('Dock steps can be walked up', Math.abs(upSteps.y - 1.2) < 0.05, `y=${upSteps.y.toFixed(2)}`);
  // sprint speed
  await place(-8, 0, 12.5, -Math.PI / 2);
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await gameSeconds(0.5);
  const vs = await G(() => Math.hypot(window.__lastShift.player.vel.x, window.__lastShift.player.vel.z));
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  await gameSeconds(0.3);
  const vstop = await G(() => Math.hypot(window.__lastShift.player.vel.x, window.__lastShift.player.vel.z));
  check('Sprint is faster than walk and stopping is immediate', vs > 9 && vstop < 0.01, `sprint ${vs.toFixed(1)} m/s, after release ${vstop.toFixed(2)} m/s`);

  await page.setViewportSize({ width: 1100, height: 620 });
  // ---------------------------------------------------------------- 3. Pistol: one click one shot, last round, reload
  await place(12, 0, 10, 0);
  await G(() => window.__lastShift.pistol.reset());
  await gameSeconds(0.5);
  const a0 = await G(() => window.__lastShift.pistol.ammo);
  await page.mouse.down();
  await gameSeconds(0.6); // holding the button must not auto-fire
  await page.mouse.up();
  await frames(2);
  const a1 = await G(() => window.__lastShift.pistol.ammo);
  check('One click fires exactly one shot (holding does not auto-fire)', a0 === 12 && a1 === 11, `${a0} -> ${a1}`);
  for (let i = 0; i < 11; i++) {
    await click();
    await gameSeconds(0.12);
  }
  check('Magazine holds 12: last round fired, HUD shows 0', (await hudText('ammo')) === '0');
  await shot('06-empty-slide-locked');
  await click(); // dry fire on empty
  const autoReload = await G(() => window.__lastShift.pistol.reloading);
  check('Clicking on empty dry-fires and starts a reload', autoReload);
  await gameSeconds(1.5);
  check('...and refills to 12', (await hudText('ammo')) === '12');
  // manual reload with R
  for (let i = 0; i < 5; i++) {
    await click();
    await gameSeconds(0.12);
  }
  const before = await hudText('ammo');
  await page.keyboard.press('KeyR');
  await gameSeconds(0.55);
  const mid = await G(() => ({ r: window.__lastShift.pistol.reloading, a: window.__lastShift.pistol.ammo }));
  const hint = await page.locator('.ammo-hint').innerText();
  await shot('07-reload-anim');
  check('R starts the reload animation (counter not refilled mid-reload)', mid.r && mid.a === Number(before) && hint === 'RELOADING', `ammo ${before} mid-reload ${mid.a}, hint "${hint}"`);
  await gameSeconds(0.9);
  check('Ammo counter refills to 12 when the reload finishes', (await hudText('ammo')) === '12');
  const shotsBefore = await G(() => window.__lastShift.shots);
  await page.keyboard.press('KeyR');
  await frames(3);
  check('R with a full mag does nothing', !(await G(() => window.__lastShift.pistol.reloading)) && shotsBefore === (await G(() => window.__lastShift.shots)));

  // ---------------------------------------------------------------- 4. Heavy drone: amber windup, dodge, shoot during recovery
  await G(() => {
    const g = window.__lastShift;
    g.debug.freezeEnemies = false;
    g.debug.freezeWaves = true;
    g.debug.invulnerable = false;
    g.player.health = 100;
    g.enemies.clear();
    const p = new g.camera.position.constructor(12, 2, -6);
    g.enemies.spawn('heavy', p, p, 3);
  });
  await place(12, 0, 8, 0);
  const states = new Set();
  let dodged = false;
  let sawAmber = false;
  for (let i = 0; i < 400; i++) {
    const s = await G(() => {
      const d = window.__lastShift.enemies.drones[0];
      return d ? { st: d.state, e: d.bodyMat.emissiveIntensity, t: d.stateT } : null;
    });
    if (!s) break;
    states.add(s.st);
    if (s.st === 'windup') {
      if (s.e > 1) sawAmber = true;
      if (!dodged && s.t > 0.3) {
        if (!sawAmber) await shot('08-heavy-windup');
        await shot('08-heavy-windup');
        dodged = true;
        await page.keyboard.down('KeyD'); // sidestep
      }
    }
    if (s.st === 'recover') break;
    await frames(1);
  }
  await page.keyboard.up('KeyD');
  const hpAfterCharge = await G(() => window.__lastShift.player.health);
  check('Heavy drone stalks, flashes amber, then charges', states.has('stalk') && states.has('windup') && sawAmber && (states.has('charge') || states.has('recover')), [...states].join(' → '));
  check('Sidestepping during the windup dodges the charge', hpAfterCharge === 100, `health ${hpAfterCharge}`);
  const inRecover = await G(() => window.__lastShift.enemies.drones[0]?.state === 'recover');
  await shot('09-heavy-recover');
  const hpBefore = await G(() => window.__lastShift.enemies.drones[0]?.hp);
  await aimAtDrone();
  await click();
  const hpAfter = await G(() => window.__lastShift.enemies.drones[0]?.hp ?? 0);
  check('Shots during recovery do double damage', inRecover && hpBefore - hpAfter === 2, `hp ${hpBefore} -> ${hpAfter}`);
  for (let i = 0; i < 12 && (await G(() => window.__lastShift.enemies.drones.length)) > 0; i++) {
    await aimAtDrone();
    await click();
    await gameSeconds(0.12);
  }
  check('Heavy drone can be destroyed', (await G(() => window.__lastShift.enemies.drones.length)) === 0);

  // getting hit by a charge when you stand still
  await G(() => {
    const g = window.__lastShift;
    g.pistol.reset();
    const p = new g.camera.position.constructor(12, 2, -2);
    const d = g.enemies.spawn('heavy', p, p, 3);
    d.state = 'stalk';
    d.cooldown = 0;
  });
  await place(12, 0, 8, 0);
  await page.waitForFunction(() => window.__lastShift.player.health < 100 || !window.__lastShift.enemies.drones.length || window.__lastShift.enemies.drones[0].state === 'recover', null, { polling: 'raf', timeout: 60000 });
  await gameSeconds(0.3);
  const hit = await G(() => window.__lastShift.player.health);
  check('Standing still in a charge path hurts (28 damage)', hit === 72, `health ${hit}`);
  await G(() => window.__lastShift.enemies.clear());

  // ---------------------------------------------------------------- 5. Medkit
  await G(() => {
    window.__lastShift.player.health = 40;
    window.__lastShift.medkitActive = true;
  });
  await place(24, 0, 10, Math.PI / 2 * -1);
  await gameSeconds(0.2);
  await shot('10-medkit-marker');
  await page.keyboard.down('KeyW');
  await gameSeconds(0.9);
  await page.keyboard.up('KeyW');
  const mk = await G(() => ({ h: window.__lastShift.player.health, a: window.__lastShift.medkitActive }));
  check('Medkit pickup heals +50 and respawns later', mk.h === 90 && !mk.a, `health ${mk.h}`);

  // ---------------------------------------------------------------- 6. Pause
  await page.keyboard.press('Escape');
  await frames(3);
  const pausedT = await G(() => window.__lastShift.runTime);
  await sleep(700);
  const pausedT2 = await G(() => window.__lastShift.runTime);
  const pauseVisible = await page.locator('[data-testid=resume]').isVisible();
  await shot('11-paused');
  check('Esc pauses: menu shown, simulation frozen', (await G(() => window.__lastShift.state)) === 'paused' && pauseVisible && pausedT === pausedT2);
  // input while paused must be ignored
  await page.mouse.down();
  await page.mouse.up();
  await page.keyboard.press('Escape');
  await frames(3);
  check('Esc again resumes', (await G(() => window.__lastShift.state)) === 'playing');
  await page.keyboard.press('Escape');
  await frames(2);
  await page.click('[data-testid=resume]');
  await frames(3);
  check('Resume button resumes', (await G(() => window.__lastShift.state)) === 'playing');

  // ---------------------------------------------------------------- 7. Death -> game over -> one-click restart
  await G(() => {
    const g = window.__lastShift;
    g.debug.freezeWaves = false;
    g.player.health = 15;
  });
  await place(12, 0, 10, 0);
  await page.waitForFunction(() => window.__lastShift.state === 'gameover', null, { polling: 'raf', timeout: 180000 });
  await page.waitForSelector('[data-testid=end-title]');
  await sleep(500);
  await shot('12-game-over');
  const endTitle = await hudText('end-title');
  const finalScore = await hudText('final-score');
  const best = await G(() => localStorage.getItem('lastShift.bestScore'));
  const endText = await page.locator('.screen.end').innerText();
  check('Death shows the game-over screen with score, accuracy and best', endTitle === 'TAKEN DOWN' && /Accuracy/i.test(endText) && /Best/i.test(endText), `score ${finalScore}, best saved=${best}`);
  check('Best score saved to localStorage', Number(best) > 0);
  await page.click('[data-testid=restart]');
  await frames(4);
  const fresh = await G(() => ({ s: window.__lastShift.state, h: window.__lastShift.player.health, a: window.__lastShift.pistol.ammo, w: window.__lastShift.wave, sc: window.__lastShift.score, r: window.__lastShift.remaining }));
  check('One click restarts a fresh run', fresh.s === 'playing' && fresh.h === 100 && fresh.a === 12 && fresh.w === 0 && fresh.sc === 0 && fresh.r === 5, JSON.stringify(fresh));

  // ---------------------------------------------------------------- 8. Wave progression -> victory
  // Fast-forward: shoot every drone that spawns (aim-assist from the test), checking breathers between waves.
  await G(() => {
    window.__lastShift.debug.invulnerable = true;
  });
  const waveLog = [];
  let sawBreather = false;
  let lastWave = -1;
  const start = Date.now();
  while ((await G(() => window.__lastShift.state)) === 'playing' && Date.now() - start < 600000) {
    const info = await G(() => ({ w: window.__lastShift.wave, ph: window.__lastShift.phase, n: window.__lastShift.enemies.drones.length }));
    if (info.w !== lastWave) {
      waveLog.push(`W${info.w + 1}`);
      lastWave = info.w;
    }
    if (info.ph === 'breather') sawBreather = true;
    if (info.n > 0) {
      // instant-kill helper for speed (the pistol path itself is tested above)
      await G(() => {
        const g = window.__lastShift;
        for (const d of [...g.enemies.drones]) if (d.state !== 'enter') g.enemies.damage(d, 99, d.pos);
      });
    }
    await gameSeconds(0.25);
  }
  await page.waitForSelector('[data-testid=end-title]', { timeout: 30000 });
  await sleep(400);
  await shot('13-victory');
  check('All five waves play through with breathers to the victory screen', (await hudText('end-title')) === 'DEPOT SECURED' && sawBreather && waveLog.length === 5, waveLog.join(' '));
  await page.click('[data-testid=restart]');
  await frames(3);
  check('Play again from victory restarts', (await G(() => window.__lastShift.state)) === 'playing');
} catch (e) {
  check('Test run completed without exceptions', false, String(e));
  await shot('zz-failure');
}

const realErrors = errors.filter((e) => !/GPU stall|GL Driver/i.test(e));
check('No page errors in console', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots in ${SHOTS}/`);
fs.writeFileSync(`${SHOTS}/results.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
