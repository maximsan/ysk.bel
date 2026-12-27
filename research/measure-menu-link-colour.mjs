// Records computed color of every header menu link and the CSS rule that wins `color`.
// Usage: node research/measure-menu-link-colour.mjs <url> <out.json>
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const [url, outFile] = process.argv.slice(2);
const WIDTHS = [320, 375, 390];
const RUNS = 5;
const BLOCKED = ['googletagmanager.com', 'google-analytics.com', 'mc.yandex.ru', 'maps.googleapis.com', 'maps.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const FREEZE_CSS = '*,*::before,*::after{transition:none!important;scroll-behavior:auto!important}';

async function scrollThrough(page) {
  await page.evaluate(async () => {
    const step = innerHeight / 2;
    for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
      scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
  });
  await page.waitForTimeout(500);
}

async function moveBootstrap(page, first) {
  await page.evaluate(async (first) => {
    const link = (p) => [...document.querySelectorAll('link[rel=stylesheet]')].find((l) => l.href.includes(p));
    const bs = link('bootstrap.css');
    if (first) link('/styles/index').before(bs);
    else link('main.css').before(bs);
    for (let i = 0; i < 100 && !(bs.sheet && bs.sheet.cssRules.length); i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  }, first);
}

/** Every link in the header menu: text, attributes, computed color, winning color rule. */
async function snapshotLinks(page, cdp, sheetUrls) {
  const links = await page.evaluate(() => {
    const els = [...new Set(document.querySelectorAll('.menu a, .navbar a'))];
    return els.map((el, i) => {
      el.setAttribute('data-mc', String(i));
      const li = el.closest('li');
      return {
        i,
        text: el.textContent.trim().replace(/\s+/g, ' '),
        href: el.getAttribute('href'),
        cls: el.className,
        liCls: li ? li.className : null,
        ariaCurrent: el.getAttribute('aria-current'),
        color: getComputedStyle(el).color,
        visible: el.getClientRects().length > 0,
      };
    });
  });
  const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
  for (const l of links) {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `[data-mc="${l.i}"]` });
    const m = await cdp.send('CSS.getMatchedStylesForNode', { nodeId });
    // matchedCSSRules are in ascending cascade precedence; the last one declaring a non-overridden `color` wins.
    const withColor = (m.matchedCSSRules || []).filter(({ rule }) =>
      rule.style.cssProperties.some((p) => p.name === 'color' && !p.disabled && p.parsedOk !== false),
    );
    const win = withColor.at(-1);
    l.colorRules = withColor.map(({ rule }) => ({
      origin: rule.origin,
      selector: rule.selectorList.text,
      value: rule.style.cssProperties.filter((p) => p.name === 'color').map((p) => p.value).at(-1),
      sheet: (sheetUrls.get(rule.styleSheetId) || '').replace(/^.*\//, ''),
      line: rule.style.range ? rule.style.range.startLine + 1 : null,
      media: (rule.media || []).map((x) => x.text).join(' & '),
    }));
    l.winner = l.colorRules.at(-1) || null;
  }
  return links;
}

async function measure(page, cdp, sheetUrls) {
  const normal = await snapshotLinks(page, cdp, sheetUrls);
  await moveBootstrap(page, true);
  const bsFirst = await snapshotLinks(page, cdp, sheetUrls);
  await moveBootstrap(page, false);
  const back = await snapshotLinks(page, cdp, sheetUrls);
  return normal.map((l, k) => ({
    ...l,
    bootstrapFirstColor: bsFirst[k].color,
    bootstrapFirstWinner: bsFirst[k].winner,
    bootstrapFirstAriaCurrent: bsFirst[k].ariaCurrent,
    afterRestoreColor: back[k].color,
    afterRestoreAriaCurrent: back[k].ariaCurrent,
  }));
}

const browser = await chromium.launch();
const results = [];
for (const width of WIDTHS) {
  for (let run = 1; run <= RUNS; run++) {
    for (const scenario of ['rest', 'scrolled', 'scrolled-drawer-open', 'rest-drawer-open', 'bottom-drawer-open']) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      await page.route('**/*', (r) => (BLOCKED.some((h) => r.request().url().includes(h)) ? r.abort() : r.continue()));
      const cdp = await context.newCDPSession(page);
      const sheetUrls = new Map();
      cdp.on('CSS.styleSheetAdded', ({ header }) => sheetUrls.set(header.styleSheetId, header.sourceURL));
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      await page.goto(url, { waitUntil: 'load' });
      await page.addStyleTag({ content: FREEZE_CSS });
      await page.waitForTimeout(800);
      if (scenario.startsWith('scrolled') || scenario.startsWith('bottom')) await scrollThrough(page);
      if (scenario.endsWith('drawer-open')) {
        // The earlier script scrolled back to the top before opening the drawer.
        if (!scenario.startsWith('bottom')) {
          await page.evaluate(() => scrollTo(0, 0));
          await page.waitForTimeout(300);
        }
        await page.locator('.navbar-toggler').click();
        await page.waitForTimeout(400);
      }
      const scrollY = await page.evaluate(() => scrollY);
      const links = await measure(page, cdp, sheetUrls);
      results.push({ width, run, scenario, scrollY, links });
      await context.close();
    }
  }
}
await browser.close();
writeFileSync(outFile, JSON.stringify(results, null, 1));
console.log('wrote', outFile, results.length);
