import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, openPage } from './helpers.mjs';

let server, browser, context, page, dialogs;

before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await server?.close(); });
beforeEach(async () => { ({ context, page, dialogs } = await openPage(browser, server.url)); });
afterEach(async () => { await context.close(); });

const next = (step) => page.click(`#sec-${step} .btn-next`);
const activeStep = () => page.$eval('.section.active', (el) => el.id);
const errorOf = (id) => page.evaluate((i) => document.getElementById('err-' + i)?.textContent ?? null, id);

// Only the four required fields; stops on step 3 with the value filled in.
async function fillRequired({ provider = 'Jane Smith', client = 'Acme Corp', title = 'Website', value = '2500' } = {}) {
  await page.fill('#f-nume', provider);
  await page.fill('#c-nume', client);
  await next(1);
  await page.fill('#p-titlu', title);
  await next(2);
  await page.fill('#pl-valoare', value);
}

async function generate() {
  await next(3);
  await page.click('.btn-generate');
  return page.$eval('#contract-doc', (el) => el.innerText);
}

test('step 1 requires the provider and client names, with a message under the field', async () => {
  await next(1);
  assert.equal(await activeStep(), 'sec-1');
  assert.equal(await errorOf('f-nume'), "Enter the provider's name.");
  assert.equal(await errorOf('c-nume'), "Enter the client's name.");
  assert.equal(await page.getAttribute('#f-nume', 'aria-invalid'), 'true');
  assert.deepEqual(dialogs, []);
});

test('a name made only of spaces is still empty', async () => {
  await page.fill('#f-nume', '   ');
  await page.fill('#c-nume', 'Acme Corp');
  await next(1);
  assert.equal(await activeStep(), 'sec-1');
  assert.equal(await errorOf('f-nume'), "Enter the provider's name.");
  assert.equal(await errorOf('c-nume'), null);
});

test('the message goes away once the field is filled in', async () => {
  await next(1);
  await page.fill('#f-nume', 'Jane Smith');
  assert.equal(await errorOf('f-nume'), null);
  assert.equal(await page.getAttribute('#f-nume', 'aria-invalid'), null);
});

test('step 2 requires the project title', async () => {
  await page.fill('#f-nume', 'Jane Smith');
  await page.fill('#c-nume', 'Acme Corp');
  await next(1);
  assert.equal(await activeStep(), 'sec-2');
  await next(2);
  assert.equal(await activeStep(), 'sec-2');
  assert.equal(await errorOf('p-titlu'), 'Enter the project title.');
});

test('the delivery date cannot be before the start date', async () => {
  await page.fill('#f-nume', 'Jane Smith');
  await page.fill('#c-nume', 'Acme Corp');
  await next(1);
  await page.fill('#p-titlu', 'Website');
  await page.fill('#p-start', '2026-12-25');
  await page.fill('#p-end', '2026-12-01');
  await next(2);
  assert.equal(await activeStep(), 'sec-2');
  assert.equal(await errorOf('p-end'), 'The delivery date is before the start date.');
});

for (const value of ['', '0', '-10']) {
  test(`the value "${value}" is not accepted`, async () => {
    await fillRequired({ value });
    await next(3);
    assert.equal(await activeStep(), 'sec-3');
    assert.equal(await errorOf('pl-valoare'), 'Enter the contract value, a number greater than zero.');
  });
}

test('the agreement is not generated from an empty form, even when called directly', async () => {
  await page.evaluate(() => generate());
  assert.equal(await page.isVisible('#contract-output'), false);
  assert.equal(await activeStep(), 'sec-1');
  assert.equal(await errorOf('f-nume'), "Enter the provider's name.");
});

test('with only the required fields, step 4 says what is missing and the agreement has no NaN', async () => {
  await fillRequired();
  await next(3);
  assert.equal(await activeStep(), 'sec-4');
  const summary = await page.$eval('#summary', (el) => el.innerText);
  assert.match(summary, /Not filled in/);
  for (const label of ['payment details', "client's address", 'delivery date']) assert.ok(summary.includes(label), `${label} in: ${summary}`);
  await page.click('.btn-generate');
  assert.equal(await page.isVisible('#contract-output'), true);
  const text = await page.$eval('#contract-doc', (el) => el.innerText);
  assert.doesNotMatch(text, /NaN|undefined|null/);
  assert.ok(text.includes('Jane Smith') && text.includes('Acme Corp') && text.includes('Website') && text.includes('2500 USD'));
});

