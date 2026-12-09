// The store's 3D preview: it draws the operator and guns, tries items on when you hover them,
// turns when dragged, and goes away cleanly (needs the Node server: npm run build && npm run preview).
import { signUp } from './auth.mjs';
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
  args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const errors = [];
// a screenshot of the 3D stage: its PNG size says how much is drawn, and its bytes change when the model does
const ink = async (page) => {
  const buf = await page.locator('.sp-stage').screenshot();
  return { n: buf.length, sig: buf.toString('base64') };
};

try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 820 } });
  const A = await ctx.newPage();
  A.on('pageerror', (e) => errors.push(String(e)));
  A.on('console', (m) => m.type() === 'error' && !/favicon|401|403/.test(m.text()) && errors.push(m.text()));
  await A.goto(`${URL}?test=1`);
  await A.waitForFunction(() => !!window.__lastShift);
  await signUp(A, 'Prev' + Math.random().toString(36).slice(2, 6));
  await A.click('[data-testid=open-store]');
  await A.waitForSelector('[data-testid=store-preview-canvas]');
  await sleep(2500);
  const op = await ink(A);
  check('The skins tab shows a 3D operator', op.n > 15000, `${op.n} bytes`);
  await A.screenshot({ path: `${SHOTS}/preview-01-operator.png` });

  // hover a skin: the operator wears it before you buy it
  await A.locator('[data-testid=item-skin-desert]').hover();
  await sleep(1500);
  await A.screenshot({ path: `${SHOTS}/preview-02-tryon.png` });
  check('Hovering a skin tries it on', /Desert|desert/i.test(await A.locator('[data-testid=store-preview]').innerText()), (await A.locator('.sp-caption small').innerText()));

  // armour and a gold title
  await A.click('[data-testid=store-tab-armor]');
  const vest = A.locator('[data-testid^=item-]').first();
  await vest.click({ position: { x: 10, y: 10 } });
  await A.locator('[data-testid^=item-]').nth(3).hover();
  await sleep(1500);
  await A.screenshot({ path: `${SHOTS}/preview-03-armour.png` });
  check('Armour shows on the preview', /·/.test(await A.locator('.sp-caption small').innerText()), await A.locator('.sp-caption small').innerText());
  await A.click('[data-testid=store-tab-title]');
  await A.locator('[data-testid^=item-]').last().hover();
  await sleep(800);
  check('A title shows above the name', (await A.locator('[data-testid=preview-title]').count()) === 1);

  // guns: gun skins switch to the gun view; dragging turns it
  await A.click('[data-testid=store-tab-gunskin]');
  await sleep(1500);
  check('Gun skins show the gun', (await A.locator('[data-testid=preview-gun]').count()) === 1, await A.locator('[data-testid=preview-gun]').innerText().catch(() => ''));
  await A.locator('.store-main [data-testid^=item-]').nth(2).hover();
  await sleep(1500);
  await A.screenshot({ path: `${SHOTS}/preview-04-gunskin.png` });
  const before = await ink(A);
  const box = await A.locator('[data-testid=store-preview-canvas]').boundingBox();
  await A.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await A.mouse.down();
  await A.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 40, { steps: 6 });
  await A.mouse.up();
  await sleep(1200);
  const after = await ink(A);
  check('Dragging turns the model', after.sig !== before.sig);

  // upgrades: hovering a scope puts it on the gun
  await A.click('[data-testid=store-tab-att]');
  await sleep(1200);
  const plain = await ink(A);
  await A.locator('[data-testid$=-scope-4]').first().hover();
  await sleep(1500);
  const scoped = await ink(A);
  await A.screenshot({ path: `${SHOTS}/preview-05-scope.png` });
  check('Hovering an attachment fits it on the preview gun', scoped.n !== plain.n, `${plain.n} → ${scoped.n}`);
  await A.click('[data-testid=store-tab-mastery]');
  await A.locator('.m-wrap').nth(4).hover();
  await sleep(1500);
  await A.screenshot({ path: `${SHOTS}/preview-06-mastery.png` });
  check('Locked mastery camos can be previewed', /Mastery camo/.test(await A.locator('.sp-caption small').innerText()));

  // leaving the store throws the preview away
  await A.click('[data-testid=store-close]');
  await sleep(500);
  check('Closing the store removes the preview', (await A.locator('[data-testid=store-preview-canvas]').count()) === 0);
  check('No errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  check('Run finished', false, String(e).slice(0, 300));
}
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} preview checks passed`);
process.exit(failed.length ? 1 : 0);
