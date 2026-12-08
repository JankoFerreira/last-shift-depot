// The one-time repair for the removed mastery skip: kills after a skip are kept, the skipped
// bands are taken back, camos above the real level come off, and the coins are refunded. Once only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server-dist/app.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-repair-'));
createApp(dir); // creates the tables
const db = new DatabaseSync(path.join(dir, 'lastshift.db'));
db.exec('PRAGMA foreign_keys = OFF');
const now = Date.now();
const add = (id, coins, equipped, skips) => {
  db.prepare('INSERT INTO game_profiles (user_id, coins, equipped, created_at) VALUES (?, ?, ?, ?)').run(id, coins, JSON.stringify(equipped), now);
  for (const [gun, price] of skips) db.prepare('INSERT INTO game_ledger (user_id, delta, reason, at) VALUES (?, ?, ?, ?)').run(id, -price, `mastery:${gun}`, now);
};
// brother: skipped Arc to Bronze (150) then Silver (300), then earned 7 real kills (25 + 7 = 32)
add('bro', 1000, { mastery: { arc: 32, rifle: 12 }, gcamo: { arc: 2, rifle: 1 } }, [['arc', 150], ['arc', 300]]);
// someone who skipped to Bronze and then levelled to Silver for real (10 + 18 = 28)
add('pal', 0, { mastery: { phantom: 28 }, gcamo: { phantom: 2 } }, [['phantom', 150]]);
// someone who never skipped
add('fair', 50, { mastery: { arc: 40 }, gcamo: { arc: 2 } }, []);
db.close();

createApp(dir); // the repair runs on start-up
createApp(dir); // and must not run twice
const db2 = new DatabaseSync(path.join(dir, 'lastshift.db'));
const get = (id) => { const r = db2.prepare('SELECT coins, equipped FROM game_profiles WHERE user_id = ?').get(id); return { coins: r.coins, ...JSON.parse(r.equipped) }; };
const results = [];
const check = (name, ok, info = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`); };
const bro = get('bro'), pal = get('pal'), fair = get('fair');
check('Skipped levels are taken back, real kills after the skip are kept', bro.mastery.arc === 7, `arc ${bro.mastery.arc}`);
check('A camo that was only skipped to comes off', bro.gcamo.arc === undefined, JSON.stringify(bro.gcamo));
check('Other guns are untouched', bro.mastery.rifle === 12 && bro.gcamo.rifle === 1);
check('The coins paid for skips are refunded once', bro.coins === 1450, `coins ${bro.coins}`);
check('Earned levels survive (skipped Bronze, earned Silver → stays Bronze)', pal.mastery.phantom === 18 && pal.gcamo.phantom === 1 && pal.coins === 150, JSON.stringify(pal));
check('Players who never skipped are untouched', fair.mastery.arc === 40 && fair.gcamo.arc === 2 && fair.coins === 50);
const left = db2.prepare("SELECT COUNT(*) n FROM game_ledger WHERE reason LIKE 'mastery:%'").get().n;
check('Skip payments are marked as undone in the ledger', left === 0);
console.log(`\n${results.filter(Boolean).length}/${results.length} repair checks passed.`);
process.exit(results.every(Boolean) ? 0 : 1);
