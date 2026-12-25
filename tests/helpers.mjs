// Ajutoare pentru teste: servește pagina din depozit și o deschide în Chrome.
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };
export const DESKTOP = { viewport: { width: 1280, height: 800 } };

export async function startServer(root = ROOT) {
  const server = http.createServer(async (req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(root, rel.endsWith('/') ? rel + 'index.html' : rel);
    if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
    try {
      const body = await fs.readFile(file);
      res.writeHead(200, { 'Content-Type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise((r) => server.close(r)) };
}

export function launchBrowser() {
  return chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
}

// Deschide pagina; fonturile de pe internet nu sunt cerute, ca testele să nu depindă de rețea.
export async function openPage(browser, url, device = PHONE) {
  const context = await browser.newContext(device);
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ contentType: 'text/css', body: '' }));
  const page = await context.newPage();
  const dialogs = [];
  page.on('dialog', (d) => { dialogs.push(d.message()); d.dismiss(); });
  await page.goto(url);
  return { context, page, dialogs };
}

// Textele vizibile care sunt prea mici (sub 12 px) sau au contrast prea slab față de fundalul de sub ele
// (4,5:1; 3:1 pentru text de cel puțin 24 px, sau de 18,66 px îngroșat). Include și textul-exemplu din câmpuri.
export function unreadable(page) {
  return page.evaluate(() => {
    const parse = (c) => { const m = c.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
    const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const lum = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
    const background = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c.a > 0) layers.push(c);
        if (c.a === 1) break;
      }
      let bg = { r: 255, g: 255, b: 255, a: 1 };
      for (const layer of layers.reverse()) bg = over(layer, bg);
      return bg;
    };
    const found = [];
    const check = (el, text, style) => {
      const size = parseFloat(style.fontSize);
      const bg = background(el);
      const r = ratio(over(parse(style.color), bg), bg);
      const need = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
      if (size < 12 || r < need) found.push({ text: text.trim().slice(0, 40), size, ratio: Math.round(r * 100) / 100, need });
    };
    for (const el of document.querySelectorAll('body *')) {
      if (['SCRIPT', 'STYLE', 'OPTION'].includes(el.tagName)) continue;
      const box = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (!box.width || !box.height || style.visibility === 'hidden') continue;
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('');
      if (own.trim().length > 0) check(el, own, style);
      if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.placeholder && !el.value) check(el, el.placeholder, getComputedStyle(el, '::placeholder'));
    }
    return found;
  });
}

export const SMALL = { viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };

// Cu cât iese pagina din lățimea ecranului (0 = încape).
export function overflow(page) {
  return page.evaluate(() => Math.max(0, document.documentElement.scrollWidth - window.innerWidth));
}

// Butoane, câmpuri, liste și comutatoare vizibile, mai scunde de 44 px.
export function smallTargets(page) {
  return page.evaluate(() => [...document.querySelectorAll('button, input:not([type=hidden]):not([type=checkbox]), select, textarea, label.toggle')]
    .map((el) => [el, el.getBoundingClientRect()])
    .filter(([, box]) => box.width > 0 && box.height > 0 && box.height < 44)
    .map(([el, box]) => ({ what: el.id || el.className || el.textContent.trim().slice(0, 20), height: Math.round(box.height) })));
}

// Câmpuri fără nume pentru cititoarele de ecran (nici etichetă legată, nici aria-label).
export function unnamed(page) {
  return page.evaluate(() => [...document.querySelectorAll('input:not([type=hidden]), select, textarea')]
    .filter((el) => !(el.labels && [...el.labels].some((l) => l.textContent.trim())) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby'))
    .map((el) => el.id || el.name || el.outerHTML.slice(0, 40)));
}

// Etichete vizibile care stau la mai puțin de 12 px sub câmpul de deasupra lor.
export function tightLabels(page) {
  return page.evaluate(() => {
    const shown = (el) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 ? b : null; };
    const controls = [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]), select, textarea')].map(shown).filter(Boolean);
    const found = [];
    for (const label of document.querySelectorAll('label:not(.toggle)')) {
      const box = shown(label);
      if (!box || !label.textContent.trim()) continue;
      const above = controls.filter((c) => c.bottom <= box.top + 1 && c.left < box.right && c.right > box.left);
      if (!above.length) continue;
      const gap = box.top - Math.max(...above.map((c) => c.bottom));
      if (gap < 12) found.push({ label: label.textContent.trim().slice(0, 30), gap: Math.round(gap) });
    }
    return found;
  });
}
