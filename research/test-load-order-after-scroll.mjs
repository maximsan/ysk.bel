// Same scroll-through, then waits 3 s for smooth scrolling to end; compares menu link colours before and after moving bootstrap.css before index.css.
import { chromium } from '@playwright/test';
const BLOCKED = ['googletagmanager.com','google-analytics.com','mc.yandex.ru','maps.googleapis.com','maps.gstatic.com','fonts.googleapis.com','fonts.gstatic.com'];
const browser = await chromium.launch();
const snap = (page) => page.evaluate(() => [...new Set(document.querySelectorAll('.menu a, .navbar a'))].map((a) => `${a.getAttribute('href')}${a.getAttribute('aria-current') ? '*' : ''}=${getComputedStyle(a).color}`).join(' '));
for (const width of [320, 375, 390]) for (let run = 1; run <= 5; run++) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  await page.route('**/*', (r) => (BLOCKED.some((h) => r.request().url().includes(h)) ? r.abort() : r.continue()));
  await page.goto(process.argv[2], { waitUntil: 'load' });
  await page.waitForTimeout(800);
  await page.evaluate(async () => { const step = innerHeight / 2; for (let y = 0; y < document.documentElement.scrollHeight; y += step) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } });
  await page.waitForTimeout(3000);
  const normal = await snap(page);
  await page.evaluate(async () => { const l = (p) => [...document.querySelectorAll('link[rel=stylesheet]')].find((x) => x.href.includes(p)); const bs = l('bootstrap.css'); l('/styles/index').before(bs); for (let i = 0; i < 100 && !(bs.sheet && bs.sheet.cssRules.length); i++) await new Promise((r) => setTimeout(r, 50)); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
  const first = await snap(page);
  console.log(width, run, normal === first ? 'SAME' : 'DIFF', '\n  normal: ' + normal + (normal === first ? '' : '\n  bsFirst: ' + first));
  await ctx.close();
}
await browser.close();
