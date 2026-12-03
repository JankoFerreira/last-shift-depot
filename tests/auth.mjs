// Shared sign-in helpers: drive the real Ferion Login Kit screen.
export const PASSWORD = 'shift-test-1';
export const emailFor = (name) => `${name.toLowerCase().replace(/[^a-z0-9]/g, '')}@test.lastshift`;

async function openLogin(page) {
  if (!(await page.locator('[data-testid=open-login]').count())) await page.click('[data-testid=mode-coop]');
  await page.click('[data-testid=open-login]');
  await page.waitForSelector('[data-testid=login] input[type=email]');
}

/** Create a new profile through the Login Kit form and wait until the game server knows us. */
export async function signUp(page, name, password = PASSWORD) {
  await openLogin(page);
  const tab = page.locator('[data-testid=login] button[type=button]:has-text("Create account")');
  if (await tab.count()) await tab.click(); // the very first profile gets a setup screen with no tabs
  await page.fill('[data-testid=login] input[autocomplete=name]', name);
  await page.fill('[data-testid=login] input[type=email]', emailFor(name));
  await page.fill('[data-testid=login] input[type=password]', password);
  await page.click('[data-testid=login] button.fa-primary');
  await page.waitForSelector('[data-testid=coins]', { timeout: 20000 });
}

/** Sign in to an existing profile. Resolves to the error text shown, or '' on success. */
export async function signIn(page, name, password = PASSWORD) {
  await openLogin(page);
  await page.fill('[data-testid=login] input[type=email]', emailFor(name));
  await page.fill('[data-testid=login] input[type=password]', password);
  await page.click('[data-testid=login] button.fa-primary');
  const r = await Promise.race([
    page.waitForSelector('[data-testid=coins]', { timeout: 20000 }).then(() => ''),
    page.waitForSelector('[data-testid=login] .fa-error, [data-testid=login] [role=alert]', { timeout: 20000 }).then((e) => e.innerText()),
  ]);
  return r;
}
