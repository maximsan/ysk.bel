/**
 * Measures which rules of `assets/bootstrap.css` change a computed style on the built home page.
 *
 * Usage: node research/measure-bootstrap-rules.mjs <stripUrl> <modalUrl> <out.json>
 * Each URL serves a build of `dist/`: one with `banner.variant = 'strip'`, one with `'modal'`.
 *
 * Method, per width and page state:
 *   1. Sheet diff: every element's computed style with and without `bootstrap.css` (`sheet.disabled`).
 *   2. Declaration ablation: each declaration of each matching Bootstrap rule is removed alone;
 *      a change in that property on the rule's elements or their descendants means it decides the value.
 *   3. Override check: the same ablation with `index.css`, `main.css` and `photoswipe.css` disabled;
 *      a declaration that matters only then is overridden by the site's own CSS.
 *   4. Load-order check: `bootstrap.css` is moved before `index.css` and step 2 is repeated; a declaration
 *      that decided a value before the move and no longer does wins only because it loads after `index.css`.
 * Transitions are switched off (`transition: none !important`) and animations paused, so that
 * toggling a sheet doesn't return mid-transition values; transition declarations are therefore not measured.
 */
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const [stripUrl, modalUrl, outFile] = process.argv.slice(2);
const WIDTHS = [320, 375, 390, 576, 768, 992, 1200, 1440, 1920];
const HEIGHT = 900;
const BLOCKED = [
  'googletagmanager.com',
  'google-analytics.com',
  'mc.yandex.ru',
  'maps.googleapis.com',
  'maps.gstatic.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
];
const FREEZE_CSS =
  '*,*::before,*::after{transition:none!important;scroll-behavior:auto!important}';

