// Battle economy: entry prices per map, prizes by place (never more than was paid in), practice
// battles, the Season 1 fresh start, escalating call-in prices and prestige titles.
// Pure checks against the shared rules plus the server's season reset on a copy of a database.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AMMO, BATTLE_ENTRY, BET_OPTIONS, entryFor, VESTS, armorHit, bonusCap, callPrice, createApp, prizesFor } from '../server-dist/app.mjs';

const results = [];
const check = (name, ok, info = '') => {
  results.push(ok);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};

check('The big maps have an entry price', ['canyon', 'frost', 'ember'].every((f) => BATTLE_ENTRY[f] > 0), JSON.stringify(BATTLE_ENTRY));
check('Ember Island costs 3,000 and 1st place in a 1v1 wins 6,000', BATTLE_ENTRY.ember === 3000 && prizesFor(2, 3000)[0] === 6000);
let never = true;
for (const f of Object.keys(BATTLE_ENTRY))
  for (let n = 1; n <= 4; n++) {
    const p = prizesFor(n, BATTLE_ENTRY[f]);
    if (p.length !== n || p.reduce((a, b) => a + b, 0) > n * BATTLE_ENTRY[f]) never = false;
  }
check('Prizes never add up to more than everyone paid in (no farming)', never);
check('Outskirts Farm and Ghost Town are free to play', entryFor('farm') === 0 && entryFor('town') === 0 && entryFor('ember') === 3000);
check('On the free maps the host can bet up to 1,000 (no more)', entryFor('town', 1000) === 1000 && entryFor('farm', 5000) === 0 && Math.max(...BET_OPTIONS) === 1000 && entryFor('ember', 1000) === 3000);
check('A 1v1 bet: the winner doubles it', prizesFor(2, 1000, 'farm').join(',') === '2000,0');
check('3 or 4 players: the winner doubles, runners-up get their bet back', prizesFor(3, 500, 'town').join(',') === '1000,500,0' && prizesFor(4, 500, 'town').join(',') === '1000,500,500,0');
check('3 players: 1st doubles, 2nd gets the entry back, 3rd gets nothing', prizesFor(3, 1000).join(',') === '2000,1000,0');
check('4 players: 2.2× / 1.3× / 0.5× / nothing', prizesFor(4, 1000).join(',') === '2200,1300,500,0');
check('Bonuses are capped by the entry (and 100)', bonusCap(250) === 50 && bonusCap(3000) === 100 && bonusCap(0) === 0);
check('The same call-in costs 50% more each time in a match', [0, 1, 2].map((n) => callPrice(40, n)).join(',') === '40,60,90');

// ---------------------------------------------------------------- special rounds against armour
const hitWith = (ammo, armor, dmg, hp = 100) => { const st = { armor, plates: armor > 0, helm: 0 }; return armorHit(st, armor ? VESTS['armor-plate'] : null, null, dmg, hp, '', ammo ? AMMO[ammo] : null); };
check('Hollow points do +25% to a player with no armour', Math.round(hitWith('hp', 0, 40).health) === 50);
check('…but armour soaks more of them', hitWith('hp', 100, 40).health < hitWith(null, 100, 40).health);
check('Armour-piercing goes through armour', hitWith('ap', 100, 40).health > hitWith(null, 100, 40).health);
check('…and ceramic plates can’t stop an armour-piercing kill shot', hitWith('ap', 100, 400).health >= 100 && hitWith(null, 100, 400).saved === true);
check('Every special round has a drawback', Object.values(AMMO).every((a) => a.con && (a.dmg < 1 || a.armorSoak > 1 || a.mag < 1 || a.rate > 1 || a.tracer)));

// ---------------------------------------------------------------- the season reset
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-season-'));
// an old database from before the reset (no reset flag yet)
const db0 = new DatabaseSync(path.join(dir, 'lastshift.db'));
db0.exec(`CREATE TABLE game_profiles (user_id TEXT PRIMARY KEY, coins INTEGER NOT NULL DEFAULT 100, wins INTEGER NOT NULL DEFAULT 0, owned TEXT NOT NULL DEFAULT '[]', equipped TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL);
  CREATE TABLE game_stats (user_id TEXT PRIMARY KEY, data TEXT NOT NULL DEFAULT '{}');`);
db0.prepare('INSERT INTO game_profiles VALUES (?, ?, ?, ?, ?, ?)').run('bro', 190000, 40, JSON.stringify(['wpn-arc', 'armor-plate']), JSON.stringify({ armor: 'armor-plate', fav: 'arc', mastery: { arc: 30 } }), Date.now());
db0.prepare('INSERT INTO game_profiles VALUES (?, ?, ?, ?, ?, ?)').run('janko', 3, 12, JSON.stringify(['wpn-arc']), JSON.stringify({ fav: 'arc' }), Date.now());
db0.prepare('INSERT INTO game_stats VALUES (?, ?)').run('bro', JSON.stringify({ kills: 99 }));
db0.close();
createApp(dir);
createApp(dir); // only once
const db = new DatabaseSync(path.join(dir, 'lastshift.db'));
const row = (id) => db.prepare('SELECT coins, wins, owned, equipped FROM game_profiles WHERE user_id = ?').get(id);
const bro = row('bro'), me = row('janko');
check('The fresh start puts everyone on 3,000 coins', bro.coins === 3000 && me.coins === 3000, `bro ${bro.coins}, janko ${me.coins}`);
check('…with nothing owned or equipped (no railgun, no armour, no mastery)', bro.owned === '[]' && bro.equipped === '{}' && me.owned === '[]');
check('…and no wins or stats', bro.wins === 0 && db.prepare('SELECT COUNT(*) n FROM game_stats').get().n === 0);
check('The old profiles are kept in a backup table', db.prepare("SELECT coins FROM game_profiles_s0 WHERE user_id = 'bro'").get().coins === 190000);
check('The reset is in the coin ledger, once', db.prepare("SELECT COUNT(*) n FROM game_ledger WHERE reason = 'season reset'").get().n === 2);
db.close();

// ---------------------------------------------------------------- the +2,000 top-up where the 1,000-coin reset already ran
const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-topup-'));
createApp(dir2);
const d2 = new DatabaseSync(path.join(dir2, 'lastshift.db'));
d2.exec("DELETE FROM game_meta WHERE key = 'topup:season1-3000'"); // as if the server ran the old (1,000) version
for (const id of ['bro', 'janko']) d2.prepare('INSERT INTO auth_users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)').run(id, `${id}@x.test`, 'x', Date.now());
d2.prepare('INSERT INTO game_profiles (user_id, coins, created_at) VALUES (?, ?, ?)').run('bro', 1000, Date.now());
d2.prepare('INSERT INTO game_profiles (user_id, coins, created_at) VALUES (?, ?, ?)').run('janko', 400, Date.now());
d2.close();
createApp(dir2);
createApp(dir2);
const d3 = new DatabaseSync(path.join(dir2, 'lastshift.db'));
const c = (id) => d3.prepare('SELECT coins FROM game_profiles WHERE user_id = ?').get(id).coins;
check('Players already reset to 1,000 get +2,000 once', c('bro') === 3000 && c('janko') === 2400, `bro ${c('bro')}, janko ${c('janko')}`);
d3.close();

console.log(`\n${results.filter(Boolean).length}/${results.length} economy checks passed.`);
process.exit(results.every(Boolean) ? 0 : 1);