test('when everything is filled in, step 4 no longer says something is missing', async () => {
  for (const [id, value] of Object.entries({ 'f-nume': 'Jane Smith', 'f-cui': '123', 'f-adresa': 'New York', 'f-email': 'jane@example.com',
    'c-nume': 'Acme Corp', 'c-cui': '98', 'c-adresa': 'Chicago', 'c-rep': 'John Doe' })) await page.fill('#' + id, value);
  await next(1);
  await page.fill('#p-titlu', 'Website');
  await page.fill('#p-desc', 'A marketing website.');
  await page.fill('#p-end', '2099-01-15');
  await page.fill('#p-revizuiri', '2');
  await next(2);
  await page.fill('#pl-valoare', '2500');
  await page.fill('#pl-iban', 'Wise: jane@example.com');
  await next(3);
  assert.doesNotMatch(await page.$eval('#summary', (el) => el.innerText), /Not filled in/);
});

test('50% deposit: the two parts are equal and add up to the value', async () => {
  await fillRequired({ value: '2500' });
  await page.selectOption('#pl-mod', 'deposit50');
  assert.match(await generate(), /deposit of 1250 USD \(50%\).*remaining 1250 USD/);
});

test('deposit and remainder add up to the value even when it does not divide evenly', async () => {
  await fillRequired({ value: '1001' });
  await page.selectOption('#pl-mod', 'deposit50');
  assert.match(await generate(), /deposit of 500\.5 USD \(50%\).*remaining 500\.5 USD/);
  await page.click('.btn-new');
  await next(1); await next(2);
  await page.fill('#pl-valoare', '999');
  await page.selectOption('#pl-mod', 'deposit30');
  assert.match(await generate(), /deposit of 299\.7 USD \(30%\).*remaining 699\.3 USD/);
});

test('VAT: the rate starts at 20% and appears in the agreement', async () => {
  await fillRequired();
  assert.equal(await page.isVisible('#pl-tva-rate'), false);
  await page.selectOption('#pl-tva', 'yes');
  assert.equal(await page.isVisible('#pl-tva-rate'), true);
  assert.equal(await page.inputValue('#pl-tva-rate'), '20');
  assert.ok((await generate()).includes('The price includes 20% VAT/Sales Tax.'));
});

test('VAT: a changed rate appears in the agreement, decimals included', async () => {
  await fillRequired();
  await page.selectOption('#pl-tva', 'yes');
  await page.fill('#pl-tva-rate', '9');
  assert.ok((await generate()).includes('The price includes 9% VAT/Sales Tax.'));
  await page.click('.btn-new');
  await next(1); await next(2);
  await page.fill('#pl-tva-rate', '8.25');
  assert.ok((await generate()).includes('The price includes 8.25% VAT/Sales Tax.'));
});

test('VAT: an empty rate or one outside 0–100 does not break the agreement', async () => {
  await fillRequired();
  await page.selectOption('#pl-tva', 'yes');
  await page.fill('#pl-tva-rate', '');
  assert.ok((await generate()).includes('includes 20% VAT'));
  await page.click('.btn-new');
  await next(1); await next(2);
  await page.fill('#pl-tva-rate', '150');
  assert.ok((await generate()).includes('includes 100% VAT'));
});

test('without VAT, the agreement says the price is exclusive of taxes', async () => {
  await fillRequired();
  assert.ok((await generate()).includes('The price is exclusive of any applicable taxes'));
});

test('names with special characters appear literally in the agreement and the summary', async () => {
  await fillRequired({ provider: 'A & B <Design>', client: '"Acme" <b>Corp</b>' });
  await next(3);
  assert.ok((await page.$eval('#summary', (el) => el.innerText)).includes('A & B <Design>'));
  assert.equal(await page.locator('#summary design, #summary b').count(), 0);
  await page.click('.btn-generate');
  const text = await page.$eval('#contract-doc', (el) => el.innerText);
  assert.ok(text.includes('A & B <Design>') && text.includes('"Acme" <b>Corp</b>'), text.slice(0, 600));
  assert.equal(await page.locator('#contract-doc design, #contract-doc b').count(), 0);
});

test('dates appear in one format: dd/mm/yyyy', async () => {
  await page.fill('#f-nume', 'Jane Smith');
  await page.fill('#c-nume', 'Acme Corp');
  await next(1);
  await page.fill('#p-titlu', 'Website');
  await page.fill('#p-start', '2026-12-25');
  await page.fill('#p-end', '2027-01-15');
  await next(2);
  await page.fill('#pl-valoare', '2500');
  await next(3);
  assert.ok((await page.$eval('#summary', (el) => el.innerText)).includes('25/12/2026 → 15/01/2027'));
  await page.click('.btn-generate');
  const text = await page.$eval('#contract-doc', (el) => el.innerText);
  assert.ok(text.includes('25/12/2026') && text.includes('15/01/2027'));
  assert.doesNotMatch(text, /\d{4}-\d{2}-\d{2}/);
});

test('the page has no ad box', async () => {
  assert.equal(await page.locator('.ad-slot').count(), 0);
  assert.doesNotMatch(await page.content(), /AdSense/i);
});
