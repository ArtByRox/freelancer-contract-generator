import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, openPage, overflow, smallTargets, unnamed, tightLabels, PHONE, DESKTOP, SMALL } from './helpers.mjs';

// Ce diferă între generatorul românesc și cel englezesc.
const PAGE = {
  provider: 'Jane Smith', client: 'Acme Corp', title: 'Website', vatOn: 'yes',
  calculator: 'https://artbyrox.github.io/freelancer-price-calculator/',
  calculatorNote: /Price Calculator/,
};

let server, browser;

before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await server?.close(); });

// Parcurge formularul cu datele obligatorii; cheamă `at(nume)` pe fiecare ecran.
async function walk(page, at) {
  await at('pasul 1');
  await page.click('#sec-1 .btn-next');
  await at('pasul 1 cu erori');
  await page.fill('#f-nume', PAGE.provider);
  await page.fill('#c-nume', PAGE.client);
  await page.click('#sec-1 .btn-next');
  await at('pasul 2');
  await page.fill('#p-titlu', PAGE.title);
  await page.click('#sec-2 .btn-next');
  await page.selectOption('#pl-tva', PAGE.vatOn);
  await at('pasul 3');
  await page.fill('#pl-valoare', '2500');
  await page.click('#sec-3 .btn-next');
  await at('pasul 4');
  await page.click('.btn-generate');
  await at('contractul');
}

test('aspectul comun FreelanceKit: culori și litere', async () => {
  const { context, page } = await openPage(browser, server.url, DESKTOP);
  const look = await page.evaluate(() => {
    const cs = (sel) => getComputedStyle(document.querySelector(sel));
    return { bg: cs('body').backgroundColor, text: cs('body').color, bodyFont: cs('body').fontFamily, titleFont: cs('h1').fontFamily,
      card: cs('.section.active').backgroundColor, radius: cs('.section.active').borderRadius,
      button: cs('.btn-next').backgroundColor, onButton: cs('.btn-next').color, generate: cs('.btn-generate').backgroundColor,
      headerAlign: cs('header').textAlign };
  });
  assert.equal(look.bg, 'rgb(248, 250, 252)');
  assert.equal(look.text, 'rgb(15, 23, 42)');
  assert.match(look.bodyFont, /^"?Source Sans 3/);
  assert.match(look.titleFont, /^"?Lexend/);
  assert.equal(look.card, 'rgb(255, 255, 255)');
  assert.equal(look.radius, '12px');
  assert.equal(look.button, 'rgb(4, 120, 87)');
  assert.equal(look.onButton, 'rgb(255, 255, 255)');
  assert.equal(look.generate, 'rgb(4, 120, 87)');
  assert.notEqual(look.headerAlign, 'center');
  await context.close();
});

test('câmpul cu focus are contur vizibil', async () => {
  const { context, page } = await openPage(browser, server.url, DESKTOP);
  await page.focus('#f-nume');
  const outline = await page.$eval('#f-nume', (el) => { const s = getComputedStyle(el); return { style: s.outlineStyle, width: parseFloat(s.outlineWidth) }; });
  assert.notEqual(outline.style, 'none');
  assert.ok(outline.width >= 2, `contur de ${outline.width}px`);
  await context.close();
});

test('fiecare câmp are nume, iar tipul de serviciu e un grup cu butonul ales marcat', async () => {
  const { context, page } = await openPage(browser, server.url, DESKTOP);
  assert.deepEqual(await unnamed(page), []);
  const group = await page.$eval('.type-toggle', (el) => ({ role: el.getAttribute('role'),
    name: document.getElementById(el.getAttribute('aria-labelledby'))?.textContent.trim() }));
  assert.equal(group.role, 'group');
  assert.ok(group.name, 'grupul are nume');
  const pressed = () => page.$$eval('.type-btn', (list) => list.map((b) => b.getAttribute('aria-pressed')));
  assert.deepEqual(await pressed(), ['true', 'false']);
  await page.click('.type-btn:nth-child(2)');
  assert.deepEqual(await pressed(), ['false', 'true']);
  await context.close();
});

test('butoanele nu mai au simboluri în loc de pictograme', async () => {
  const { context, page } = await openPage(browser, server.url, DESKTOP);
  const texts = await page.$$eval('button', (list) => list.map((b) => b.textContent).join(' | '));
  assert.doesNotMatch(texts, /[✦⬇]/);
  assert.doesNotMatch(await page.textContent('header'), /✦/);
  await context.close();
});

test('legătura spre calculator', async () => {
  const { context, page } = await openPage(browser, server.url, DESKTOP);
  assert.equal(await page.getAttribute('.calc-link a', 'href'), PAGE.calculator);
  assert.match(await page.textContent('.calc-link'), PAGE.calculatorNote);
  await context.close();
});

for (const [name, device] of [['320 px', SMALL], ['telefon', PHONE]]) {
  test(`${name}: cei patru pași stau pe un singur rând`, async () => {
    const { context, page } = await openPage(browser, server.url, device);
    const steps = await page.$$eval('.step', (list) => list.map((s) => Math.round(s.getBoundingClientRect().top)));
    assert.equal(new Set(steps).size, 1, `poziții: ${steps}`);
    const height = await page.$eval('.steps', (el) => el.getBoundingClientRect().height);
    assert.ok(height < 90, `banda pașilor are ${height}px`);
    await context.close();
  });
}

for (const [name, device] of [['320 px', SMALL], ['telefon', PHONE], ['calculator', DESKTOP]]) {
  test(`${name}: nimic nu iese din lățime și totul se poate atinge, pe fiecare ecran`, async () => {
    const { context, page } = await openPage(browser, server.url, device);
    await walk(page, async (where) => {
      await page.waitForTimeout(150);
      assert.equal(await overflow(page), 0, where);
      assert.deepEqual(await smallTargets(page), [], where);
      if (device !== DESKTOP) assert.deepEqual(await tightLabels(page), [], where);
    });
    await context.close();
  });
}

test('la tipărire se vede doar contractul', async () => {
  const { context, page } = await openPage(browser, server.url, DESKTOP);
  await walk(page, async () => {});
  await page.emulateMedia({ media: 'print' });
  for (const hidden of ['header', '.steps', '.contract-actions', '.calc-link', 'footer']) assert.equal(await page.isVisible(hidden), false, hidden);
  assert.equal(await page.isVisible('#contract-doc'), true);
  await context.close();
});

test('antetul poartă numele FreelanceKit și o legătură spre cealaltă unealtă', async () => {
  const { context, page } = await openPage(browser, server.url, PHONE);
  assert.equal((await page.textContent('header .brand-name')).trim(), 'FreelanceKit');
  assert.equal(await page.getAttribute('header a.brand-link', 'href'), PAGE.calculator);
  const link = await page.$eval('header a.brand-link', (el) => el.getBoundingClientRect().height);
  assert.ok(link >= 44, `link height ${link}px`);
  assert.equal(await page.locator('.tag').count(), 0);
  await context.close();
});