/** Runs in the page: installs `window.__bsr`, the measurement helpers. */
function installHelpers() {
  const DYNAMIC = /:(hover|focus-visible|focus-within|focus|active)\b/g;
  const PSEUDO_EL =
    /::?(before|after|placeholder|selection|-webkit-[\w-]+|-moz-[\w-]+|-ms-[\w-]+|marker|backdrop|first-line|first-letter)(\([^)]*\))?/g;

  const sheetBy = (part) =>
    [...document.styleSheets].find((s) => s.href && s.href.includes(part));
  const linkBy = (part) =>
    [...document.querySelectorAll('link[rel=stylesheet]')].find((l) =>
      l.href.includes(part),
    );

  function splitList(text) {
    const out = [];
    let depth = 0;
    let cur = '';
    for (const ch of text) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  function pseudoOf(sel) {
    const m = sel.match(/::?(before|after|placeholder)\b/);
    return m ? `::${m[1]}` : null;
  }

  /** Active style rules of a sheet, with the conditions they sit in. */
  function activeRules(sheet) {
    const out = [];
    const walk = (rules, cond) => {
      for (const r of rules) {
        if (r instanceof CSSStyleRule) out.push({ rule: r, cond });
        else if (r instanceof CSSMediaRule) {
          if (matchMedia(r.media.mediaText).matches)
            walk(r.cssRules, [...cond, `@media ${r.media.mediaText}`]);
        } else if (r instanceof CSSSupportsRule) {
          if (CSS.supports(r.conditionText))
            walk(r.cssRules, [...cond, `@supports ${r.conditionText}`]);
        }
      }
    };
    walk(sheet.cssRules, []);
    return out;
  }

  /**
   * Elements each part of a rule's selector list reaches.
   * `dynamic: true` drops :hover/:focus/:active so it returns the elements that could match in that state.
   */
  function targets(rule, { dynamic }) {
    const res = [];
    for (const part of splitList(rule.selectorText)) {
      const isDynamic = DYNAMIC.test(part);
      DYNAMIC.lastIndex = 0;
      if (isDynamic !== dynamic) continue;
      // Only ::before, ::after and ::placeholder are measured; other pseudo-elements are skipped.
      if (
        /::?(-webkit-|-moz-|-ms-|selection|marker|backdrop|first-line|first-letter)/.test(
          part,
        )
      )
        continue;
      const pseudo = pseudoOf(part);
      let sel = part.replace(PSEUDO_EL, '');
      if (dynamic) sel = sel.replace(DYNAMIC, '');
      sel = sel.replace(/(^|[\s>+~])(?=$|[\s>+~])/g, '$1*').trim() || '*';
      let els = [];
      try {
        els = [...document.querySelectorAll(sel)];
      } catch {
        continue;
      }
      for (const el of els) res.push({ el, pseudo, part });
    }
    return res;
  }

  function shortPath(el) {
    const bits = [];
    let n = el;
    for (let i = 0; n && n.nodeType === 1 && i < 3; i++, n = n.parentElement) {
      const cls = [...n.classList]
        .filter((c) => !c.startsWith('pswp--'))
        .slice(0, 2);
      bits.unshift(
        n.tagName.toLowerCase() +
          (n.id ? `#${n.id}` : '') +
          cls.map((c) => `.${c}`).join(''),
      );
      if (n.id) break;
    }
    return bits.join(' > ');
  }

  let PROPS = null;
  function props() {
    if (!PROPS) {
      const cs = getComputedStyle(document.documentElement);
      PROPS = [...cs].filter(
        (p) => !p.startsWith('--') && !p.startsWith('transition'),
      );
    }
    return PROPS;
  }

  function isRendered(el) {
    return (
      el.getClientRects().length > 0 ||
      getComputedStyle(el).display === 'contents'
    );
  }

  /** Snapshot of computed styles of the given element+pseudo pairs. */
  function snap(items, propList) {
    return items.map(({ el, pseudo }) => {
      const cs = getComputedStyle(el, pseudo);
      return (propList || props()).map((p) => cs.getPropertyValue(p));
    });
  }

  function allItems() {
    const items = [];
    for (const el of document.querySelectorAll('*')) {
      if (el.closest('head,script,style,noscript,template')) continue;
      items.push({ el, pseudo: null });
      for (const pseudo of ['::before', '::after']) {
        if (getComputedStyle(el, pseudo).content !== 'none')
          items.push({ el, pseudo });
      }
      if (el.matches('input,textarea'))
        items.push({ el, pseudo: '::placeholder' });
    }
    return items;
  }

  function withSubtree(list) {
    const seen = new Set();
    const out = [];
    for (const t of list) {
      if (t.pseudo) {
        out.push(t);
        continue;
      }
      for (const el of [t.el, ...t.el.querySelectorAll('*')]) {
        if (seen.has(el)) continue;
        seen.add(el);
        out.push({ el, pseudo: null });
      }
    }
    return out;
  }

  function freezeAnimations() {
    for (const a of document.getAnimations()) a.pause();
  }

  /**
   * Measures one page state. `dynamic` restricts the work to :hover/:focus/:active rules on the element tagged `probe`.
   * `quick` runs only the declaration ablation, for the load-order check.
   */
  function measureState({ dynamic = false, probe = null, quick = false } = {}) {
    const scope =
      probe === null
        ? null
        : document.querySelector(`[data-bsr-probe="${probe}"]`);
    freezeAnimations();
    const bs = sheetBy('bootstrap.css');
    const own = ['/styles/index', 'main.css', 'photoswipe.css']
      .map(sheetBy)
      .filter(Boolean);
    const P = props();
    const items = dynamic
      ? withSubtree([{ el: scope, pseudo: null }])
      : allItems();
    const label = (it) => shortPath(it.el) + (it.pseudo || '');

    const on = quick ? [] : snap(items);
    bs.disabled = !quick;
    const off = quick ? [] : snap(items);
    bs.disabled = false;
    const sheetDiff = [];
    if (!quick)
      items.forEach((it, i) => {
        P.forEach((p, j) => {
          if (on[i][j] !== off[i][j])
            sheetDiff.push({
              path: label(it),
              prop: p,
              with: on[i][j],
              without: off[i][j],
              visible: isRendered(it.el),
            });
        });
      });

    const rules = [];
    for (const { rule, cond } of activeRules(bs)) {
      let reached = targets(rule, { dynamic });
      if (dynamic) reached = reached.filter((t) => t.el === scope);
      if (!reached.length) continue;
      const entry = {
        selector: rule.selectorText,
        cond: cond.join(' '),
        declarations: rule.style.cssText,
        reached: [
          ...new Set(reached.map((t) => shortPath(t.el) + (t.pseudo || ''))),
        ],
        reachedVisible: reached.some((t) => isRendered(t.el)),
        effective: [],
        overridden: [],
      };
      const longhands = [...rule.style];
      const scopeItems = withSubtree(reached);
      const run = () => {
        const res = {};
        for (const p of longhands) {
          if (p.startsWith('--') || p.startsWith('transition')) continue;
          const before = snap(scopeItems, [p]);
          const value = rule.style.getPropertyValue(p);
          const prio = rule.style.getPropertyPriority(p);
          rule.style.removeProperty(p);
          const after = snap(scopeItems, [p]);
          rule.style.setProperty(p, value, prio);
          const hits = [];
          scopeItems.forEach((it, i) => {
            if (before[i][0] !== after[i][0])
              hits.push({
                path: label(it),
                with: before[i][0],
                without: after[i][0],
              });
          });
          if (hits.length) res[p] = hits;
        }
        return res;
      };
      const eff = run();
      own.forEach((s) => (s.disabled = !quick));
      const effAlone = quick ? {} : run();
      own.forEach((s) => (s.disabled = false));
      for (const [p, hits] of Object.entries(eff))
        entry.effective.push({ prop: p, hits });
      for (const [p, hits] of Object.entries(effAlone))
        if (!eff[p]) entry.overridden.push({ prop: p, hits: hits.slice(0, 3) });
      entry.noEffect = longhands.filter(
        (p) => !eff[p] && !effAlone[p] && !p.startsWith('--'),
      );
      rules.push(entry);
    }
    return { items: items.map(label), on, sheetDiff, rules };
  }

  /** Computed styles in the current state, for the load-order comparison. */
  function snapAll({ dynamic = false, probe = null } = {}) {
    const scope =
      probe === null
        ? null
        : document.querySelector(`[data-bsr-probe="${probe}"]`);
    freezeAnimations();
    const items = dynamic
      ? withSubtree([{ el: scope, pseudo: null }])
      : allItems();
    return {
      items: items.map((it) => shortPath(it.el) + (it.pseudo || '')),
      on: snap(items),
      props: props(),
    };
  }

  async function moveBootstrapFirst(first) {
    const bsLink = linkBy('bootstrap.css');
    const idx = linkBy('/styles/index');
    const main = linkBy('main.css');
    if (first) idx.parentNode.insertBefore(bsLink, idx);
    else main.parentNode.insertBefore(bsLink, main);
    for (
      let i = 0;
      i < 100 && !(bsLink.sheet && bsLink.sheet.cssRules.length);
      i++
    ) {
      await new Promise((r) => setTimeout(r, 50));
    }
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r)),
    );
  }

  /** Elements that :hover/:focus rules of bootstrap.css could reach. */
  function dynamicCandidates() {
    const bs = sheetBy('bootstrap.css');
    const set = new Set();
    for (const { rule } of activeRules(bs))
      for (const t of targets(rule, { dynamic: true }))
        if (isRendered(t.el)) set.add(t.el);
    const els = [...set];
    els.forEach((el, i) => el.setAttribute('data-bsr-probe', String(i)));
    return els.map((el, i) => ({ i, path: shortPath(el) }));
  }

  window.__bsr = {
    measureState,
    snapAll,
    moveBootstrapFirst,
    dynamicCandidates,
    props,
  };
}

