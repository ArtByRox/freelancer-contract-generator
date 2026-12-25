import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser, openPage, unreadable, PHONE, DESKTOP } from './helpers.mjs';

let server, browser;

before(async () => { server = await startServer(); browser = await launchBrowser(); });
after(async () => { await browser?.close(); await server?.close(); });

for (const [name, device] of [['phone', PHONE], ['desktop', DESKTOP]]) {
  test(`all text is readable (${name}): on every step, with error messages, and in the agreement`, async () => {
    const { context, page } = await openPage(browser, server.url, device);
    const check = async (where) => { await page.waitForTimeout(500); assert.deepEqual(await unreadable(page), [], where); };
    await check('step 1');
    await page.click('#sec-1 .btn-next');
    await check('step 1 with errors');
    await page.fill('#f-nume', 'Jane Smith');
    await page.fill('#c-nume', 'Acme Corp');
    await page.click('#sec-1 .btn-next');
    await check('step 2');
    await page.fill('#p-titlu', 'Website');
    await page.click('#sec-2 .btn-next');
    await page.selectOption('#pl-tva', 'yes');
    await check('step 3');
    await page.fill('#pl-valoare', '2500');
    await page.click('#sec-3 .btn-next');
    await check('step 4');
    await page.click('.btn-generate');
    await check('the agreement');
    await context.close();
  });
}
