/**
 * Turns the JSON from `measure-bootstrap-rules.mjs` into the Markdown tables of
 * `bootstrap-rule-dependencies.md`.
 *
 * Usage: node research/summarize-bootstrap-rules.mjs <measurements.json> <src/styles/bootstrap.css> <dist/index.html> > tables.md
 */
import { readFileSync } from 'node:fs';

const [jsonFile, cssFile, htmlFile] = process.argv.slice(2);
const usedClasses = new Set(
  [
    ...readFileSync(htmlFile, 'utf8').matchAll(/class=['"]([^'"]*)['"]/g),
  ].flatMap((m) => m[1].split(/\s+/)),
);
const data = JSON.parse(readFileSync(jsonFile, 'utf8'));
const cssLines = readFileSync(cssFile, 'utf8').split('\n');
const cssBytes = Buffer.byteLength(readFileSync(cssFile, 'utf8'));

/**
 * Bootstrap's base element styles ("reboot"): every selector part the page can use has no class or id.
 * Parts such as `.h1` in `h1, .h1` are ignored when no element in the page has that class.
 */
const isBase = (sel) =>
  sel
    .split(',')
    .map((part) => part.replace(/:not\([^)]*\)/g, ''))
    .filter((part) =>
      [...part.matchAll(/\.([\w-]+)/g)].every((m) => usedClasses.has(m[1])),
    )
    .every((part) => !/[.#]/.test(part));
const stateGroup = (s) =>
  s.includes(':') && !s.startsWith('drawer') ? s.split(':')[0] : s;

/** Selector and @media text with whitespace, quotes and `*` before a pseudo-element evened out. */
const normalize = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"/g, "'")
    .replace(/\*(?=::?[a-z])/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim();

/** Every rule of the source file: its normalized selector, the @media it sits in, and its line. */
const sourceRules = (() => {
  const css = readFileSync(cssFile, 'utf8');
  const out = [];
  const stack = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css.startsWith('/*', i)) {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? css.length : end + 1;
      continue;
    }
    const ch = css[i];
    if (ch === '{') {
      const prelude = css.slice(start, i);
      const lead = prelude.length - prelude.trimStart().length;
      const line = css.slice(0, start + lead).split('\n').length;
      const text = normalize(prelude);
      stack.push(text);
      if (!text.startsWith('@')) {
        const cond = stack
          .slice(0, -1)
          .filter((t) => t.startsWith('@media'))
          .join(' ');
        out.push({ selector: text, cond, line });
      }
      start = i + 1;
    } else if (ch === '}') {
      stack.pop();
      start = i + 1;
    } else if (ch === ';') {
      start = i + 1;
    }
  }
  return out;
})();

function sourceLine(selector, cond = '') {
  const want = normalize(selector);
  const media = normalize(cond);
  const hit = sourceRules.find(
    (r) => r.selector === want && normalize(r.cond) === media,
  );
  return hit ? hit.line : null;
}

const rules = new Map();
for (const res of data.results) {
  if (!res.rules) continue;
  const group = stateGroup(res.state);
  for (const r of res.rules) {
    const key = `${r.cond}|${r.selector}`;
    if (!rules.has(key)) {
      rules.set(key, {
        ...r,
        widths: new Set(),
        states: new Set(),
        paths: new Set(),
        eff: new Map(),
        ovr: new Map(),
        order: new Map(),
        visible: false,
      });
    }
    const agg = rules.get(key);
    agg.widths.add(res.width);
    // A :hover rule also "reaches" its element while :focus is forced; count a state only where the rule did something.
    if (!res.state.includes(':') || r.effective.length || r.overridden.length)
      agg.states.add(group);
    agg.visible ||= r.reachedVisible;
    r.reached.forEach((p) => agg.paths.add(p));
    for (const e of r.effective) {
      const m = agg.eff.get(e.prop) || {
        widths: new Set(),
        paths: new Set(),
        sample: e.hits[0],
      };
      m.widths.add(res.width);
      e.hits.forEach((h) => m.paths.add(h.path));
      agg.eff.set(e.prop, m);
    }
    for (const lo of r.loadOrderOnly || []) {
      const o = agg.order.get(lo.prop) || {
        widths: new Set(),
        paths: new Set(),
        sample: lo.hits[0],
      };
      o.widths.add(res.width);
      lo.hits.forEach((h) => o.paths.add(h.path));
      agg.order.set(lo.prop, o);
    }
    for (const o of r.overridden)
      agg.ovr.set(o.prop, (agg.ovr.get(o.prop) || new Set()).add(res.width));
  }
}

const ALL = data.widths.length;
const widthsText = (set) =>
  set.size === ALL ? 'all' : [...set].sort((a, b) => a - b).join(', ');
const pathsText = (set, n = 3) => {
  const list = [...set];
  return (
    list
      .slice(0, n)
      .map((p) => `\`${p}\``)
      .join('<br>') + (list.length > n ? `<br>+${list.length - n} more` : '')
  );
};
const esc = (s) => s.replace(/\|/g, '\\|');
/** Long selector lists, such as the 70 grid column classes, are cut to their first parts. */
const shortSel = (sel) => {
  const parts = sel.split(', ');
  return parts.length > 6
    ? `${parts.slice(0, 3).join(', ')}, … (${parts.length} selectors)`
    : sel;
};

let usedBytes = 0;
const ranges = data.coverage
  .map((r) => r.split('-').map(Number))
  .sort((a, b) => a[0] - b[0]);
let end = -1;
for (const [s, e] of ranges) {
  if (s >= end) usedBytes += e - s;
  else if (e > end) usedBytes += e - end;
  end = Math.max(end, e);
}

const all = [...rules.values()];
const counted = (pred) => all.filter(pred).length;
console.log('## Counts\n');
console.log(
  `- Rules that match at least one element in some measured state: ${all.length}.`,
);
console.log(
  `- Of those, rules with at least one declaration that changes a computed value: ${counted((r) => r.eff.size)}.`,
);
console.log(
  `- Rules that match but change nothing: ${counted((r) => !r.eff.size)}.`,
);
console.log(
  `- Rules with a declaration that wins only by load order: ${counted((r) => r.order.size)}.`,
);
console.log(
  `- Base element rules (no class or id in the selector) that change a computed value: ${counted((r) => r.eff.size && isBase(r.selector))}.`,
);
console.log(
  `- Chromium rule coverage: ${(usedBytes / 1024).toFixed(1)} KiB of rule text used, out of ${(cssBytes / 1024).toFixed(1)} KiB in \`src/styles/bootstrap.css\`.\n`,
);

function table(title, list) {
  console.log(`## ${title}\n`);
  console.log(
    '| Rule (line in `src/styles/bootstrap.css`) | Declarations that change a value: widths | Elements reached | Wins only by load order | Overridden by site CSS | States |',
  );
  console.log('| --- | --- | --- | --- | --- | --- |');
  for (const r of list) {
    const line = sourceLine(r.selector, r.cond);
    const head = `\`${esc(shortSel(r.selector))}\`${r.cond ? `<br>${esc(r.cond)}` : ''}${line ? ` (${line})` : ''}`;
    const eff =
      [...r.eff]
        .map(([p, m]) => `${p}: ${widthsText(m.widths)} (${m.paths.size} el.)`)
        .join('<br>') || 'none';
    const order =
      [...r.order]
        .map(([p, o]) => `${p}: ${widthsText(o.widths)}`)
        .join('<br>') || '—';
    const ovr =
      [...r.ovr].map(([p, w]) => `${p}: ${widthsText(w)}`).join('<br>') || '—';
    console.log(
      `| ${head} | ${eff} | ${pathsText(r.paths)} | ${order} | ${ovr} | ${[...r.states].join(', ')} |`,
    );
  }
  console.log('');
}

const byLine = (a, b) =>
  (sourceLine(a.selector, a.cond) || 1e9) -
  (sourceLine(b.selector, b.cond) || 1e9);
table(
  'Base element rules that change a computed value',
  all.filter((r) => r.eff.size && isBase(r.selector)).sort(byLine),
);
table(
  'Class rules that change a computed value',
  all.filter((r) => r.eff.size && !isBase(r.selector)).sort(byLine),
);

console.log('## Declarations that win only by load order\n');
console.log(
  'Each row: the value today, and the value once `bootstrap.css` loads before `index.css`, on one sample element.\n',
);
console.log(
  '| Rule | Property | Widths | Elements | Sample element | Today | Bootstrap first |',
);
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const r of all.filter((x) => x.order.size).sort(byLine)) {
  for (const [p, o] of r.order) {
    console.log(
      `| \`${esc(shortSel(r.selector))}\`${r.cond ? `<br>${esc(r.cond)}` : ''} | ${p} | ${widthsText(o.widths)} | ${o.paths.size} | \`${o.sample.path}\` | ${esc(o.sample.normal)} | ${esc(o.sample.bootstrapFirst)} |`,
    );
  }
}
console.log('');

console.log('## Rules that match but change no computed value\n');
console.log(
  '| Rule | Elements reached | Overridden by site CSS | Declarations with no effect |',
);
console.log('| --- | --- | --- | --- |');
for (const r of all.filter((x) => !x.eff.size).sort(byLine)) {
  const ovr =
    [...r.ovr].map(([p, w]) => `${p}: ${widthsText(w)}`).join('<br>') || '—';
  console.log(
    `| \`${esc(shortSel(r.selector))}\`${r.cond ? `<br>${esc(r.cond)}` : ''} | ${pathsText(r.paths, 2)} | ${ovr} | ${esc(r.noEffect.join(', ')) || '—'} |`,
  );
}
console.log('');

const skipped = data.results
  .filter((r) => r.skipped)
  .map((r) => `${r.width} px: ${r.state} — ${r.skipped}`);
if (skipped.length)
  console.log(
    `## States not reached\n\n${skipped.map((s) => `- ${s}`).join('\n')}\n`,
  );