function diffSnaps(a, b) {
  const out = [];
  const index = new Map(b.items.map((k, i) => [k, i]));
  a.items.forEach((k, i) => {
    const j = index.get(k);
    if (j === undefined) return;
    a.props.forEach((p, n) => {
      if (a.on[i][n] !== b.on[j][n])
        out.push({
          path: k,
          prop: p,
          normal: a.on[i][n],
          bootstrapFirst: b.on[j][n],
        });
    });
  });
  return out;
}

async function preparePage(browser, url, width, coverage) {
  const context = await browser.newContext({
    viewport: { width, height: HEIGHT },
  });
  const page = await context.newPage();
  await page.route('**/*', (route) =>
    BLOCKED.some((h) => route.request().url().includes(h))
      ? route.abort()
      : route.continue(),
  );
  const cdp = await context.newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const sheetUrls = new Map();
  cdp.on('CSS.styleSheetAdded', ({ header }) =>
    sheetUrls.set(header.styleSheetId, header.sourceURL),
  );
  await cdp.send('CSS.startRuleUsageTracking');
  await page.goto(url, { waitUntil: 'load' });
  await page.addStyleTag({ content: FREEZE_CSS });
  await page.evaluate(installHelpers);
  await page.waitForTimeout(800);
  const collect = async () => {
    const { coverage: ruleUsage } = await cdp.send('CSS.takeCoverageDelta');
    for (const u of ruleUsage) {
      if (
        !u.used ||
        !(sheetUrls.get(u.styleSheetId) || '').includes('bootstrap.css')
      )
        continue;
      coverage.add(`${u.startOffset}-${u.endOffset}`);
    }
  };
  return { context, page, cdp, collect };
}

