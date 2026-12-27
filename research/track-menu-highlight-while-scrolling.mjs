// Control: after the same scroll-through, no stylesheet move; samples the highlighted menu link over time.
import { chromium } from '@playwright/test';
const BLOCKED = ['googletagmanager.com','google-analytics.com','mc.yandex.ru','maps.googleapis.com','maps.gstatic.com','fonts.googleapis.com','fonts.gstatic.com'];
const browser = await chromium.launch();
for (const width of [320, 375, 390]) for (let run = 1; run <= 3; run++) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  await page.route('**/*', (r) => (BLOCKED.some((h) => r.request().url().includes(h)) ? r.abort() : r.continue()));
  await page.goto(process.argv[2], { waitUntil: 'load' });
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;scroll-behavior:auto!important}' });
  await page.waitForTimeout(800);
  await page.evaluate(async () => { const step = innerHeight / 2; for (let y = 0; y < document.documentElement.scrollHeight; y += step) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } });
  const samples = [];
  for (let t = 0; t <= 4000; t += 250) {
    samples.push(await page.evaluate((t) => {
      const cur = [...document.querySelectorAll('.navbar .nav-link[aria-current="true"]')].map((a) => a.getAttribute('href') + '=' + getComputedStyle(a).color).join(',') || '-';
      return `${t}ms y=${Math.round(scrollY)} h=${document.documentElement.scrollHeight} ${cur}`;
    }, t));
    await page.waitForTimeout(250);
  }
  console.log(width, run, '\n  ' + samples.join('\n  '));
  await ctx.close();
}
await browser.close();
