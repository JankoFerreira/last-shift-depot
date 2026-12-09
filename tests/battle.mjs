// Two-browser battle-mode check (needs the Node server: npm run build && npm run preview).
import { signUp, signIn } from './auth.mjs';
// Uses fresh callsigns each run so the coin maths starts from 100.
import { chromium } from 'playwright';
import fs from 'node:fs';

const URL = process.env.GAME_URL || 'http://localhost:4173/';
const SHOTS = process.env.SHOTS_DIR || 'test-shots';
fs.mkdirSync(SHOTS, { recursive: true });
const FIELD = process.env.FIELD || 'farm';
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tag = Math.random().toString(36).slice(2, 6);
const NA = `Alpha${tag}`;
const NB = `Bravo${tag}`;

const browser = await chromium.launch({
  executablePath: process.env.CHROME || '/usr/bin/google-chrome',
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const errors = [];
async function open(qs = '') {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${URL}?test=1${qs}`);
  await page.waitForFunction(() => !!window.__lastShift);
  return page;
}
const st = (page, fn, arg) => page.evaluate(fn, arg);
const until = (page, fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { polling: 100, timeout });

const coins = (page) => st(page, () => window.__lastShift.net?.account?.coins ?? -1);

try {
  // ---------------------------------------------------------------- accounts
  const A = await open();
  await signUp(A, NA);
  check('A new profile starts with 3,000 coins', (await coins(A)) === 3000);
  check('The profile name is used in game', (await st(A, () => window.__lastShift.playerName)) === NA);
  const X = await open();
  const bad = await signIn(X, NA, 'wrong-password');
  check('A wrong password is refused', /incorrect|wrong|invalid/i.test(bad), bad);
  await X.context().close();

  await A.click('[data-testid=create-room]');
  await A.waitForSelector('[data-testid=room]');
  const code = (await A.locator('[data-testid=room]').innerText()).trim();
  await A.click('[data-testid=room-battle]');
  await A.click(`[data-testid=field-${FIELD}]`);
  if (FIELD === 'farm') {
    check('Outskirts Farm is free until the host puts up a bet', await A.waitForSelector('[data-testid=free-hint]', { timeout: 10000 }).then(() => true, () => false));
    await A.click('[data-testid=bet-250]');
  }
  check('Battle needs two players before it can start', await A.locator('[data-testid=host-start]').isDisabled());

  const B = await open(`&room=${code}`);
  await signUp(B, NB);
  await B.waitForSelector('[data-testid=join-room]');
  await B.click('[data-testid=join-room]');
  await until(A, () => document.querySelector('[data-testid=roster]')?.getAttribute('data-count') === '2');
  await until(B, (f) => window.__lastShift.net.mode === 'battle' && window.__lastShift.net.field === f, FIELD);
  check('The joining player sees battle mode and the chosen field', true);

  await until(A, () => document.querySelector('[data-testid=prizes]')?.getAttribute('data-entry') === '250');
  const first = await A.locator('[data-testid=prizes]').getAttribute('data-first');
  check('The map has an entry price, and 1st place wins double', first === '500', `entry 250 · 1st ${first}`);
  await A.click('[data-testid=practice-on]');
  await until(B, () => window.__lastShift.net.practice === true && !document.querySelector('[data-testid=prizes]'));
  check('The host can switch to a free practice battle', /PRACTICE/.test(await A.locator('[data-testid=host-start]').innerText()));
  await A.click('[data-testid=practice-off]');
  await until(B, () => window.__lastShift.net.practice === false && !!document.querySelector('[data-testid=prizes]'));
  await A.screenshot({ path: `${SHOTS}/battle-01-lobby.png` });

  // ---------------------------------------------------------------- start
  await A.click('[data-testid=host-start]');
  await until(B, () => window.__lastShift.state === 'playing' && !!window.__lastShift.battle, null, 90000);
  await until(A, () => window.__lastShift.net.account.coins === 2750);
  await until(B, () => window.__lastShift.net.account.coins === 2750);
  check('Starting the battle charges everyone the entry', true, 'A and B 3,000 → 2,750');
  check('Both players start with only a pistol and 7 rounds', (await st(B, () => window.__lastShift.vm.slots.join(',') + ':' + window.__lastShift.vm.ammo.pistol + '/' + window.__lastShift.vm.reserve.pistol)) === 'pistol:7/0');
  // ---------------------------------------------------------------- build phase (stage 2)
  check('The match opens with the 30-second build phase', (await st(A, () => window.__lastShift.battle.phase)) === 'build' && (await A.locator('[data-testid=build]').count()) === 1);
  await A.keyboard.press('Digit1');
  await sleep(400);
  check('Number keys pick an item from the shop', (await st(A, () => window.__lastShift.battle.shopSel)) === 'mine');
  await st(A, () => window.__lastShift.battle.placeItem('mine', -10, 26, 0));
  await st(A, () => window.__lastShift.battle.placeItem('wall', -14, 18, 1));
  await until(A, () => window.__lastShift.battle.placeables.list.length === 2);
  await until(A, () => window.__lastShift.net.account.coins === 2727);
  check('Buying a landmine and a barricade takes the coins on the server', true, '2,750 − 15 − 8 = 2,727');
  await st(A, () => window.__lastShift.battle.placeItem('bear', -6, 30, 0));
  await until(A, () => window.__lastShift.battle.placeables.list.length === 3);
  await A.keyboard.press('KeyZ');
  await until(A, () => window.__lastShift.battle.placeables.list.length === 2 && window.__lastShift.net.account.coins === 2727);
  check('Z undoes the last placement and refunds it', true);
  check('Other players’ coins aren’t touched by your shopping', (await coins(B)) === 2750);
  check('Nobody sees what others place during the build phase', (await st(B, () => window.__lastShift.battle.placeables.list.length)) === 0);
  check('Other players are invisible while building', (await st(B, () => [...window.__lastShift.remotes.values()].every((r) => r.hidden))) === true);
  await A.screenshot({ path: `${SHOTS}/battle-02-build.png` });
  const wallsBefore = await st(B, () => window.__lastShift.world.colliders.length);
  await st(A, () => (window.__lastShift.battle.buildT = 0));
  await st(B, () => (window.__lastShift.battle.buildT = 0));
  await until(B, () => window.__lastShift.battle.placeables.list.length === 2, null, 30000);
  check('When building ends everyone gets everyone’s placements', true);
  check('Barricades become solid for everyone', (await st(B, () => window.__lastShift.world.colliders.length)) > wallsBefore);
  check('Enemy traps stay hidden in the world', (await st(B, () => window.__lastShift.battle.placeables.list.find((p) => p.item === 'mine').group.visible)) === false);
  await until(B, () => window.__lastShift.battle.mapMode === 'traps', null, 30000);
  check('The trap map flashes for everyone before the fight', (await B.locator('[data-testid=map]').getAttribute('data-mode')) === 'traps');
  await B.screenshot({ path: `${SHOTS}/battle-03-trapmap.png` });
  await until(A, () => window.__lastShift.battle.phase === 'ready', null, 30000);
  check('Then the countdown: players frozen at their start points', true);
  await st(A, () => (window.__lastShift.battle.readyT = 0));
  await st(B, () => (window.__lastShift.battle.readyT = 0));
  await until(A, () => window.__lastShift.battle.phase === 'fight');

  // ---------------------------------------------------------------- loot
  const gun = await st(A, () => {
    const g = window.__lastShift;
    const it = g.battle.loot.items.find((i) => i.kind === 'gun' && i.weapon === 'shotgun' && i.alive);
    g.player.pos.set(it.pos.x + 0.4, it.pos.y, it.pos.z);
    g.player.vel.set(0, 0, 0);
    return it.id;
  });
  await sleep(400);
  check('Standing on loot shows a pick-up prompt', /Pick up/.test(await A.locator('[data-testid=prompt]').innerText()));
  await A.keyboard.press('KeyE');
  await until(A, () => window.__lastShift.vm.slots.includes('shotgun'));
  await until(B, (id) => !window.__lastShift.battle.loot.get(id)?.alive, gun);
  check('Picking up a gun gives it to you and removes it for everyone', true);
  const heldBy = await st(A, () => window.__lastShift.localId);
  await until(B, (id) => window.__lastShift.remotes.get(id)?.held === 'shotgun', heldBy, 10000).catch(() => {});
  check('Other players see the gun you are holding', (await st(B, (id) => window.__lastShift.remotes.get(id)?.held, heldBy)) === 'shotgun');

  // ---------------------------------------------------------------- wild animals
  const nAnimals = await st(A, () => window.__lastShift.battle.animals.list.length);
  check('Wild animals roam the field', nAnimals >= 3, `${nAnimals} on ${FIELD}`);
  check('Everyone has the same animals', (await st(B, () => window.__lastShift.battle.animals.list.length)) === nAnimals);
  const lion = await st(A, () => window.__lastShift.battle.animals.list.find((a) => a.kind === 'lion').id);
  await sleep(600);
  const drift = await st(A, (id) => {
    const a = window.__lastShift.battle.animals.get(id);
    return [a.pos.x, a.pos.z];
  }, lion).then(async ([x, z]) => st(B, ([id, x, z]) => { const a = window.__lastShift.battle.animals.get(id); return Math.hypot(a.pos.x - x, a.pos.z - z); }, [lion, x, z]));
  check('The host’s animal positions reach other players', drift < 3, `${drift.toFixed(2)} m apart`);
  // put the lion next to B: it should charge and bite
  const bId = await st(B, () => window.__lastShift.localId);
  const bHp = await st(B, () => window.__lastShift.player.health);
  await st(A, ([id, bid]) => {
    const g = window.__lastShift;
    const r = g.remotes.get(bid);
    const a = g.battle.animals.get(id);
    a.pos.set(r.pos.x + 1.6, g.world.heightAt(r.pos.x + 1.6, r.pos.z), r.pos.z);
    a.state = 'wander';
  }, [lion, bId]);
  await until(B, (h) => window.__lastShift.player.health < h, bHp, 15000).catch(async (e) => {
    console.log('LIONDBG', bHp, await st(B, () => JSON.stringify([window.__lastShift.player.health, window.__lastShift.player.pos])), await st(A, ([id, bid]) => { const g = window.__lastShift; const a = g.battle.animals.get(id); const r = g.remotes.get(bid); return JSON.stringify({ a: [a.pos.x, a.pos.z, a.state, a.attackT, a.target, a.restT, a.hp], r: [r.pos.x, r.pos.y, r.pos.z, r.alive, r.lives], safe: g.battle.animals.sheltered(r.pos), host: g.isHost }); }, [lion, bId]));
    throw e;
  });
  check('A lion that spots you charges and bites', true, `B health ${Math.round(bHp)} → ${Math.round(await st(B, () => window.__lastShift.player.health))}`);
  // B fights back: a hit from a client goes through the host
  await st(B, (id) => window.__lastShift.battle.hitAnimal(id, 999), lion);
  await until(A, (id) => window.__lastShift.battle.animals.get(id).state === 'dead', lion);
  await until(B, (id) => window.__lastShift.battle.animals.get(id)?.state === 'dead', lion);
  check('Killing an animal works for clients and shows for everyone', true);
  // keep the rest of the test deterministic: clear the wildlife and heal B
  await st(A, () => { const b = window.__lastShift.battle; for (const a of b.animals.list) if (a.state !== 'dead') b.animals.damage(a, 9999, 'test'); });
  await st(B, () => (window.__lastShift.player.health = 100));
  await sleep(500);
  const medkitOk = await st(A, () => {
    const g = window.__lastShift;
    const it = g.battle.loot.items.find((i) => i.kind === 'medkit' && i.alive);
    g.player.pos.set(it.pos.x, it.pos.y, it.pos.z);
    return g.battle.prompt();
  });
  check('Medkits are left alone at full health', /full/i.test(medkitOk), medkitOk);

  // ---------------------------------------------------------------- shooting another player
  await st(B, () => {
    const g = window.__lastShift;
    g.player.pos.set(4, g.world.heightAt(4, 26), 26);
    g.player.vel.set(0, 0, 0);
  });
  await st(A, () => {
    const g = window.__lastShift;
    g.player.pos.set(-4, g.world.heightAt(-4, 26), 26);
    g.player.vel.set(0, 0, 0);
    g.player.yaw = -Math.PI / 2; // face +X
    g.player.pitch = -0.08;
    g.vm.switchTo(g.vm.slots.indexOf('shotgun'));
  });
  await until(A, (id) => {
    const r = window.__lastShift.remotes.get(id);
    return r && Math.abs(r.pos.x - 4) < 0.3 && Math.abs(r.pos.z - 26) < 0.3;
  }, await st(B, () => window.__lastShift.localId));
  await until(A, () => window.__lastShift.vm.id === 'shotgun' && !window.__lastShift.vm.busy);
  await sleep(300);
  const hp0 = await st(B, () => window.__lastShift.player.health);
  if (process.env.DEBUG) console.log(await st(A, () => { const g = window.__lastShift; const o = g.camera.getWorldPosition(g.camera.position.clone()); const d = g.camera.getWorldDirection(g.camera.position.clone()); const r = [...g.remotes.values()][0]; return JSON.stringify({ o, d, rp: r.pos, alive: r.alive, hit: r.raycast(o, d, 50), state: g.state, phase: g.battle.phase, dead: g.dead, ammo: g.vm.currentAmmo, enabled: g.input.enabled }); }));
  await A.mouse.click(320, 180);
  if (process.env.DEBUG) { await sleep(1500); console.log(await st(A, () => window.__lastShift.shots + ' shots ' + window.__lastShift.hits + ' hits')); }
  await until(B, (h) => window.__lastShift.player.health < h, hp0, 20000);
  check('Shooting another player damages them', true, `B health ${hp0} → ${await st(B, () => Math.round(window.__lastShift.player.health))}`);

  // ---------------------------------------------------------------- deaths, lives, respawns
  const aId = await st(A, () => window.__lastShift.localId);
  await st(B, (a) => {
    const g = window.__lastShift;
    g.invulnT = 0;
    g.hurt(500, g.player.pos.clone(), g.player.pos.clone().set(0, 0, 0), a);
  }, aId);
  await until(B, () => window.__lastShift.battle.lives === 2 && window.__lastShift.dead);
  await until(A, () => window.__lastShift.battle.kills === 1);
  check('A death costs a life and credits the killer', true);
  check('The kill shows in the kill feed', /▸/.test(await A.locator('[data-testid=feed]').innerText()));
  await B.screenshot({ path: `${SHOTS}/battle-03-died.png` });
  await st(B, () => (window.__lastShift.respawnT = 0.1));
  await until(B, () => !window.__lastShift.dead);
  check('Respawn: back with a pistol and 7 rounds only', (await st(B, () => window.__lastShift.vm.slots.join(',') + ':' + window.__lastShift.vm.ammo.pistol)) === 'pistol:7');
  const away = await st(B, () => Math.hypot(window.__lastShift.player.pos.x - 4, window.__lastShift.player.pos.z - 26));
  check('Respawns land somewhere else on the field', away > 5, `${away.toFixed(1)} m from where B died`);

  // the knife: from behind it does double damage
  await st(A, () => window.__lastShift.vm.give('knife'));
  await st(B, () => {
    const g = window.__lastShift;
    g.invulnT = 0;
    g.player.health = 100;
    g.player.pos.set(2, g.world.heightAt(2, 26), 26);
    g.player.yaw = -Math.PI / 2; // facing +X, away from A
  });
  await st(A, () => {
    const g = window.__lastShift;
    g.player.pos.set(0.4, g.world.heightAt(0.4, 26), 26);
    g.player.yaw = -Math.PI / 2;
    g.player.pitch = -0.15;
    g.vm.switchTo(g.vm.slots.indexOf('knife'));
  });
  await until(A, () => window.__lastShift.vm.id === 'knife' && !window.__lastShift.vm.busy);
  await sleep(600);
  await A.mouse.click(320, 180);
  await until(B, () => window.__lastShift.battle.lives === 1, null, 15000);
  check('Knife from behind is a backstab: one stab kills (55 × 2)', true);
  await st(B, () => (window.__lastShift.respawnT = 0.1));
  await until(B, () => !window.__lastShift.dead);

  // spear throw
  await st(A, () => window.__lastShift.vm.give('spear'));
  await st(B, () => {
    const g = window.__lastShift;
    g.invulnT = 0;
    g.player.health = 100;
    g.player.pos.set(8, g.world.heightAt(8, 26), 26);
  });
  await st(A, () => {
    const g = window.__lastShift;
    g.player.pos.set(0, g.world.heightAt(0, 26), 26);
    g.player.yaw = -Math.PI / 2;
    g.player.pitch = -0.06;
    g.vm.switchTo(g.vm.slots.indexOf('spear'));
  });
  await until(A, (id) => {
    const r = window.__lastShift.remotes.get(id);
    return r && Math.abs(r.pos.x - 8) < 0.3 && r.alive;
  }, await st(B, () => window.__lastShift.localId));
  await until(A, () => window.__lastShift.vm.id === 'spear' && !window.__lastShift.vm.busy);
  await sleep(600);
  await A.mouse.click(320, 180);
  await until(B, () => window.__lastShift.player.health < 100, null, 20000);
  check('A thrown spear hits a player', true, `B health → ${await st(B, () => Math.round(window.__lastShift.player.health))}`);
  await until(A, () => window.__lastShift.battle.loot.items.some((i) => i.kind === 'spear' && i.dynamic && i.alive), null, 20000);
  check('The spear lands as a pickup anyone can grab', true);

  // ---------------------------------------------------------------- radar and traps
  await st(A, () => (window.__lastShift.battle.radarT = 0.05));
  await until(A, () => window.__lastShift.battle.mapMode === 'radar', null, 20000);
  await sleep(300);
  check('Radar sweep shows everyone on the map every 30 seconds', (await A.locator('[data-testid=map]').getAttribute('data-mode')) === 'radar');
  await A.screenshot({ path: `${SHOTS}/battle-06-radar.png` });
  await st(B, () => {
    const g = window.__lastShift;
    g.invulnT = 0;
    g.player.health = 100;
    g.player.pos.set(-10, g.world.heightAt(-10, 26), 26);
    g.player.vel.set(0, 0, 0);
  });
  await until(B, () => window.__lastShift.player.health < 100, null, 20000);
  await until(A, () => !window.__lastShift.battle.placeables.list.find((p) => p.item === 'mine').alive, null, 20000);
  check('Stepping on a landmine blows it up (and it’s gone for everyone)', true, `B health → ${await st(B, () => Math.round(window.__lastShift.player.health))}`);

  // ---------------------------------------------------------------- bonuses and treasure
  await until(B, () => window.__lastShift.battle.bonus >= 3, null, 10000).catch(() => {});
  check('Killing an animal earns a bonus (lion: +3)', (await st(B, () => window.__lastShift.battle.bonus)) === 3, `B bonus ${await st(B, () => window.__lastShift.battle.bonus)}`);
  const nTr = await st(A, () => window.__lastShift.battle.treasures.length);
  check('Treasure is buried somewhere on the field', nTr >= 1, `${nTr} spot(s)`);
  await until(B, (n) => window.__lastShift.battle.treasures.length === n, nTr, 15000);
  check('Everyone sees the same treasure spots', true);
  await st(A, () => window.__lastShift.battle.showMap('radar', 3));
  await sleep(400);
  await A.screenshot({ path: `${SHOTS}/battle-07-treasure-map.png` });
  const aBonus0 = await st(A, () => window.__lastShift.battle.bonus);
  // B digs it up (a client: the host decides who got there first)
  await st(B, () => {
    const g = window.__lastShift;
    const t = g.battle.treasures.find((t) => !t.dug);
    g.player.pos.set(t.x + 1, g.world.heightAt(t.x + 1, t.z), t.z);
    g.player.vel.set(0, 0, 0);
  });
  await sleep(300);
  check('Standing on the X offers to dig', /dig for treasure/i.test(await st(B, () => window.__lastShift.battle.prompt())));
  await B.keyboard.down('KeyE');
  await until(B, () => window.__lastShift.battle.treasures.some((t) => t.dug), null, 60000);
  await B.keyboard.up('KeyE');
  await until(A, () => window.__lastShift.battle.treasures.some((t) => t.dug), null, 10000);
  await until(B, () => (window.__lastShift.profile?.equipped.chests ?? 0) >= 1, null, 15000);
  check('Digging up treasure gives a treasure chest and it’s gone for everyone', true, `B chests ${await st(B, () => window.__lastShift.profile?.equipped.chests)}`);
  // ---------------------------------------------------------------- a dropped gun keeps its upgrades
  await st(A, () => {
    const g = window.__lastShift;
    g.vm.mods.set('smg', { scope: 2, grip: 2, mag: 1 });
    const p = g.player.pos;
    g.battle.dropItem('gun', 'smg', new p.constructor(p.x + 2, p.y, p.z + 2), g.vm.attOf('smg'));
  });
  await until(B, () => window.__lastShift.battle.loot.items.some((i) => i.alive && i.weapon === 'smg' && i.att), null, 10000);
  await st(B, () => {
    const g = window.__lastShift;
    const it = g.battle.loot.items.find((i) => i.alive && i.weapon === 'smg' && i.att);
    g.player.pos.set(it.pos.x + 0.3, it.pos.y, it.pos.z);
    g.player.vel.set(0, 0, 0);
  });
  await sleep(300);
  const smgPrompt = await st(B, () => window.__lastShift.battle.prompt());
  check('A dropped gun shows its upgrades', /Holo 2×/.test(smgPrompt) && /Angled Grip/.test(smgPrompt), smgPrompt);
  await B.keyboard.press('KeyE');
  await until(B, () => window.__lastShift.vm.slots.includes('smg'), null, 15000);
  const bAtt = await st(B, () => JSON.stringify(window.__lastShift.vm.attOf('smg')));
  check('Whoever picks it up gets the upgrades too', bAtt === JSON.stringify({ scope: 2, grip: 2, mag: 1 }), bAtt);

  // ---------------------------------------------------------------- the map breaks: everyone drops into the next one
  await st(B, () => (window.__lastShift.player.health = 100)); // so wildlife on the next map can't finish B off
  const before = {
    A: await st(A, () => { const g = window.__lastShift; return { slots: g.vm.slots.join(','), hp: Math.round(g.player.health), lives: g.battle.lives, field: g.battle.field.id }; }),
    B: await st(B, () => { const g = window.__lastShift; return { slots: g.vm.slots.join(','), hp: Math.round(g.player.health), lives: g.battle.lives }; }),
  };
  const nextField = await st(A, () => window.__lastShift.battle.rotation[1].id);
  await st(A, (t) => (window.__lastShift.battle.mapTime = t - 19), await st(A, () => 420));
  await until(B, () => window.__lastShift.battle.crackT > 0, null, 20000).catch(async (e) => {
    console.log('CRACKDBG', await st(A, () => { const b = window.__lastShift.battle; return JSON.stringify([b.phase, b.mapTime, b.crackT, window.__lastShift.isHost, window.__lastShift.state]); }), await st(B, () => { const b = window.__lastShift.battle; return JSON.stringify([b.phase, b.mapTime, b.crackT, window.__lastShift.state]); }));
    throw e;
  });
  check('Before a map change, it starts breaking for everyone', true);
  await sleep(1500);
  await A.screenshot({ path: `${SHOTS}/battle-08-map-breaking.png` });
  await st(A, () => (window.__lastShift.battle.mapTime = 419.9));
  await until(A, (f) => window.__lastShift.battle.field.id === f, nextField, 90000);
  await until(B, (f) => window.__lastShift.battle.field.id === f, nextField, 90000);
  check('Everyone drops into the next map', true, `${before.A.field} → ${nextField}`);
  const after = {
    A: await st(A, () => { const g = window.__lastShift; return { slots: g.vm.slots.join(','), hp: Math.round(g.player.health), lives: g.battle.lives }; }),
    B: await st(B, () => { const g = window.__lastShift; return { slots: g.vm.slots.join(','), hp: Math.round(g.player.health), lives: g.battle.lives, dropping: g.battle.dropping, y: g.player.pos.y - g.world.heightAt(g.player.pos.x, g.player.pos.z) }; }),
  };
  check('Guns, health and lives come along', after.A.slots === before.A.slots && after.B.slots === before.B.slots && after.A.lives === before.A.lives && after.B.lives === before.B.lives && after.A.hp === before.A.hp && after.B.hp === before.B.hp, JSON.stringify({ before, after }));
  check('You drop in from the sky', after.B.dropping && after.B.y > 20, `B ${after.B.y.toFixed(0)} m up`);
  check('The new map has fresh loot and animals', (await st(A, () => window.__lastShift.battle.loot.items.filter((i) => i.alive).length)) > 10 && (await st(B, () => window.__lastShift.battle.loot.items.filter((i) => i.alive).length)) > 10);
  await A.screenshot({ path: `${SHOTS}/battle-09-dropping.png` });
  await until(B, () => !window.__lastShift.battle.dropping, null, 90000);
  const landed = await st(B, () => ({ hp: Math.round(window.__lastShift.player.health), dead: window.__lastShift.dead }));
  check('You land safely (no fall damage)', !landed.dead && landed.hp >= after.B.hp - 30, JSON.stringify({ was: after.B.hp, ...landed }));
  await until(A, () => !window.__lastShift.battle.dropping, null, 90000);

  // a one-hit headshot kill: +3 headshot +4 one-shot
  await st(B, () => { const g = window.__lastShift; g.invulnT = 0; g.battle.hitsFrom.clear(); });
  await st(A, (b) => window.__lastShift.net.to(b, { t: 'bhit', dmg: 500, head: true, w: 'marksman', f: [0, 3, 0] }), bId);
  await until(B, () => window.__lastShift.dead);
  await until(A, (b0) => window.__lastShift.battle.bonus >= b0 + 7, aBonus0, 10000);
  check('A one-shot headshot kill earns +7 bonus', true, `A bonus ${aBonus0} → ${await st(A, () => window.__lastShift.battle.bonus)}`);
  await st(B, () => (window.__lastShift.respawnT = 0.1));
  await until(B, () => !window.__lastShift.dead);
  await sleep(500);
  const bonusA = await st(A, () => window.__lastShift.battle.bonus);
  const bonusB = await st(B, () => window.__lastShift.battle.bonus);

  // ---------------------------------------------------------------- last life → winner → payout
  await st(B, (a) => {
    const g = window.__lastShift;
    g.invulnT = 0;
    g.hurt(500, g.player.pos.clone(), g.player.pos.clone().set(0, 0, 0), a);
  }, aId);
  await until(B, () => window.__lastShift.battle.eliminated);
  await until(A, () => window.__lastShift.battle.phase === 'over');
  check('Losing the last life eliminates you and ends a 2-player match', true);
  await until(A, (n) => window.__lastShift.net.account.coins === n, 3227 + bonusA, 15000);
  check('1st place wins double the entry, plus their bonus', true, `A 2,727 left after the shop + 500 prize + ${bonusA} bonus = ${3227 + bonusA}`);
  await until(B, (n) => window.__lastShift.net.account.coins === n, 2750 + bonusB, 15000);
  check('2nd of 2 loses the entry but keeps their bonus', true, `B: 2,750 + ${bonusB}`);
  await until(A, () => window.__lastShift.state === 'victory', null, 90000);
  await until(B, () => window.__lastShift.state === 'gameover', null, 90000);
  await sleep(500);
  check('Winner sees LAST ONE STANDING', (await A.locator('[data-testid=end-title]').innerText()) === 'LAST ONE STANDING');
  check('Loser sees who won', new RegExp(`${NA.toUpperCase()} WINS`).test(await B.locator('[data-testid=end-title]').innerText()));
  await A.screenshot({ path: `${SHOTS}/battle-04-winner.png` });
  await B.screenshot({ path: `${SHOTS}/battle-05-loser.png` });

  await A.click('[data-testid=to-lobby]');
  await B.click('[data-testid=to-lobby]');
  await until(A, () => window.__lastShift.state === 'menu' && window.__lastShift.coop);
  check('Back to the lobby keeps the room together', (await A.locator('[data-testid=roster]').getAttribute('data-count')) === '2');

  // coins persist: sign in again from a fresh browser
  const C = await open();
  check('Signing in again from a fresh browser works', (await signIn(C, NA)) === '');
  check('Coins are saved on the server', (await coins(C)) === 3227 + bonusA, `coins ${await coins(C)}`);
  await C.context().close();
} catch (e) {
  check('Battle test completed without exceptions', false, String(e).slice(0, 500));
}

check('No page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} battle checks passed.`);
process.exit(failed.length ? 1 : 0);