async function measureWithLoadOrder(page, args = {}) {
  const result = await page.evaluate((a) => window.__bsr.measureState(a), args);
  const normal = await page.evaluate((a) => window.__bsr.snapAll(a), args);
  await page.evaluate(() => window.__bsr.moveBootstrapFirst(true));
  const swapped = await page.evaluate((a) => window.__bsr.snapAll(a), args);
  const swappedRules = await page.evaluate(
    (a) => window.__bsr.measureState({ ...a, quick: true }),
    args,
  );
  await page.evaluate(() => window.__bsr.moveBootstrapFirst(false));
  delete result.on;
  delete result.items;
  result.loadOrder = diffSnaps(normal, swapped);
  // A declaration wins only by load order when it decides a value now but no longer once bootstrap.css loads first.
  const after = new Map(
    swappedRules.rules.map((r) => [`${r.cond}|${r.selector}`, r]),
  );
  const changed = new Map(
    result.loadOrder.map((d) => [`${d.path}|${d.prop}`, d.bootstrapFirst]),
  );
  for (const r of result.rules) {
    const twin = after.get(`${r.cond}|${r.selector}`);
    r.loadOrderOnly = [];
    for (const e of r.effective) {
      const still = new Set(
        (twin?.effective.find((x) => x.prop === e.prop)?.hits || []).map(
          (h) => h.path,
        ),
      );
      const lost = e.hits.filter((h) => !still.has(h.path));
      const hits = lost
        .map((h) => ({
          path: h.path,
          normal: h.with,
          bootstrapFirst: changed.get(`${h.path}|${e.prop}`) ?? h.with,
        }))
        .filter((h) => h.normal !== h.bootstrapFirst);
      if (hits.length) r.loadOrderOnly.push({ prop: e.prop, hits });
    }
  }
  return result;
}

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

const results = [];
const coverage = new Set();
const browser = await chromium.launch();
for (const width of WIDTHS) {
  const { context, page, cdp, collect } = await preparePage(
    browser,
    stripUrl,
    width,
    coverage,
  );
  const record = (state, data) => {
    results.push({ width, state, ...data });
    console.log(
      width,
      state,
      data.rules?.length ?? '',
      data.sheetDiff?.length ?? '',
    );
  };

  record('rest', await measureWithLoadOrder(page));
  await scrollThrough(page);
  record('scrolled', await measureWithLoadOrder(page));
  await collect();

  // Hover and focus, forced through DevTools on every element a :hover/:focus rule could reach.
  const candidates = await page.evaluate(() =>
    window.__bsr.dynamicCandidates(),
  );
  for (const c of candidates) {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: `[data-bsr-probe="${c.i}"]`,
    });
    for (const forced of [
      ['hover'],
      ['focus', 'focus-visible', 'focus-within'],
      ['active'],
    ]) {
      await cdp.send('CSS.forcePseudoState', {
        nodeId,
        forcedPseudoClasses: forced,
      });
      const data = await measureWithLoadOrder(page, {
        dynamic: true,
        probe: c.i,
      });
      record(`${forced[0]}:${c.path}`, data);
    }
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
  }
  await collect();

  // Menu drawer, where its toggle button is shown.
  await page.evaluate(() => scrollTo(0, 0));
  const toggler = page.locator('.navbar-toggler');
  if (await toggler.isVisible()) {
    await toggler.click();
    await page.waitForTimeout(400);
    record('drawer-open', await measureWithLoadOrder(page));
    await collect();
    await toggler.click();
    await page.waitForTimeout(300);
  } else {
    results.push({
      width,
      state: 'drawer-open',
      skipped: 'toggle button hidden at this width',
    });
  }

  // Lightbox from the first gallery image.
  const first = page.locator('.gallery .gallery__img >> visible=true').first();
  await first.scrollIntoViewIfNeeded();
  await first.click();
  await page.locator('.pswp--open').waitFor({ timeout: 5000 });
  await page.waitForTimeout(600);
  record('lightbox-open', await measureWithLoadOrder(page));
  await collect();
  await context.close();

  // Info banner as a modal: a separate build.
  const modal = await preparePage(browser, modalUrl, width, coverage);
  await modal.page
    .locator('[data-info-banner].info-banner--modal')
    .waitFor({ state: 'visible', timeout: 5000 });
  results.push({
    width,
    state: 'modal-banner',
    ...(await measureWithLoadOrder(modal.page)),
  });
  console.log(width, 'modal-banner');
  await modal.collect();
  await modal.context.close();
}
await browser.close();

writeFileSync(
  outFile,
  JSON.stringify({ widths: WIDTHS, coverage: [...coverage], results }),
);
console.log('wrote', outFile);
