const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const {chromium, expect} = require('playwright/test');

test('portal autofill reads local profiles when Chrome retains the 1.5 storage restriction', async t => {
  const extension = path.resolve(__dirname, '../extension');
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  t.after(() => context.close());
  const fixture = readFileSync(path.join(__dirname, 'booking.html'), 'utf8');
  await context.route(/^https?:\/\//, route => route.request().resourceType() === 'document'
    ? route.fulfill({contentType: 'text/html', body: fixture}) : route.abort());

  const registry = await context.newPage();
  await registry.goto('chrome://extensions');
  const id = await registry.locator('extensions-item').filter({hasText: 'chandra_ttd_auto_fill'}).getAttribute('id');
  const popup = await context.newPage();
  const origin = `chrome-extension://${id}`;
  await popup.goto(`${origin}/popup.html`);
  const first = {name: 'Asha Example', gender: 'Female', age: '42', idType: 'Aadhaar', idNumber: '000000000123'};
  const second = {...first, name: 'Ravi Example', idNumber: '000000000004'};
  const encrypted = {version: 1, ciphertext: 'opaque-record-from-old-installation'};
  await popup.evaluate(async ({first, encrypted}) => {
    await chrome.storage.local.setAccessLevel({accessLevel: 'TRUSTED_CONTEXTS'});
    await chrome.storage.local.set({pilgrims: [first], pilgrimVault: encrypted});
  }, {first, encrypted});
  await popup.reload();
  await expect(popup.getByRole('textbox', {name: 'Full name'})).toHaveValue(first.name);
  await expect(popup.locator('input[type=password]')).toHaveCount(0);
  const fromPopup = await popup.evaluate(() => chrome.runtime.sendMessage({type: 'pilgrims.read'}).catch(() => null));
  assert.ok(fromPopup == null, 'only the top-frame booking content script can use the relay');

  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const worlds = [];
  cdp.on('Runtime.executionContextCreated', ({context}) => worlds.push(context));
  await cdp.send('Runtime.enable');
  await page.goto('https://ttdevasthanams.ap.gov.in/test/rows');
  const guide = page.locator('[data-ttd-pilgrim-guide]');
  await expect(guide).toBeVisible();
  const {id: contextId} = worlds.find(world => world.origin === origin);
  async function evaluateInContent(expression) {
    const result = await cdp.send('Runtime.evaluate', {contextId, expression, awaitPromise: true, returnByValue: true});
    assert.equal(result.exceptionDetails, undefined);
    return result.result.value;
  }
  assert.equal(await evaluateInContent("chrome.storage.local.get('pilgrims').then(() => 'allowed', () => 'denied')"), 'denied');
  const request = "chrome.runtime.sendMessage({type: 'pilgrims.read'})";
  assert.deepEqual(await evaluateInContent(request), {enabled: true, pilgrims: [first]});
  const row = page.locator('#booking tbody tr');
  await row.first().locator('[name=pilgrimName]').pressSequentially('a');
  await expect(row.first().locator('[name=idNumber]')).toHaveValue(first.idNumber);

  // A profile edit must reach a tab opened before the change, even with local storage events restricted.
  await page.locator('#booking').evaluate(form => form.setAttribute('onpaste', 'return false'));
  await popup.evaluate(person => chrome.storage.local.set({pilgrims: [person]}), second);
  await expect.poll(async () => {
    const {nodes} = await cdp.send('Accessibility.getFullAXTree');
    return nodes.some(node => node.role.value === 'rowheader' && node.name.value === second.name);
  }).toBe(true);
  await page.evaluate(() => appendPilgrim());
  await row.last().locator('[name=pilgrimName]').pressSequentially('r');
  await expect(row.last().locator('[name=idNumber]')).toHaveValue(second.idNumber);
  await popup.locator('#enabled').uncheck();
  await expect(guide).toHaveCount(0);
  assert.deepEqual(await evaluateInContent(request), {enabled: false, pilgrims: []});
  await popup.locator('#enabled').check();
  await expect(guide).toBeVisible();
  assert.deepEqual(await popup.evaluate(async () => (await chrome.storage.local.get('pilgrimVault')).pilgrimVault), encrypted);
});
