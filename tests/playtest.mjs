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
const BIG = { width: 1100, height: 620 };
const SMALL = { width: 480, height: 270 };
const page = await browser.newPage({ viewport: BIG });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

const G = (fn, arg) => page.evaluate(fn, arg);
const st = (fn) => page.evaluate(fn);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (n) => page.screenshot({ path: `${SHOTS}/${n}.png` });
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
  const t0 = await st(() => window.__lastShift.runTime);
  await page.waitForFunction((t) => window.__lastShift.runTime >= t || window.__lastShift.state !== 'playing', t0 + s, { polling: 'raf', timeout: 180000 });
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
/** Aim the camera at a drone, or at a robot's head/body. */
const aimAt = (target) =>
  G((target) => {
    const g = window.__lastShift;
    let pt;
    if (target === 'drone') {
      const d = g.enemies.drones[0];
      if (!d) return null;
      pt = d.pos;
    } else {
      const r = g.robots.robots[0];
      if (!r) return null;
      pt = { x: r.pos.x, y: r.pos.y + (target === 'head' ? 1.78 : 1.3), z: r.pos.z };
    }
    const c = g.camera.position;
    const dx = pt.x - c.x, dy = pt.y - c.y, dz = pt.z - c.z;
    g.player.yaw = Math.atan2(-dx, -dz);
    g.player.pitch = Math.atan2(dy, Math.hypot(dx, dz)) - g.player.recoilPitch;
    return Math.hypot(dx, dy, dz);
  }, target);
