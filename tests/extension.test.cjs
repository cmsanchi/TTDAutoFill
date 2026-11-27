const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { chromium, expect } = require('playwright/test');

const extension = path.resolve(__dirname, '../extension');
const fixture = readFileSync(path.join(__dirname, 'booking.html'), 'utf8');
const gruhasthaFixture = readFileSync(path.join(__dirname, 'gruhastha.html'), 'utf8');
const origin = 'https://ttdevasthanams.ap.gov.in';
const pilgrims = [
  { name: 'Mira Example', age: '32', gender: 'Female', idNumber: '000014720123' },
  { name: 'Dev Sample', age: '49', gender: 'Male', idNumber: '000059630456' },
];
const groupedNumbers = ['0000 1472 0123', '0000 5963 0456'];

test('Chrome extension with local booking fixtures', { timeout: 90000 }, async t => {
  const context = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  t.after(() => context.close());

  // All HTTPS/HTTP navigations, including the booking hostname, terminate inside this test.
  await context.route(/^https?:\/\//, route => {
    if (route.request().resourceType() !== 'document') return route.abort();
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith('/slot-booking')) {
      return route.fulfill({contentType: 'text/html', body: '<main><h2>Slots</h2><button>1</button><input placeholder="No. of Additional Laddus"><input placeholder="Hundi Offerings"></main>'});
    }
    const floatingLayout = /^\/(virtual-seva|spat)\//.test(pathname) ||
      (pathname.endsWith('/pilgrim-details') || pathname.endsWith('/seva-dip-form'));
    return route.fulfill({ contentType: 'text/html; charset=utf-8', body: floatingLayout ? gruhasthaFixture : fixture });
  });
  const registry = await context.newPage();
  await registry.goto('chrome://extensions');
  const manifest = JSON.parse(readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
  const entry = registry.locator('extensions-item').filter({ hasText: manifest.name });
  const extensionId = await entry.getAttribute('id', { timeout: 8000 });
  let popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/${manifest.action.default_popup}`);
  popup.on('dialog', dialog => dialog.accept());
  const page = await context.newPage();
  const rows = page.locator('#booking tbody tr');
  const field = (index, name) => rows.nth(index).locator(`[name="${name}"]`);
  const saved = () => popup.evaluate(() => chrome.storage.local.get({pilgrims: [], enabled: true}));
  const replaceSaved = pilgrims => popup.evaluate(records => chrome.storage.local.set({pilgrims: records}), pilgrims);

  async function showCard(index) {
    const input = popup.locator('[name=name]').nth(index);
    if (!await input.isVisible()) {
      await input.locator('xpath=ancestor::details[1]').locator('summary').click();
    }
  }

  async function editProfile(index, profile) {
    await showCard(index);
    for (const [key, value] of Object.entries(profile)) {
      const control = popup.locator(`[name="${key}"]`).nth(index);
      if (key === 'gender') await control.selectOption(value);
      else await control.fill(value);
    }
  }

  async function assertRow(index, pilgrim) {
    await expect(field(index, 'pilgrimName')).toHaveValue(pilgrim.name);
    await expect(field(index, 'age')).toHaveValue(pilgrim.age);
    await expect(field(index, 'gender')).toHaveValue(pilgrim.gender === 'Female' ? 'F' : 'M');
    await expect(field(index, 'idProofType')).toHaveValue('A');
    await expect(field(index, 'idNumber')).toHaveValue(pilgrim.idNumber);
  }

  // The extension's controls live in a closed shadow root and are exposed to assistive technology.
  const session = await context.newCDPSession(page);
  async function accessibleButton(pattern) {
    const { nodes } = await session.send('Accessibility.getFullAXTree');
    return nodes.find(node => node.role?.value === 'button' && pattern.test(node.name?.value ?? ''));
  }

  async function clickAccessibleButton(pattern) {
    await expect.poll(async () => !!await accessibleButton(pattern)).toBe(true);
    const button = await accessibleButton(pattern);
    const { model } = await session.send('DOM.getBoxModel', { backendNodeId: button.backendDOMNodeId });
    const [left, top, , , right, bottom] = model.content;
    await page.mouse.click((left + right) / 2, (top + bottom) / 2);
  }

  async function guideNodes() {
    const { root } = await session.send('DOM.getDocument');
    const { nodeId } = await session.send('DOM.querySelector', {
      nodeId: root.nodeId, selector: '[data-ttd-pilgrim-guide]',
    });
    if (!nodeId) return [];
    const { nodes } = await session.send('Accessibility.queryAXTree', { nodeId });
    return nodes.filter(node => !node.ignored);
  }

  async function referenceRows() {
    const nodes = await guideNodes();
    const names = new Map(nodes.map(node => [node.nodeId, node.name?.value]));
    return nodes.filter(node => node.role.value === 'row').map(row => row.childIds.map(id => names.get(id)));
  }

  await t.test('the editor opens directly and preserves encrypted records left by a later version', async () => {
    await expect(popup.locator('[name=name]')).toBeEditable();
    await expect(popup.locator('input[type=password]')).toHaveCount(0);
    const encrypted = {version: 1, salt: 'synthetic-salt', iv: 'synthetic-iv', ciphertext: 'opaque-test-data'};
    await popup.evaluate(record => chrome.storage.local.set({pilgrimVault: record}), encrypted);
    await popup.reload();
    await expect(popup.locator('[name=name]')).toBeEditable();
    await expect(popup.locator('[name=name]')).toHaveValue('');
    await popup.getByRole('button', { name: 'Save pilgrim', exact: true }).click();
    await expect(popup.locator('#status')).toContainText('0 pilgrims saved');
    const stored = await popup.evaluate(() => chrome.storage.local.get(['pilgrims', 'pilgrimVault']));
    assert.deepEqual(stored, {pilgrims: [], pilgrimVault: encrypted});
    await popup.reload();
  });

  await t.test('the empty saved-pilgrim list links back to the editor', async () => {
    await popup.getByRole('button', { name: 'View all pilgrims' }).click();
    await expect(popup.getByText('No pilgrims saved yet.')).toBeVisible();
    await popup.getByRole('button', { name: 'Back to editor' }).click();
    await expect(popup.getByRole('button', { name: 'Save pilgrim', exact: true })).toBeVisible();
  });

  await t.test('save two profiles with visible, 12-digit Aadhaar numbers, reopen and edit', async () => {
    await editProfile(0, pilgrims[0]);
    const number = popup.getByRole('textbox', { name: /aadhaar/i });
    await expect(number).toHaveCount(1);
    const showsWholeNumber = await number.evaluate(input =>
      input.tagName === 'INPUT' && input.scrollWidth <= input.clientWidth);
    assert.ok(showsWholeNumber, 'all twelve digits are visible together in one line');
    await expect(popup.locator('select[name=idType]')).toHaveCount(0);
    assert.deepEqual(await popup.locator('[name=gender] option').evaluateAll(options =>
      options.map(option => option.value).filter(Boolean).sort()), ['Female', 'Male']);
    for (const invalid of ['', '1234', '00000000012X']) {
      await number.fill(invalid);
      await popup.locator('#save').click();
      await expect(number).toBeFocused();
      assert.equal((await saved()).pilgrims?.length ?? 0, 0);
    }
    await number.fill(pilgrims[0].idNumber);
    await popup.locator('#add-pilgrim').click();
    await editProfile(1, pilgrims[1]);
    await popup.locator('#save').click();
    await expect.poll(async () => (await saved()).pilgrims?.map(person => person.idNumber))
      .toEqual(pilgrims.map(person => person.idNumber));
    await popup.reload();
    await expect(popup.locator('[name=name]').nth(1)).toHaveValue(pilgrims[1].name);
    await expect(number.first()).toHaveValue(pilgrims[0].idNumber);
    await editProfile(0, { age: '33' });
    await popup.locator('#save').click();
    await expect.poll(async () => String((await saved()).pilgrims[0].age)).toBe('33');
  });

  await t.test('view all pilgrims shows saved details and preserves an unsaved edit', async () => {
    const records = (await saved()).pilgrims;
    await editProfile(0, { name: 'Unsaved Example' });
    await popup.getByRole('button', { name: 'View all pilgrims' }).click();
    const list = popup.getByRole('listitem');
    await expect(list).toHaveCount(records.length);
    for (const [index, person] of records.entries()) {
      const item = list.nth(index);
      await expect(item.getByRole('heading')).toHaveText(person.name);
      for (const detail of [person.age, person.gender, 'Aadhaar number', groupedNumbers[index]]) {
        await expect(item).toContainText(detail);
      }
    }
    assert.deepEqual((await saved()).pilgrims, records);
    await popup.getByRole('button', { name: 'Back to editor' }).click();
    await expect(popup.locator('[name=name]').first()).toHaveValue('Unsaved Example');
    await editProfile(0, { name: records[0].name });
  });

  await t.test('a first letter typed while Chrome is loading profiles still matches its row', async () => {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    await worker.evaluate(() => {
      const store = chrome.storage.local;
      const original = store.get;
      const gate = new Promise(resolve => { self.resumeProfileRead = resolve; });
      store.get = async function(keys) {
        store.get = original;
        await gate;
        return original.call(store, keys);
      };
    });
    try {
      await page.goto(`${origin}/test/first-letter`);
      await field(0, 'pilgrimName').pressSequentially('d');
      await expect(field(0, 'pilgrimName')).toHaveValue('d');
    } finally {
      await worker.evaluate(() => { self.resumeProfileRead(); delete self.resumeProfileRead; });
    }
    await assertRow(0, pilgrims[1]);
  });

  await t.test('only typing a pilgrim name fills its row, in any order, including new rows', async () => {
    await page.goto(`${origin}/test/rows`);
    await page.locator('#contact-name').fill('m');
    await field(0, 'pilgrimName').focus();
    await page.waitForTimeout(300);
    await expect(field(0, 'pilgrimName')).toHaveValue('');
    await expect(field(0, 'idNumber')).toHaveValue('');
    await field(0, 'pilgrimName').pressSequentially('d');
    await assertRow(0, pilgrims[1]);
    await field(0, 'age').fill('40');
    await field(0, 'idNumber').fill('');
    await page.evaluate(() => appendPilgrim());
    await expect(field(1, 'pilgrimName')).toHaveValue('');
    await field(1, 'pilgrimName').pressSequentially('m');
    await assertRow(1, { ...pilgrims[0], age: '33' });
    await expect(field(0, 'age')).toHaveValue('40');
    await expect(field(0, 'idNumber')).toHaveValue('');
    await expect(page.locator('#contact-name')).toHaveValue('m');
    await expect(page.locator('#declaration')).not.toBeChecked();
    assert.equal(await page.locator('body').getAttribute('data-submitted'), null);
  });

  await t.test('Virtual Seva matches a Gruhastha row without filling general details or another row', async () => {
    await page.goto(`${origin}/virtual-seva/pilgrim-details?section=slot-booking`);
    await expect(page.locator('[data-ttd-pilgrim-guide]')).toBeVisible();
    const general = page.locator('#general input');
    const values = controls => controls.evaluateAll(inputs => inputs.map(input => input.value));
    await general.first().pressSequentially('d');
    const people = page.locator('#rows > div');
    const second = people.nth(1).locator('input, select');
    await second.first().pressSequentially('d');
    await expect.poll(() => values(second)).toEqual([
      pilgrims[1].name, pilgrims[1].age, 'M', 'A', pilgrims[1].idNumber,
    ]);
    assert.deepEqual(await values(people.first().locator('input, select')), ['', '', '', '', '']);
    assert.deepEqual(await values(general), ['d', '', '', '', '', '']);

    await page.goto(`${origin}/virtual-seva/contact-details`);
    await page.locator('#people .section-title').evaluate(heading => { heading.textContent = 'Emergency Contact Details'; });
    await second.first().pressSequentially('d');
    await page.waitForTimeout(300);
    await expect(page.locator('[data-ttd-pilgrim-guide]')).toHaveCount(0);
    assert.deepEqual(await values(second), ['d', '', '', '', '']);
  });

  for (const flow of ['virtual-seva', 'spat', 'apd', 'arjitha-seva', 'sed', 'accommodation', 'agp', 'pld', 'ssdpat', 'infant-darshan', 'seva-dip']) {
    const numericAge = ['spat', 'sed', 'accommodation', 'ssdpat'].includes(flow);
    const prefix = flow === 'sed' ? '' : '/' + flow;
    await t.test(`${flow} guides the selected row through trusted entry and both dropdowns`, async () => {
      if (['apd', 'arjitha-seva', 'sed', 'accommodation'].includes(flow)) {
        await page.goto(`${origin}${prefix}/slot-booking?section=pilgrim-details&flowIdentifier=${flow}&flow=${flow}`);
        await page.getByPlaceholder('Hundi Offerings').pressSequentially('d');
        await page.waitForTimeout(150);
        await expect(page.locator('[data-ttd-pilgrim-guide]')).toHaveCount(0);
      }
      await page.goto(`${origin}${prefix}/${flow === 'seva-dip' ? 'seva-dip-form' : 'pilgrim-details'}?flowIdentifier=${flow}&layout=custom`);
      await expect(page.locator('[data-ttd-pilgrim-guide]')).toBeVisible();
      const person = pilgrims[1];
      const rows = page.locator('.grid-container > div');
      const second = numericAge ? rows.nth(3) : rows.nth(1);
      const name = second.locator(numericAge ? '[name=fname]' : '[name=name]');
      const age = second.locator('[name=age]');
      const gender = second.locator('[name=gender]');
      const proof = second.locator(numericAge ? '[name=photoIdType]' : '[name=idType]');
      const number = second.locator(numericAge ? '[name=idProofNumber]' : '[name=idNumber]');
      await name.pressSequentially(person.name[0]);
      await expect(name).toHaveAttribute('data-ttd-guide-field', '');
      await expect(name).toHaveValue(person.name[0]);
      assert.deepEqual(await name.evaluate(input => [input.selectionStart, input.selectionEnd]), [1, 1]);
      assert.equal(await accessibleButton(/^Start guide$/), undefined);
      await context.grantPermissions(['clipboard-write'], {origin});
      const pastePrepared = async () => {
        await expect.poll(async () => (await guideNodes()).map(node => node.name?.value).join(' ')).toContain('Copied.');
        await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
      };
      await clickAccessibleButton(numericAge ? /^Auto-copy this pilgrim$/ : /^Copy value$/);
      await pastePrepared();
      await expect(age).toHaveAttribute('data-ttd-guide-field', '');
      await expect(proof).toBeDisabled();
      if (numericAge) {
        await expect.poll(async () => (await guideNodes()).map(node => node.name?.value).join(' ')).toContain('Type this value');
        assert.equal(await accessibleButton(/^Copy value$/), undefined);
        await age.pressSequentially(person.age);
      } else {
        await clickAccessibleButton(/^Copy value$/);
        await pastePrepared();
      }
      await expect(gender).toHaveAttribute('data-ttd-guide-field', '');
      await gender.click();
      await second.getByText(person.gender, {exact: true}).click();
      await expect(proof).toHaveAttribute('data-ttd-guide-field', '');
      await expect(number).toBeDisabled();
      await proof.click();
      await second.getByText('Aadhaar Card', {exact: true}).click();
      await expect(number).toHaveAttribute('data-ttd-guide-field', '');
      await expect.poll(async () => (await guideNodes()).map(node => node.name?.value).join(' ')).toContain(groupedNumbers[1]);
      if (numericAge) await pastePrepared();
      else await number.pressSequentially(person.idNumber);
      await expect(page.locator('[data-ttd-guide-field]')).toHaveCount(0);
      const values = controls => controls.evaluateAll(inputs => inputs.map(input => input.value));
      assert.deepEqual(await values(second.locator('input')), [person.name, person.age, person.gender, 'Aadhaar Card', person.idNumber]);
      assert.deepEqual(await values(rows.first().locator('input')), ['', '', '', '', '']);
      assert.deepEqual(await values(page.locator('#general input')), ['', '', '', '', '', '']);
      await context.clearPermissions();
    });
  }

  await t.test('older pilgrim page waits for the proof choice before filling the ID', async () => {
    await page.goto(origin + '/old-pilgrim-details');
    await page.evaluate(() => {
      const row = '<div><input name="fname"><input name="age" type="number"><button type="button" role="menu">Select</button><button type="button" role="menu">Select</button><input name="idProofNumber"></div>';
      document.body.innerHTML = '<main>' + row + row + '</main>';
      for (const group of document.querySelectorAll('main > div')) {
        const menus = group.querySelectorAll('button');
        menus[0].onclick = () => { menus[0].textContent = 'Male'; };
        menus[1].onclick = () => { menus[1].textContent = 'Aadhaar Card'; };
      }
    });
    const row = page.locator('main > div').last();
    await row.locator('[name=fname]').pressSequentially('d');
    await expect(row.locator('[name=fname]')).toHaveValue(pilgrims[1].name);
    await expect(row.locator('[name=age]')).toHaveValue(pilgrims[1].age);
    await expect(row.locator('[name=idProofNumber]')).toHaveValue('');
    await row.locator('button').first().click();
    await row.locator('button').last().click();
    await expect(row.locator('[name=idProofNumber]')).toHaveValue(pilgrims[1].idNumber);
    await expect(page.locator('main > div').first().locator('[name=fname]')).toHaveValue('');
  });

  await t.test('the portal guide follows pilgrim fields onto a new route and closes when the form leaves', async () => {
    await page.goto(`${origin}/spat/pilgrim-details`);
    await page.evaluate(() => {
      const form = document.querySelector('#people');
      form.remove();
      history.pushState(null, '', '/another-service/booking');
      setTimeout(() => document.querySelector('main').append(form), 120);
    });
    const name = page.locator('[name=fname]').last();
    await name.pressSequentially('d');
    await expect(name).toHaveAttribute('data-ttd-guide-field', '');
    await expect.poll(async () => !!await accessibleButton(/^Auto-copy this pilgrim$/)).toBe(true);
    await page.evaluate(() => {
      history.pushState(null, '', '/welcome');
      document.querySelector('#people').remove();
    });
    await expect(page.locator('[data-ttd-pilgrim-guide]')).toHaveCount(0);
  });

  await t.test('Virtual Seva auto-copies three text values with one opt-in per pilgrim', async () => {
    await page.goto(`${origin}/virtual-seva/pilgrim-details?layout=custom`);
    const people = page.locator('.grid-container > div');
    const firstName = people.first().locator('[name=name]');
    const second = people.nth(1);
    const person = pilgrims[1];
    const matchesClipboard = value => page.evaluate(async expected => (await navigator.clipboard.readText()) === expected, value);
    const autoCopy = /^Auto-copy this pilgrim$/i;
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], {origin});
    try {
      await page.evaluate(() => navigator.clipboard.writeText('Clipboard before opt-in'));
      await firstName.pressSequentially('m');
      await expect(firstName).toHaveAttribute('data-ttd-guide-field', '');
      assert.ok(await matchesClipboard('Clipboard before opt-in'));
      await clickAccessibleButton(autoCopy);
      await expect.poll(() => matchesClipboard(pilgrims[0].name)).toBe(true);

      // Moving to a different pilgrim before the first one is finished ends the opt-in.
      const name = second.locator('[name=name]');
      await name.pressSequentially('d');
      await expect(name).toHaveAttribute('data-ttd-guide-field', '');
      await expect.poll(async () => !!await accessibleButton(autoCopy)).toBe(true);
      assert.ok(await matchesClipboard(pilgrims[0].name));
      await clickAccessibleButton(autoCopy);
      async function pastePrepared(field, value) {
        const input = second.locator(`[name=${field}]`);
        await expect(input).toBeFocused();
        await expect.poll(() => matchesClipboard(value)).toBe(true);
        await expect.poll(async () => (await guideNodes()).some(node => node.name?.value?.includes('Copied.'))).toBe(true);
        await page.keyboard.press(process.platform === 'darwin' ? 'Meta+v' : 'Control+v');
        await expect(input).toHaveValue(value);
      }
      await pastePrepared('name', person.name);
      await pastePrepared('age', person.age);
      for (const [field, value] of [['gender', person.gender], ['idType', 'Aadhaar Card']]) {
        const picker = second.locator(`[name=${field}]`);
        await expect(picker).toHaveAttribute('data-ttd-guide-field', '');
        assert.ok(await matchesClipboard(person.age));
        await picker.click();
        await second.getByText(value, {exact: true}).click();
      }
      await pastePrepared('idNumber', person.idNumber);
      await expect(page.locator('[data-ttd-guide-field]')).toHaveCount(0);
      await expect(firstName).toHaveValue('m');
      await page.locator('#rows').evaluate(rows => rows.setAttribute('onpaste', 'return false'));
      await firstName.focus();
      await expect(firstName).toHaveAttribute('data-ttd-guide-field', '');
      assert.equal(await accessibleButton(autoCopy), undefined);
      assert.ok(await matchesClipboard(person.idNumber));
    } finally {
      await context.clearPermissions();
    }
  });

  await t.test('a page-generated input or an unknown name leaves the row alone', async () => {
    await page.goto(`${origin}/test/unknown`);
    const name = field(0, 'pilgrimName');
    await name.evaluate(input => {
      input.value = 'M';
      input.dispatchEvent(new Event('input', {bubbles: true}));
    });
    await page.waitForTimeout(300);
    await expect(name).toHaveValue('M');
    await expect(field(0, 'idNumber')).toHaveValue('');
    await name.fill('Zed');
    await page.waitForTimeout(300);
    await expect(name).toHaveValue('Zed');
    await expect(field(0, 'age')).toHaveValue('');
    await expect(field(0, 'idNumber')).toHaveValue('');
  });

  await t.test('continuing to type keeps the suggested name suffix selected', async () => {
    await page.goto(`${origin}/test/continue-typing`);
    const name = field(0, 'pilgrimName');
    for (const [index, letter] of ['m', 'i', 'r'].entries()) {
      await name.pressSequentially(letter);
      await expect(name).toHaveValue(pilgrims[0].name);
      await expect.poll(() => name.evaluate(input => [input.selectionStart, input.selectionEnd]))
        .toEqual([index + 1, pilgrims[0].name.length]);
    }
    await assertRow(0, { ...pilgrims[0], age: '33' });
  });

  await t.test('changing and clearing a name updates only values supplied by the extension', async () => {
    await page.goto(`${origin}/test/change-person`);
    const name = field(0, 'pilgrimName');
    await name.pressSequentially('m');
    await assertRow(0, { ...pilgrims[0], age: '33' });
    await field(0, 'age').fill('42');
    await name.fill('d');
    await assertRow(0, { ...pilgrims[1], age: '42' });
    await name.fill('');
    await expect(field(0, 'idNumber')).toHaveValue('');
    await expect(field(0, 'idProofType')).toHaveValue('');
    await expect(field(0, 'gender')).toHaveValue('');
    await expect(field(0, 'age')).toHaveValue('42');
    await name.pressSequentially('M');
    await assertRow(0, { ...pilgrims[0], age: '42' });
    await field(0, 'gender').press('ArrowUp');
    await expect(field(0, 'gender')).toHaveValue('M');
    await name.fill('Unknown Traveller');
    await expect(field(0, 'idNumber')).toHaveValue('');
    await expect(field(0, 'idProofType')).toHaveValue('');
    await expect(field(0, 'gender')).toHaveValue('M');
    await expect(field(0, 'age')).toHaveValue('42');
    await expect(name).toHaveValue('Unknown Traveller');
  });

  await t.test('practice link opens an offline rehearsal with the same saved profiles', async () => {
    const opened = context.waitForEvent('page');
    await popup.getByRole('link', { name: 'Try a practice form' }).click();
    const practice = await opened;
    const names = practice.getByRole('textbox', { name: 'Full name' });
    assert.equal(new URL(practice.url()).protocol, 'chrome-extension:');
    await expect(names.first()).toHaveValue('');
    await expect(practice.getByRole('combobox', {name: /proof/i}).first()).toHaveValue('Aadhaar Card');
    await expect(practice.locator('[name=idNumber]').first()).toHaveValue('');
    await names.first().pressSequentially('d');
    await expect(names.first()).toHaveValue(pilgrims[1].name);
    await expect(practice.locator('[name=age]').first()).toHaveValue(pilgrims[1].age);
    await expect(practice.locator('[name=gender]').first()).toHaveValue(pilgrims[1].gender);
    await expect(practice.locator('[name=idNumber]').first()).toHaveValue(pilgrims[1].idNumber);
    await practice.getByRole('button', { name: 'Add pilgrim row' }).click();
    await expect(names.nth(1)).toHaveValue('');
    await names.nth(1).pressSequentially('M');
    await expect(names.nth(1)).toHaveValue(pilgrims[0].name);
    await practice.locator('#typing').check();
    await expect(names.first()).toHaveValue('');
    await practice.evaluate(() => {
      globalThis.testWrites = [];
      Object.defineProperty(navigator, 'clipboard', {value: {writeText: value => testWrites.push(value)}});
    });
    await names.first().pressSequentially('d');
    await expect(names.first()).toHaveValue(pilgrims[1].name);
    await expect(practice.locator('[name=idNumber]').first()).toHaveValue(pilgrims[1].idNumber);
    await names.nth(1).pressSequentially('m');
    await expect(names.nth(1)).toHaveValue(pilgrims[0].name);
    await expect(practice.locator('[name=idNumber]').nth(1)).toHaveValue(pilgrims[0].idNumber);
    assert.deepEqual(await practice.evaluate(() => testWrites), []);
    await expect(practice.locator('[data-ttd-pilgrim-guide]')).toBeVisible();
    await practice.close();
  });

  await t.test('the saved list opens automatically on paste-blocked forms and keeps its dragged position', async () => {
    const practiceUrl = new URL('practice.html', popup.url()).href;
    const guide = page.locator('[data-ttd-pilgrim-guide]');
    await page.goto(practiceUrl);
    await expect(guide).toBeVisible();
    const expectedRows = [
      ['Full name', 'Age', 'Gender', 'ID proof', 'Aadhaar number'],
      ...[{ ...pilgrims[0], age: '33' }, pilgrims[1]].map((person, index) =>
        [person.name, person.age, person.gender, expect.stringMatching(/^Aadhaar( Card)?$/i), groupedNumbers[index]]),
    ];
    const ordinaryText = (await guideNodes()).map(node => node.name?.value).join(' ');
    for (const [index, person] of pilgrims.entries()) {
      for (const detail of [person.name, person.idNumber, groupedNumbers[index]]) assert.ok(!ordinaryText.includes(detail));
    }
    await clickAccessibleButton(/^View all pilgrims$/);
    await expect.poll(referenceRows).toEqual(expectedRows);
    await clickAccessibleButton(/^Hide pilgrims$/);
    await expect.poll(referenceRows).toEqual([]);
    await page.goto(practiceUrl + '#typing');
    await expect(page.locator('#practice-form tbody tr')).toHaveCount(1);
    await expect(page.locator('[name=pilgrimName]')).toHaveValue('');
    await expect.poll(referenceRows).toEqual(expectedRows);
    const initial = await guide.boundingBox();
    const viewport = page.viewportSize();
    assert.ok(initial.y >= 0 && initial.y <= 40, 'guide starts near the top edge');
    assert.ok(Math.abs(initial.x + initial.width / 2 - viewport.width / 2) <= 2, 'guide starts centered');

    const handle = (await guideNodes()).find(node => node.role.value === 'group' && /move guide/i.test(node.name?.value));
    assert.ok(handle, 'guide has a move handle');
    const { model } = await session.send('DOM.getBoxModel', { backendNodeId: handle.backendDOMNodeId });
    const [left, top, , , , bottom] = model.content;
    const x = left + 35, y = (top + bottom) / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 100, y + 80, { steps: 6 });
    await page.mouse.up();
    const moved = await guide.boundingBox();
    assert.ok(Math.abs(moved.x - initial.x - 100) <= 2 && Math.abs(moved.y - initial.y - 80) <= 2,
      'guide follows the pointer in both axes');

    await page.locator('[name=pilgrimName]').pressSequentially('m');
    await expect(page.locator('[name=pilgrimName]')).toHaveValue(pilgrims[0].name);
    await expect(page.locator('[name=age]')).toHaveValue('33');
    await expect(page.locator('[name=gender]')).toHaveValue('Female');
    await expect(page.locator('[name=idNumber]')).toHaveValue(pilgrims[0].idNumber);
    await expect.poll(referenceRows).toEqual(expectedRows);
    const afterEntry = await guide.boundingBox();
    assert.ok(Math.abs(afterEntry.x - moved.x) <= 2 && Math.abs(afterEntry.y - moved.y) <= 2,
      'guide keeps its position when manual entry updates it');

    await clickAccessibleButton(/^Hide pilgrims$/);
    await expect.poll(referenceRows).toEqual([]);
    await expect.poll(async () => (await guideNodes()).map(node => node.name?.value).join(' ')).toContain(pilgrims[0].name);
    assert.equal(await accessibleButton(/^Start guide$/), undefined);
    await expect(page.locator('[data-ttd-guide-field]')).toHaveCount(0);
    await clickAccessibleButton(/^Dismiss guide$/);
    await page.locator('#add-row').click();
    await page.waitForTimeout(300);
    await expect(guide).toHaveCount(0);
    await page.locator('[name=pilgrimName]').nth(1).pressSequentially('d');
    await expect(page.locator('[name=idNumber]').nth(1)).toHaveValue(pilgrims[1].idNumber);
    await expect(guide).toBeVisible();
    await expect.poll(async () => (await guideNodes()).map(node => node.name?.value))
      .toContainEqual(expect.stringContaining(`Pilgrim 2 · ${pilgrims[1].name}`));
  });

  await t.test('on blocked paste the guide automatically follows the matched row when its ID requires typing', async () => {
    await page.goto(`${origin}/test/manual-id`);
    await page.evaluate(() => {
      appendPilgrim();
      document.querySelector('#booking').setAttribute('onpaste', 'return false');
      for (const [index, input] of document.querySelectorAll('#booking [name=idNumber]').entries()) {
        input.addEventListener('input', event => {
          if (event.isTrusted) return;
          if (index === 0) setTimeout(() => { input.value = ''; }, 120);
          else input.value = '';
        });
      }
    });
    await clickAccessibleButton(/^Hide pilgrims$/);
    const guideText = async () => (await guideNodes()).map(node => node.name?.value).join(' ');
    for (const [index, person] of pilgrims.entries()) {
      await field(index, 'pilgrimName').pressSequentially(person.name[0]);
      await expect(field(index, 'pilgrimName')).toHaveValue(person.name);
      await expect(field(index, 'idNumber')).toBeFocused();
      await expect(field(index, 'idNumber')).toHaveValue('');
      await expect.poll(guideText).toContain(groupedNumbers[index]);
      await expect.poll(guideText).toContain(person.name);
      assert.equal(await accessibleButton(/^Start guide$/), undefined);
      assert.equal(await accessibleButton(/^Copy value$/), undefined);
      if (index === 0) await page.keyboard.type(person.idNumber.slice(0, 5));
    }
    await page.keyboard.type(pilgrims[1].idNumber);
    await assertRow(1, pilgrims[1]);
    await expect(page.locator('[data-ttd-guide-field]')).toHaveCount(0);
    const firstID = field(0, 'idNumber');
    await firstID.focus();
    await expect(firstID).toHaveAttribute('data-ttd-guide-field', '');
    await expect(firstID).toHaveValue(pilgrims[0].idNumber.slice(0, 5));
    await expect.poll(guideText).toContain(groupedNumbers[0]);
    assert.deepEqual(await firstID.evaluate(input => [input.selectionStart, input.selectionEnd]), [5, 5]);
    await page.keyboard.type(pilgrims[0].idNumber.slice(5));
    await assertRow(0, { ...pilgrims[0], age: '33' });
    await expect(page.locator('[data-ttd-guide-field]')).toHaveCount(0);
  });

  await t.test('prepopulated names and conflicting identity numbers stay intact', async () => {
    await page.goto(`${origin}/test/mismatch`);
    await page.evaluate(() => appendPilgrim());
    await field(1, 'pilgrimName').pressSequentially('d');
    await assertRow(1, pilgrims[1]);
    await expect(field(0, 'pilgrimName')).toHaveValue('Existing Traveller');
    await expect(field(0, 'age')).toHaveValue('');
    await expect(field(0, 'idNumber')).toHaveValue('');
    await page.goto(`${origin}/test/existing-id`);
    await field(0, 'pilgrimName').pressSequentially('m');
    await page.waitForTimeout(300);
    await expect(field(0, 'idNumber')).toHaveValue('999999999999');
    await expect(field(0, 'age')).toHaveValue('');
    await expect(field(0, 'gender')).toHaveValue('');
  });

  await t.test('a loading row can be filled after another row is already complete', async () => {
    await page.goto(`${origin}/test/loading`);
    await field(1, 'pilgrimName').pressSequentially('d');
    await assertRow(1, pilgrims[1]);
    await rows.first().evaluate(row => {
      row.replaceWith(document.querySelector('template').content.cloneNode(true));
    });
    await expect(field(0, 'pilgrimName')).toHaveValue('');
    await field(0, 'pilgrimName').pressSequentially('M');
    await assertRow(0, { ...pilgrims[0], age: '33' });
    await assertRow(1, pilgrims[1]);
  });

  await t.test('a paste-blocked name field can complete without changing an existing proof type', async () => {
    await page.goto(`${origin}/test/fixed-proof`);
    await field(0, 'pilgrimName').pressSequentially('m');
    await expect(page.locator('[data-ttd-pilgrim-guide]')).toBeVisible();
    await expect(field(0, 'idProofType')).toHaveValue('P');
    await expect(field(0, 'idNumber')).toHaveValue('');
    await expect(field(0, 'pilgrimName')).toHaveValue(pilgrims[0].name);
  });

  await t.test('rejected autofill opens a guide that copies each value and handles clipboard denial', async () => {
    await page.goto(`${origin}/test/restricted`);
    await field(0, 'idNumber').fill('1');
    await field(0, 'idNumber').fill('');
    await field(0, 'pilgrimName').pressSequentially('m');
    await expect(field(0, 'pilgrimName')).toHaveAttribute('data-attempts', '1');
    await expect(field(0, 'pilgrimName')).toHaveValue('');
    await expect(field(0, 'age')).toHaveValue('');
    await expect(page.locator('[data-ttd-pilgrim-guide]')).toBeVisible();
    await page.evaluate(() => appendPilgrim());
    await field(1, 'pilgrimName').pressSequentially('d');
    await assertRow(1, pilgrims[1]);
    await expect(field(0, 'pilgrimName')).toHaveAttribute('data-attempts', '1');

    const worlds = [];
    session.on('Runtime.executionContextCreated', event => worlds.push(event.context));
    await session.send('Runtime.enable');
    const world = worlds.find(world => world.origin === `chrome-extension://${extensionId}`);
    assert.ok(world, 'extension content-script world exists');
    async function evaluateInExtension(expression) {
      const result = await session.send('Runtime.evaluate', { contextId: world.id, expression, returnByValue: true });
      assert.equal(result.exceptionDetails, undefined);
      return result.result.value;
    }
    // Replace clipboard access in the extension's own isolated world before starting the guide.
    await evaluateInExtension(`globalThis.testWrites = [];
      Object.defineProperty(navigator, 'clipboard', {value: {async writeText(value) {
        testWrites.push(value);
        if (testWrites.length === 2) throw new DOMException('Clipboard denied', 'NotAllowedError');
      }}}); true`);
    await clickAccessibleButton(/^Start guide$/);
    await expect(field(0, 'pilgrimName')).toBeFocused();
    assert.deepEqual(await evaluateInExtension('testWrites'), [pilgrims[0].name]);
    await page.keyboard.type(pilgrims[0].name);
    await expect(field(0, 'pilgrimName')).toHaveValue(pilgrims[0].name);
    await expect(field(0, 'age')).toBeFocused();
    assert.deepEqual(await evaluateInExtension('testWrites'), [pilgrims[0].name, '33']);
    const denied = await session.send('Accessibility.getFullAXTree');
    assert.ok(denied.nodes.some(node => node.name?.value?.includes('Use Copy value')));
    await clickAccessibleButton(/^Copy value$/);
    assert.deepEqual(await evaluateInExtension('testWrites'), [pilgrims[0].name, '33', '33']);
    await page.keyboard.type('33');
    await expect(field(0, 'age')).toHaveValue('33');
    await expect(field(0, 'idNumber')).toBeFocused();
    assert.equal(await evaluateInExtension('testWrites.at(-1)'), pilgrims[0].idNumber);
    await clickAccessibleButton(/^Copy value$/);
    assert.deepEqual(await evaluateInExtension('testWrites.slice(-2)'), [pilgrims[0].idNumber, pilgrims[0].idNumber]);
    await page.keyboard.type(pilgrims[0].idNumber);
    await expect(field(0, 'idNumber')).toHaveValue(pilgrims[0].idNumber);
    await expect(page.locator('[data-ttd-guide-field]')).toHaveCount(0);
  });

  await t.test('shared initials wait for more letters or a choice between namesakes', async () => {
    const original = (await saved()).pilgrims;
    const milan = { ...original[0], name: 'Milan Example', idNumber: '000000000789' };
    const namesake = { ...original[0], age: '61', idNumber: '000000000987' };
    try {
      await replaceSaved([...original, milan, namesake]);
      for (const blockPaste of [false, true]) {
        await page.goto(`${origin}/test/matches`);
        if (blockPaste) await page.locator('#booking').evaluate(form => form.setAttribute('onpaste', 'return false'));
        await field(0, 'pilgrimName').pressSequentially('m');
        await expect.poll(async () => !!await accessibleButton(/Milan Example/i)).toBe(true);
        await expect(field(0, 'pilgrimName')).toHaveValue('m');
        await expect(field(0, 'age')).toHaveValue('');
        await expect(field(0, 'idNumber')).toHaveValue('');
        await field(0, 'pilgrimName').pressSequentially('IL');
        await assertRow(0, milan);
        await page.evaluate(() => appendPilgrim());
        await field(1, 'pilgrimName').pressSequentially('M');
        await clickAccessibleButton(/Mira Example.*61|61.*Mira Example/i);
        await assertRow(1, namesake);
        await assertRow(0, milan);
      }
    } finally {
      await replaceSaved(original);
    }
  });

  await t.test('turn autofill off and back on in an open tab', async () => {
    await popup.locator('#enabled').uncheck();
    await expect.poll(async () => (await saved()).enabled).toBe(false);
    await page.goto(`${origin}/test/disabled`);
    await field(0, 'pilgrimName').pressSequentially('m');
    await page.waitForTimeout(300);
    await expect(field(0, 'pilgrimName')).toHaveValue('m');
    await expect(page.locator('[data-ttd-pilgrim-guide]')).toHaveCount(0);
    await popup.locator('#enabled').check();
    await expect.poll(async () => (await saved()).enabled).toBe(true);
    await page.waitForTimeout(300);
    await expect(field(0, 'pilgrimName')).toHaveValue('m');
    await expect(field(0, 'idNumber')).toHaveValue('');
    await field(0, 'pilgrimName').pressSequentially('I');
    await assertRow(0, { ...pilgrims[0], age: '33' });
  });

  await t.test('other websites do not receive profile data', async () => {
    await page.goto('https://unrelated.invalid/test/rows');
    await field(0, 'pilgrimName').pressSequentially('d');
    await page.waitForTimeout(300);
    await expect(field(0, 'pilgrimName')).toHaveValue('d');
    await expect(field(0, 'idNumber')).toHaveValue('');
  });

  await t.test('Break Darshan hash route finds the second pilgrim and leaves captcha alone', async () => {
    await page.goto('https://tirupatibalaji.ap.gov.in/#/home');
    await page.evaluate(() => {
      const cells = '<td>1</td><td><input placeholder="Enter Name"></td><td><input placeholder="Enter Age"></td>' +
        '<td><select><option>Male</option><option>Female</option></select></td>' +
        '<td><select><option>Select</option><option>Aadhaar Card</option></select></td><td><input placeholder="Enter ID Card Number"></td>';
      document.body.innerHTML = '<div>Pilgrim Details</div><table><tr><td>S.No.</td><td>Name (As per ID Proof)</td>' +
        '<td>Age</td><td>Gender</td><td>ID Proof Type</td><td>ID Proof Number</td></tr><tr>' + cells +
        '</tr><tr>' + cells + '</tr></table><input placeholder="Enter Captcha">';
    });
    await page.evaluate(() => { location.hash = '/edonationConfirmCurrentSrivani'; });
    await expect(page.locator('[data-ttd-pilgrim-guide]')).toBeVisible();
    await page.getByPlaceholder('Enter Name').last().pressSequentially('d');
    await expect(page.getByPlaceholder('Enter ID Card Number').last()).toHaveValue(pilgrims[1].idNumber);
    await expect(page.getByPlaceholder('Enter Name').first()).toHaveValue('');
    await expect(page.getByPlaceholder('Enter Captcha')).toHaveValue('');
    await page.evaluate(() => { location.hash = '/home'; });
    await expect(page.locator('[data-ttd-pilgrim-guide]')).toHaveCount(0);
    await page.getByPlaceholder('Enter Name').first().pressSequentially('m');
    await expect(page.getByPlaceholder('Enter Name').first()).toHaveValue('m');
  });

  await t.test('one initial fills the current-day SRIVANI row including dependent fields with paste disabled', async () => {
    await page.goto('https://tirupatibalaji.ap.gov.in/');
    await page.evaluate(() => {
      history.pushState(null, '', '#/edonationConfirmCurrentSrivani');
      const row = i => `<div class="table_tr"><div class="table_td">${i}</div>
        <div class="table_td"><input name="fName${i}" placeholder="Enter Name" ng-paste="dccsc.blockCopyPaste($event)"></div>
        <div class="table_td"><input name="age${i}" type="number" ng-paste="dccsc.blockCopyPaste($event)"></div>
        <div class="table_td"><select name="gender${i}"><option>Male</option><option>Female</option></select></div>
        <div class="table_td"><select name="proofS${i}"><option>Select</option><option>Aadhaar Card</option></select></div>
        <div class="table_td"><input name="proofId${i}" placeholder="Enter ID Card Number" ng-paste="dccsc.blockCopyPaste($event)"></div></div>`;
      document.body.innerHTML = '<form id="othersForm2">' + row(1) + row(2) + '</form><input id="captchaInput">';
      window.pastes = 0;
      document.addEventListener('paste', event => { window.pastes++; event.preventDefault(); });
      const proof = document.querySelector('[name=proofS2]');
      proof.disabled = true;
      const number = document.querySelector('[name=proofId2]');
      number.disabled = true;
      document.querySelector('[name=age2]').oninput = () => setTimeout(() => { proof.disabled = false; }, 30);
      proof.onchange = () => { number.disabled = false; };
    });
    await expect(page.locator('[data-ttd-pilgrim-guide]')).toBeVisible();
    const name = page.locator('[name=fName2]');
    const person = (await saved()).pilgrims[0];
    await name.pressSequentially(person.name[0]);
    await expect(name).toHaveValue(person.name);
    await expect(page.locator('[name=age2]')).toHaveValue(String(person.age));
    await expect(page.locator('[name=gender2]')).toHaveValue('Female');
    await expect(page.locator('[name=proofS2]')).toHaveValue('Aadhaar Card');
    await expect(page.locator('[name=proofId2]')).toHaveValue(person.idNumber);
    assert.equal(await page.evaluate(() => window.pastes), 0);
    await expect(page.locator('[name=fName1]')).toHaveValue('');
    await expect(page.locator('#captchaInput')).toHaveValue('');
  });

  await t.test('srivaniPilgrim recognizes the primary and accompanying forms and respects the age paste restriction', async () => {
    await page.goto('https://tirupatibalaji.ap.gov.in/#/srivaniPilgrim');
    await page.evaluate(() => {
      document.body.innerHTML = '<input id="accomodationDate">' + ['othersForm', 'othersForm2'].map((id, i) =>
        `<form id="${id}"><div class="table_tr"><input name="fName${i}"><input type="number" name="age${i}" onpaste="return false">
        <select name="gender${i}"><option>Male</option><option>Female</option></select><select name="proofS${i}"><option>Select</option><option>Aadhaar Card</option></select>
        <input name="proofId${i}"></div></form>`).join('');
    });
    const people = (await saved()).pilgrims;
    for (const i of [0, 1]) {
      const name = page.locator(`[name=fName${i}]`);
      const person = people[i];
      await name.pressSequentially(person.name[0]);
      await expect(name).toHaveValue(person.name);
      await expect(page.locator(`[name=age${i}]`)).toHaveValue(String(person.age));
      await expect(page.locator(`[name=gender${i}]`)).toHaveValue(person.gender);
      await expect(page.locator(`[name=proofS${i}]`)).toHaveValue('Aadhaar Card');
      await expect(page.locator(`[name=proofId${i}]`)).toHaveValue(person.idNumber);
    }
    await expect(page.locator('#accomodationDate')).toHaveValue('');
  });

  await t.test('remove a saved profile', async () => {
    await showCard(1);
    await popup.locator('[data-action=remove]').nth(1).click();
    await popup.locator('#save').click();
    await expect.poll(async () => (await saved()).pilgrims.map(person => person.name)).toEqual([pilgrims[0].name]);
    await popup.reload();
    await expect(popup.locator('[name=name]')).toHaveCount(1);
  });

  await t.test('a stale editor cannot overwrite a newer save', async () => {
    const second = await context.newPage();
    await second.goto(popup.url());
    await second.locator('[name=age]').fill('55');
    await editProfile(0, { age: '34' });
    await popup.locator('#save').click();
    await expect.poll(async () => (await saved()).pilgrims[0].age).toBe('34');
    await second.locator('#save').click();
    await expect(second.locator('#status')).toContainText(/another|reopen|reload/i);
    assert.equal((await saved()).pilgrims[0].age, '34');
    await second.close();
  });

  await t.test('legacy documents and genders require an explicit replacement', async () => {
    const legacy = { ...pilgrims[0], age: 32, gender: 'Other', idType: 'Passport', idNumber: '000000000555' };
    await replaceSaved([legacy]);
    await popup.reload();
    await expect(popup.locator('[name=name]')).toHaveValue(legacy.name);
    await expect(popup.locator('[name=idNumber]')).toHaveValue('');
    await expect(popup.locator('[name=gender]')).toHaveValue('');
    await page.goto(`${origin}/test/legacy`);
    await field(0, 'pilgrimName').pressSequentially('m');
    await page.waitForTimeout(300);
    await expect(field(0, 'idNumber')).toHaveValue('');
    await expect(field(0, 'idProofType')).not.toHaveValue('A');
    await expect(field(0, 'gender')).toHaveValue('');
    await clickAccessibleButton(/^View all pilgrims$/);
    await expect.poll(referenceRows).toEqual([
      ['Full name', 'Age', 'Gender', 'ID proof', 'ID number'],
      [legacy.name, String(legacy.age), legacy.gender, legacy.idType, legacy.idNumber],
    ]);
    await popup.getByRole('button', { name: 'View all pilgrims' }).click();
    const item = popup.getByRole('listitem');
    await expect(item).toContainText('Passport number');
    await expect(item).toContainText(legacy.idNumber);
    await popup.getByRole('button', { name: 'Back to editor' }).click();
    await popup.locator('#add-pilgrim').click();
    await editProfile(1, pilgrims[1]);
    await popup.locator('#save').click();
    const second = { ...pilgrims[1], idType: 'Aadhaar' };
    await expect.poll(async () => (await saved()).pilgrims).toEqual([legacy, second]);
    await editProfile(0, {gender: pilgrims[0].gender, idNumber: pilgrims[0].idNumber});
    await popup.locator('#save').click();
    await expect.poll(async () => (await saved()).pilgrims).toEqual([{ ...pilgrims[0], idType: 'Aadhaar' }, second]);
    await page.reload();
    await field(0, 'pilgrimName').pressSequentially('m');
    await assertRow(0, pilgrims[0]);
  });

  await t.test('save a family with unused cards and add another pilgrim after reopening', async () => {
    const family = [
      ...pilgrims,
      { name: 'Uma Example', age: '62', gender: 'Female', idNumber: '000000000789' },
      { name: 'Sam Sample', age: '16', gender: 'Male', idNumber: '000000000987' },
    ];
    const records = family.map(person => ({ ...person, idType: 'Aadhaar' }));
    const editorUrl = popup.url();
    async function reopenEditor() {
      await popup.close();
      popup = await context.newPage();
      await popup.goto(editorUrl);
    }
    async function addProfile(profile) {
      await popup.getByRole('button', { name: 'Add pilgrim' }).click();
      const names = popup.locator('[name=name]');
      await expect(names.last()).toBeFocused();
      await editProfile(await names.count() - 1, profile);
    }

    await replaceSaved([]);
    await reopenEditor();
    await popup.locator('#add-pilgrim').click();
    const allocated = await popup.locator('[name=name]').count();
    await addProfile(family[0]);
    await expect(popup.locator('[name=name]')).toHaveCount(allocated + 1);
    for (const person of family.slice(1, 3)) await addProfile(person);
    await popup.getByRole('button', { name: 'Add pilgrim' }).click();
    await popup.getByRole('button', { name: 'Save pilgrim', exact: true }).click();
    await expect.poll(async () => (await saved()).pilgrims).toEqual(records.slice(0, 3));
    await reopenEditor();
    await expect(popup.locator('.summary-name')).toHaveText(family.slice(0, 3).map(person => person.name));

    await addProfile({ gender: family[3].gender });
    await popup.locator('#save').click();
    await expect(popup.getByRole('status')).toContainText(/pilgrim\s+4/i);
    await expect(popup.locator('[name=name]').nth(3)).toBeFocused();
    await expect(popup.locator('[name=gender]').nth(3)).toHaveValue(family[3].gender);
    assert.deepEqual((await saved()).pilgrims, records.slice(0, 3));
    await editProfile(3, family[3]);
    await popup.locator('#save').click();
    await expect.poll(async () => (await saved()).pilgrims).toEqual(records);
    await reopenEditor();
    await expect(popup.locator('.summary-name')).toHaveText(family.map(person => person.name));

    await editProfile(1, { name: '', age: '', gender: '', idNumber: '' });
    await popup.locator('#save').click();
    await expect(popup.getByRole('status')).toContainText(/pilgrim\s+2/i);
    await expect(popup.locator('[name=name]').nth(1)).toBeFocused();
    assert.deepEqual((await saved()).pilgrims, records);
  });
});