const hudText = async (id) => ((await page.locator(`[data-testid=${id}]`).count()) ? page.locator(`[data-testid=${id}]`).first().innerText() : '');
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
  const fps = await st(
    () =>
      new Promise((res) => {
        let n = 0;
        const t0 = performance.now();
        const f = () => (++n < 30 ? requestAnimationFrame(f) : res((n * 1000) / (performance.now() - t0)));
        requestAnimationFrame(f);
      }),
  );
  log(`headless render rate: ${fps.toFixed(1)} fps (software GL; game time is clamped per frame)`);

  // ---------------------------------------------------------------- menu: difficulty + loadout
  await page.click('[data-testid=diff-hard]');
  check('Difficulty picker selects Hard', (await st(() => window.__lastShift.diff.id)) === 'hard');
  await page.click('[data-testid=diff-moderate]');
  await page.click('[data-testid=weapon-shotgun]');
  check('Loadout picker selects a primary', (await st(() => window.__lastShift.primary)) === 'shotgun');
  await page.click('[data-testid=weapon-rifle]');

  // ---------------------------------------------------------------- 1. Play -> first fight
  await page.click('[data-testid=play]');
  const tClick = Date.now();
  check('Click Play starts on Moderate with the chosen rifle', (await st(() => window.__lastShift.state)) === 'playing' && (await st(() => window.__lastShift.vm.id)) === 'rifle');
  await page.waitForFunction(() => window.__lastShift.enemies.drones.length > 0, null, { polling: 'raf', timeout: 60000 });
  const firstSpawn = await st(() => ({ t: window.__lastShift.runTime, d: window.__lastShift.enemies.drones[0].pos.distanceTo(window.__lastShift.player.pos) }));
  check('First drone comes through the gate quickly', firstSpawn.t < 2, `spawned at ${firstSpawn.t.toFixed(2)}s game time, ${firstSpawn.d.toFixed(0)}m away`);
  const onScreen = await st(() => {
    const g = window.__lastShift;
    const p = g.enemies.drones[0].pos.clone().project(g.camera);
    return p.z < 1 && Math.abs(p.x) < 1 && Math.abs(p.y) < 1;
  });
  check('First drone is visible on screen from the spawn view', onScreen);
  let firstHitT = null;
  for (let i = 0; i < 60 && firstHitT === null; i++) {
    await gameSeconds(0.08);
    const d = await aimAt('drone');
    if (d === null) break;
    if (d < 40) {
      await click();
      const h = await st(() => ({ hits: window.__lastShift.hits, t: window.__lastShift.runTime }));
      if (h.hits > 0) firstHitT = h.t;
    }
  }
  await shot('02-first-fight');
  check('Landed first hit within 5 s of clicking Play', firstHitT !== null && firstHitT < 5, firstHitT ? `first hit at ${firstHitT.toFixed(2)}s game time (${((Date.now() - tClick) / 1000).toFixed(1)}s wall clock on slow software GL)` : 'no hit');
  for (let i = 0; i < 20 && (await st(() => window.__lastShift.kills)) === 0; i++) {
    await aimAt('drone');
    await click();
    await gameSeconds(0.1);
  }
  check('Killing a rusher scores and counts down hostiles', (await st(() => window.__lastShift.kills)) >= 1 && (await st(() => window.__lastShift.score)) >= 100);

  // ---------------------------------------------------------------- 2. Movement (enemies frozen, small window for realistic timing)
  await G(() => {
    const g = window.__lastShift;
    g.debug.freezeEnemies = true;
    g.enemies.clear();
    g.robots.clear();
    g.pending = [];
  });
  await page.setViewportSize(SMALL);
  await place(4, 0, -11, 0);
  await page.keyboard.down('KeyW');
  await gameSeconds(1.0);
  await page.keyboard.up('KeyW');
  let pz = await st(() => window.__lastShift.player.pos.z);
  check('Barrier blocks you when you walk into it', pz > -13.75, `stopped at z=${pz.toFixed(2)}`);
  await place(4, 0, -11, 0);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__lastShift.player.pos.z < -12.4, null, { polling: 'raf' });
  await page.keyboard.press('Space');
  await gameSeconds(0.9);
  await page.keyboard.up('KeyW');
  pz = await st(() => window.__lastShift.player.pos.z);
  check('Jump clears a low barrier', pz < -14.4, `landed at z=${pz.toFixed(2)}`);
  await place(14, 0, -4.5, 0);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__lastShift.player.pos.z < -6.2, null, { polling: 'raf' });
  await page.keyboard.press('Space');
  await page.waitForFunction(() => window.__lastShift.player.pos.z < -7.3 && window.__lastShift.player.pos.y > 1.0, null, { polling: 'raf', timeout: 20000 }).catch(() => {});
  await page.keyboard.up('KeyW');
  await gameSeconds(0.8);
  const onCrate = await st(() => window.__lastShift.player.pos.clone());
  check('Jump onto cover (crate top at 1.0 m)', Math.abs(onCrate.y - 1.0) < 0.05 && onCrate.z < -7.2 && onCrate.z > -8.8, `y=${onCrate.y.toFixed(2)} z=${onCrate.z.toFixed(2)}`);
  await place(-27.5, 1.2, -20.5, -Math.PI / 2);
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__lastShift.player.pos.x > -24.5, null, { polling: 'raf' });
  await page.keyboard.press('Space');
  await gameSeconds(0.8);
  const onA = await st(() => window.__lastShift.player.pos.clone());
  check('Leap from the loading dock (1.2 m) onto container A (2.6 m)', Math.abs(onA.y - 2.6) < 0.05 && onA.x > -21.8, `x=${onA.x.toFixed(2)} y=${onA.y.toFixed(2)}`);
  await page.waitForFunction(() => window.__lastShift.player.pos.x > -15.5, null, { polling: 'raf', timeout: 20000 });
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  await gameSeconds(0.3);
  const along = await st(() => window.__lastShift.player.pos.clone());
  check('Shortcut continues along the container row', Math.abs(along.y - 2.6) < 0.05 && along.x > -16, `x=${along.x.toFixed(2)}`);
  // crouch
  await place(-8, 0, 12.5, -Math.PI / 2);
  await page.keyboard.down('KeyC');
  await page.keyboard.down('KeyW');
  await gameSeconds(0.6);
  const cr = await st(() => ({ h: window.__lastShift.player.height, eye: window.__lastShift.player.eyeY, v: Math.hypot(window.__lastShift.player.vel.x, window.__lastShift.player.vel.z), hud: window.__lastShift.hudState().crouched }));
  await page.keyboard.up('KeyW');
  await page.keyboard.up('KeyC');
  await gameSeconds(0.3);
  const stood = await st(() => window.__lastShift.player.height);
  check('C crouches: lower eye height and slower movement, stands back up', cr.h < 1.2 && cr.eye < 1.2 && cr.v <= 3.5 && cr.hud && stood > 1.7, `height ${cr.h}, eye ${cr.eye.toFixed(2)}, speed ${cr.v.toFixed(1)} m/s`);
  // Ctrl does NOT crouch unless keyboard lock is active (so Ctrl+W can't be triggered by playing)
  await page.keyboard.down('ControlLeft');
  await gameSeconds(0.2);
  const ctrlNoLock = await st(() => window.__lastShift.player.crouched);
  await page.keyboard.up('ControlLeft');
  await G(() => (window.__lastShift.input.ctrlCrouch = true));
  await page.keyboard.down('ControlLeft');
  await gameSeconds(0.2);
  const ctrlLock = await st(() => window.__lastShift.player.crouched);
  await page.keyboard.up('ControlLeft');
  await G(() => (window.__lastShift.input.ctrlCrouch = false));
  await gameSeconds(0.2);
  check('Ctrl crouches only while fullscreen keyboard lock is active', !ctrlNoLock && ctrlLock);
  // slide
  await place(-8, 0, 12.5, -Math.PI / 2);
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await gameSeconds(0.4);
  await page.keyboard.down('KeyC');
  await frames(2);
  const slideV = await st(() => Math.hypot(window.__lastShift.player.vel.x, window.__lastShift.player.vel.z));
  await page.keyboard.up('KeyC');
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  await gameSeconds(0.4);
  check('Sprint + C slides with a speed boost', slideV > 10, `${slideV.toFixed(1)} m/s`);
  await page.setViewportSize(BIG);

  // ---------------------------------------------------------------- 3. Guns: auto fire, ADS, switching, pistol, reload, scope, shotgun
  await place(12, 0, 10, 0);
  await G(() => window.__lastShift.vm.setLoadout('rifle'));
  await gameSeconds(0.6);
  const a0 = await st(() => window.__lastShift.vm.currentAmmo);
  await page.mouse.down();
  await gameSeconds(0.5);
  await page.mouse.up();
  await frames(2);
  const a1 = await st(() => window.__lastShift.vm.currentAmmo);
  check('Assault rifle fires full-auto while the button is held', a0 - a1 >= 3, `${a0} -> ${a1} in 0.5 s`);
  await page.mouse.down({ button: 'right' });
  await gameSeconds(0.5);
  const adsFov = await st(() => window.__lastShift.camera.fov);
  const adsHud = await st(() => window.__lastShift.hudState().aiming);
  await shot('03-rifle-ads');
  await page.mouse.up({ button: 'right' });
  await gameSeconds(0.4);
  const hipFov = await st(() => window.__lastShift.camera.fov);
  check('Right click aims down sights (zoom in, back out on release)', adsFov < 55 && adsHud && hipFov > 74, `ADS fov ${adsFov.toFixed(0)}, hip fov ${hipFov.toFixed(0)}`);
  await page.keyboard.press('Digit2');
  await gameSeconds(0.6);
  const slot2 = await st(() => window.__lastShift.vm.id);
  await page.mouse.wheel(0, 120);
  await gameSeconds(0.6);
  const slotW = await st(() => window.__lastShift.vm.id);
  await page.keyboard.press('KeyQ');
  await gameSeconds(0.6);
  const slotQ = await st(() => window.__lastShift.vm.id);
  check('2 / mouse wheel / Q switch between primary and pistol', slot2 === 'pistol' && slotW === 'rifle' && slotQ === 'pistol', `${slot2} → ${slotW} → ${slotQ}`);
  check('HUD shows the equipped gun', (await hudText('weapon')).includes('NIGHTJAR'));
  const MAG = await st(() => window.__lastShift.vm.magOf('pistol'));
  await G((m) => (window.__lastShift.vm.ammo.pistol = m), MAG);
  await page.mouse.down();
  await gameSeconds(0.6);
  await page.mouse.up();
  await frames(2);
  check('Pistol: one click fires exactly one shot (holding does not auto-fire)', (await st(() => window.__lastShift.vm.ammo.pistol)) === MAG - 1);
  for (let i = 0; i < MAG - 1; i++) {
    await click();
    await gameSeconds(0.16);
  }
  check(`Pistol magazine holds ${MAG}: last round fired, HUD shows 0`, (await hudText('ammo')) === '0');
  await shot('04-empty-slide-locked');
  await click();
  check('Clicking on empty dry-fires and starts a reload', await st(() => window.__lastShift.vm.reloading));
  await gameSeconds(1.8);
  check(`...and refills to ${MAG}`, (await hudText('ammo')) === String(MAG));
  for (let i = 0; i < 5; i++) {
    await click();
    await gameSeconds(0.12);
  }
  const before = await hudText('ammo');
  await page.keyboard.press('KeyR');
  await gameSeconds(0.55);
  const mid = await st(() => ({ r: window.__lastShift.vm.reloading, a: window.__lastShift.vm.currentAmmo }));
  await shot('05-reload-anim');
  check('R plays the reload (counter not refilled mid-reload)', mid.r && mid.a === Number(before), `ammo ${before} mid-reload ${mid.a}`);
  await gameSeconds(1.2);
  check('Ammo counter refills when the reload finishes', (await hudText('ammo')) === String(MAG));
  await G(() => window.__lastShift.vm.setLoadout('marksman'));
  await gameSeconds(0.6);
  await page.mouse.down({ button: 'right' });
  await gameSeconds(0.6);
  const scoped = await st(() => window.__lastShift.vm.scoped);
  const scopeVisible = await page.locator('.scope').isVisible();
  const scopeFov = await st(() => window.__lastShift.camera.fov);
  await shot('06-marksman-scope');
  await page.mouse.up({ button: 'right' });
  await gameSeconds(0.4);
  check('Marksman rifle aims through a scope overlay with high zoom', scoped && scopeVisible && scopeFov < 25, `fov ${scopeFov.toFixed(0)}`);
  await G(() => {
    const g = window.__lastShift;
    g.vm.setLoadout('shotgun');
    g.debug.freezeEnemies = true;
    const V = g.camera.position.constructor;
    g.robots.spawn(new V(12, 0, 4), new V(12, 0, 4));
  });
  await place(12, 0, 10, 0);
  await gameSeconds(0.6);
  const rHp0 = await st(() => window.__lastShift.robots.robots[0].hp);
  await aimAt('body');
  await click();
  const rHp1 = await st(() => window.__lastShift.robots.robots[0]?.hp ?? 0);
  await shot('07-shotgun');
  check('Shotgun blast lands many pellets at close range', rHp0 - rHp1 >= 15 * 5, `robot hp ${rHp0.toFixed(0)} -> ${rHp1.toFixed(0)}`);
  await G(() => window.__lastShift.robots.clear());

  // ---------------------------------------------------------------- 4. Robots: laser telegraph, bolts, headshots, cover
  await G(() => {
    const g = window.__lastShift;
    g.vm.setLoadout('rifle');
    g.debug.freezeEnemies = false;
    g.debug.freezeWaves = true;
    g.player.health = 100;
    const V = g.camera.position.constructor;
    const r = g.robots.spawn(new V(12, 0, -4), new V(12, 0, -4));
    r.fireT = 0.5;
  });
  await place(12, 0, 8, 0);
  let sawAim = false;
  let sawLaser = false;
  let sawBolt = false;
  for (let i = 0; i < 300; i++) {
    const s = await st(() => {
      const r = window.__lastShift.robots.robots[0];
      return r ? { st: r.state, laser: r.laser.visible, bolts: window.__lastShift.robots.bolts.length } : null;
    });
    if (!s) break;
    if (s.st === 'aim') sawAim = true;
    if (s.laser && !sawLaser) {
      sawLaser = true;
      await shot('08-robot-laser');
    }
    if (s.bolts > 0) sawBolt = true;
    if (sawBolt && (await st(() => window.__lastShift.player.health)) < 100) break;
    await frames(1);
  }
  await gameSeconds(0.6);
  const hpRobot = await st(() => window.__lastShift.player.health);
  check('Robot shows a red laser sight, then fires bolts', sawAim && sawLaser && sawBolt);
  check('Robot bolts damage a player standing in the open', hpRobot < 100, `health ${hpRobot.toFixed(0)}`);
  await G(() => {
    const g = window.__lastShift;
    g.debug.freezeEnemies = true;
    g.debug.invulnerable = true;
  });
  await gameSeconds(0.3);
  const h0 = await st(() => window.__lastShift.robots.robots[0].hp);
  await page.mouse.down({ button: 'right' });
  await gameSeconds(0.4);
  await aimAt('head');
  await click();
  const h1 = await st(() => window.__lastShift.robots.robots[0]?.hp ?? -1);
  await page.mouse.up({ button: 'right' });
  check('Headshots on robots do double damage', Math.abs(h0 - h1 - 54) < 1, `hp ${h0.toFixed(0)} -> ${h1.toFixed(0)} (rifle body hit = 27)`);
  await G(() => {
    const g = window.__lastShift;
    g.robots.clear();
    const V = g.camera.position.constructor;
    const r = g.robots.spawn(new V(14.6, 0, -13), new V(14.6, 0, -13));
    r.state = 'engage';
    r.losT = 0;
    r.fireT = 99;
  });
  await place(14.6, 0, -6.9, Math.PI);
  await G(() => (window.__lastShift.debug.freezeEnemies = false));
  await page.keyboard.down('KeyC');
  await gameSeconds(0.8);
  const losCrouch = await st(() => window.__lastShift.robots.robots[0]?.hasLos);
  await page.keyboard.up('KeyC');
  await gameSeconds(0.8);
  const losStand = await st(() => window.__lastShift.robots.robots[0]?.hasLos);
  check('Crouching behind a crate breaks the robot’s line of sight', losCrouch === false && losStand === true, `crouched LOS=${losCrouch}, standing LOS=${losStand}`);
  await G(() => {
    const g = window.__lastShift;
    g.robots.clear();
    g.debug.freezeEnemies = true;
  });

  // ---------------------------------------------------------------- 5. Grenades
  await G(() => {
    const g = window.__lastShift;
    g.grenades = 3;
    const V = g.camera.position.constructor;
    g.robots.spawn(new V(12, 0, 0), new V(12, 0, 0));
    g.enemies.spawn('rusher', new V(13, 1.6, 0.5), new V(13, 1.6, 0.5), 1);
    g.enemies.drones[0].state = 'chase';
  });
  await place(12, 0, 10, 0, -0.08);
  await gameSeconds(0.6);
  const n0 = await st(() => window.__lastShift.grenades);
  const rH0 = await st(() => window.__lastShift.robots.robots[0].hp);
  await page.keyboard.press('KeyG');
  await gameSeconds(0.4);
  const n1 = await st(() => window.__lastShift.grenades);
  const flying = await st(() => window.__lastShift.grenadeSys.nades.length);
  await shot('09-grenade-throw');
  await page.waitForFunction(() => window.__lastShift.grenadeSys.nades.length === 0, null, { polling: 'raf', timeout: 60000 });
  await frames(2);
  await shot('10-grenade-blast');
  const after = await st(() => ({ r: window.__lastShift.robots.robots[0]?.hp ?? 0, d: window.__lastShift.enemies.drones.length }));
  check('G throws a grenade (count goes down, grenade in flight)', n0 === 3 && n1 === 2 && flying === 1);
  check('Grenade blast damages robots and destroys nearby drones', after.r < rH0 && after.d === 0, `robot hp ${rH0.toFixed(0)} -> ${after.r.toFixed(0)}, drones left ${after.d}`);
  await G(() => window.__lastShift.robots.clear());
  await place(-27, 1.2, 2.2, 0);
  await page.keyboard.down('KeyW');
  await gameSeconds(0.8);
  await page.keyboard.up('KeyW');
  check('Amber crate refills grenades', (await st(() => window.__lastShift.grenades)) === 4);

  // ---------------------------------------------------------------- 6. Heavy drone: amber windup, dodge, recovery double damage
  await G(() => {
    const g = window.__lastShift;
    g.vm.setLoadout('rifle');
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
    const s = await st(() => {
      const d = window.__lastShift.enemies.drones[0];
      return d ? { st: d.state, e: d.bodyMat.emissiveIntensity, t: d.stateT } : null;
    });
    if (!s) break;
    states.add(s.st);
    if (s.st === 'windup') {
      if (s.e > 1) sawAmber = true;
      if (!dodged && s.t > 0.3) {
        await shot('11-heavy-windup');
        dodged = true;
        await page.keyboard.down('KeyD');
      }
    }
    if (s.st === 'recover') break;
    await frames(1);
  }
  await page.keyboard.up('KeyD');
  const hpAfterCharge = await st(() => window.__lastShift.player.health);
  check('Heavy drone stalks, flashes amber, then charges', states.has('windup') && sawAmber && (states.has('charge') || states.has('recover')), [...states].join(' → '));
  check('Sidestepping during the windup dodges the charge', hpAfterCharge === 100, `health ${hpAfterCharge}`);
  const inRecover = await st(() => window.__lastShift.enemies.drones[0]?.state === 'recover');
  const hpBefore = await st(() => window.__lastShift.enemies.drones[0]?.hp);
  await aimAt('drone');
  await click();
  const hpAfter = await st(() => window.__lastShift.enemies.drones[0]?.hp ?? 0);
  check('Shots during recovery do double damage', inRecover && Math.abs(hpBefore - hpAfter - 54) < 1, `hp ${hpBefore?.toFixed(0)} -> ${hpAfter.toFixed(0)}`);
  await G(() => window.__lastShift.enemies.clear());

  // ---------------------------------------------------------------- 7. Medkit + pause
  await G(() => {
    window.__lastShift.player.health = 40;
    window.__lastShift.medkitActive = true;
  });
  await place(24, 0, 10, -Math.PI / 2);
  await gameSeconds(0.2);
  await page.keyboard.down('KeyW');
  await gameSeconds(0.9);
  await page.keyboard.up('KeyW');
  check('Medkit pickup heals +50', (await st(() => window.__lastShift.player.health)) === 90);
  await page.keyboard.press('Escape');
  await frames(3);
  const pausedT = await st(() => window.__lastShift.runTime);
  await sleep(700);
  await shot('12-paused');
  check('Esc pauses: menu shown, simulation frozen', (await st(() => window.__lastShift.state)) === 'paused' && (await page.locator('[data-testid=resume]').isVisible()) && pausedT === (await st(() => window.__lastShift.runTime)));
  await page.click('[data-testid=resume]');
  await frames(3);
  check('Resume button resumes', (await st(() => window.__lastShift.state)) === 'playing');

  // ---------------------------------------------------------------- 8. Fun systems: barrels, combo, overdrive
  await G(() => {
    const g = window.__lastShift;
    g.debug.freezeEnemies = true;
    g.enemies.clear();
    g.robots.clear();
    g.pending = [];
  });
  await place(20, 0, 14, 0);
  const barrel = await st(() => {
    const g = window.__lastShift;
    const i = g.world.barrels.findIndex((b) => b.explosive && b.alive);
    const b = g.world.barrels[i];
    g.enemies.spawn('rusher', b.pos.clone().setY(1.6).add({ x: 1.5, y: 0, z: 0 }), b.pos.clone().setY(1.6), 1);
    const d = g.enemies.drones[0];
    d.state = 'chase';
    const k0 = g.kills;
    g.damageBarrel(i, 999, g.localId);
    return { gone: !b.alive, droneDead: !g.enemies.drones.includes(d) || d.hp <= 0, kills: g.kills - k0 };
  });
  check('Red barrels explode and take out nearby drones', barrel.gone && barrel.droneDead && barrel.kills >= 1, JSON.stringify(barrel));
  const fun = await st(() => {
    const g = window.__lastShift;
    g.overdrive = 0;
    g.overdriveT = 0;
    const s0 = g.score;
    const callouts = new Set();
    let maxMult = 1;
    for (let i = 0; i < 14; i++) {
      g.enemies.spawn('rusher', g.player.pos.clone().add({ x: 0, y: 1.6, z: -8 }), g.player.pos.clone().add({ x: 0, y: 1.6, z: -6 }), 1);
      const d = g.enemies.drones[g.enemies.drones.length - 1];
      d.state = 'chase';
      g.creditTo = g.localId;
      g.enemies.damage(d, 9999, d.pos);
      g.runTime += 0.25;
      callouts.add(g.callout);
      maxMult = Math.max(maxMult, g.comboMult);
    }
    return { od: g.overdriveT > 0, vmOd: g.vm.overdrive, combo: g.combo, maxMult, gained: g.score - s0, callouts: [...callouts] };
  });
  check('Kill streak builds a score multiplier', fun.combo >= 10 && fun.maxMult >= 3, `streak ${fun.combo}, multiplier x${fun.maxMult}, +${fun.gained}`);
  check('Multi-kills trigger callouts and the streak fills Overdrive', fun.callouts.includes('DOUBLE KILL') && fun.od && fun.vmOd, fun.callouts.join(', '));
  const odAmmo = await st(() => window.__lastShift.vm.currentAmmo);
  await page.mouse.down();
  await gameSeconds(0.4);
  await page.mouse.up();
  check('Overdrive: firing costs no ammo', (await st(() => window.__lastShift.vm.currentAmmo)) === odAmmo);
  await G(() => {
    const g = window.__lastShift;
    g.enemies.clear();
    g.overdriveT = 0.01;
  });

  // ---------------------------------------------------------------- 9. Objective: repair a generator with E
  await G(() => {
    const g = window.__lastShift;
    g.debug.freezeWaves = false;
    g.debug.freezeEnemies = true;
    g.debugToPoint(1);
  });
  await gameSeconds(0.2);
  check('Standing at a generator shows the HOLD E prompt', (await hudText('prompt')).includes('HOLD E'));
  await page.keyboard.down('KeyE');
  await gameSeconds(2.0);
  const midRepair = await st(() => window.__lastShift.objectives.progress[1]);
  await page.keyboard.up('KeyE');
  await gameSeconds(1.0);
  const paused = await st(() => window.__lastShift.objectives.progress[1]);
  check('Holding E repairs; letting go stops progress', midRepair > 0.15 && midRepair < 1 && Math.abs(paused - midRepair) < 0.01, `progress ${midRepair.toFixed(2)} → ${paused.toFixed(2)}`);
  await page.keyboard.down('KeyE');
  await page.waitForFunction(() => window.__lastShift.objectives.done >= 1, null, { polling: 'raf', timeout: 120000 });
  await page.keyboard.up('KeyE');
  check('Generator comes online and the objective panel counts it', (await page.locator('[data-testid=objective]').getAttribute('data-done')) === '1');
  await shot('13-generator');

  // ---------------------------------------------------------------- 10. Death -> game over -> one-click restart
  await G(() => {
    const g = window.__lastShift;
    g.debug.freezeEnemies = false;
    g.player.health = 15;
  });
  await place(12, 0, 10, 0);
  await page.waitForFunction(() => window.__lastShift.state === 'gameover', null, { polling: 'raf', timeout: 240000 });
  await page.waitForSelector('[data-testid=end-title]');
  await sleep(500);
  await shot('14-game-over');
  const endText = await page.locator('.screen.end').innerText();
  check('Death shows game over with score, accuracy and best', (await hudText('end-title')) === 'TAKEN DOWN' && /Accuracy/i.test(endText) && /Best/i.test(endText));
  check('Best score saved per difficulty', Number(await st(() => localStorage.getItem('lastShift.best.moderate'))) > 0);
  await page.click('[data-testid=restart]');
  await frames(4);
  const fresh = await st(() => ({ s: window.__lastShift.state, h: window.__lastShift.player.health, a: window.__lastShift.arena, o: window.__lastShift.objectives.done, sc: window.__lastShift.score, g: window.__lastShift.grenades }));
  check('One click restarts a fresh run', fresh.s === 'playing' && fresh.h === 100 && fresh.a === 0 && fresh.o === 0 && fresh.sc === 0 && fresh.g === 3, JSON.stringify(fresh));

  // ---------------------------------------------------------------- 11. Difficulty scaling
  const dd = {};
  for (const d of ['easy', 'expert']) {
    await G((d) => window.__lastShift.setDifficulty(d), d);
    dd[d] = await st(() => ({ count: window.__lastShift.diff.count, hp: window.__lastShift.diff.enemyHp, dmg: window.__lastShift.diff.enemyDamage }));
  }
  check('Easy vs Expert: more pressure, tougher and harder-hitting on Expert', dd.expert.count > dd.easy.count && dd.expert.hp > dd.easy.hp && dd.expert.dmg > dd.easy.dmg, JSON.stringify(dd));
  await G(() => window.__lastShift.start('moderate', 'rifle'));

  // ---------------------------------------------------------------- 12. Full mission: objective -> extraction in all four arenas
  await G(() => (window.__lastShift.debug.invulnerable = true));
  const visited = [];
  const phases = [];
  let armorySeen = 0;
  const start = Date.now();
  while (Date.now() - start < 900000) {
    const s = await st(() => window.__lastShift.state);
    if (s === 'victory') break;
    if (s === 'intermission') {
      armorySeen++;
      await page.waitForSelector('[data-testid=continue]');
      await shot(`15-armory-${armorySeen}`);
      await page.click(['[data-testid=weapon-shotgun]', '[data-testid=weapon-smg]', '[data-testid=weapon-marksman]'][armorySeen - 1]);
      await page.click('[data-testid=continue]');
      await frames(5);
      const info = await st(() => ({ a: window.__lastShift.arena, w: window.__lastShift.vm.slots[0] }));
      visited.push(`A${info.a + 1}:${info.w}`);
      await shot(`16-arena-${info.a + 1}`);
      continue;
    }
    if (s !== 'playing') {
      await sleep(200);
      continue;
    }
    if (!visited.length) visited.push(`A${(await st(() => window.__lastShift.arena)) + 1}:rifle`);
    const ph = await st(() => window.__lastShift.objectives.phase);
    if (ph === 'objective') await G(() => window.__lastShift.debugCompleteObjective());
    else if (ph === 'extract') {
      if (!phases.includes(await st(() => window.__lastShift.arena))) {
        phases.push(await st(() => window.__lastShift.arena));
        await gameSeconds(0.3);
        await shot(`17-extract-${phases.length}`);
      }
      await G(() => window.__lastShift.debugToExtraction());
    }
    await gameSeconds(0.3);
  }
  await page.waitForSelector('[data-testid=end-title]', { timeout: 30000 });
  await sleep(400);
  await shot('18-victory');
  check('Completing an objective switches to extraction in every arena', phases.length === 4, `extraction phases seen: ${phases.join(',')}`);
  check('Extracting opens the armory; Deploy moves on with the new gun', armorySeen === 3 && visited.join(' ') === 'A1:rifle A2:shotgun A3:smg A4:marksman', visited.join(' '));
  check('Extracting from the last arena ends in victory', (await hudText('end-title')) === 'THE LAST SHIFT GOT OUT');
  await page.click('[data-testid=restart]');
  await frames(3);
  check('Play again from victory restarts in arena 1', (await st(() => window.__lastShift.state)) === 'playing' && (await st(() => window.__lastShift.arena)) === 0);
} catch (e) {
  check('Test run completed without exceptions', false, String(e).slice(0, 500));
  await shot('zz-failure');
}

const realErrors = errors.filter((e) => !/GPU stall|GL Driver/i.test(e));
check('No page errors in console', realErrors.length === 0, realErrors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
log(`\n${results.length - failed.length}/${results.length} checks passed. Screenshots in ${SHOTS}/`);
fs.writeFileSync(`${SHOTS}/results.json`, JSON.stringify(results, null, 2));
process.exit(failed.length ? 1 : 0);
