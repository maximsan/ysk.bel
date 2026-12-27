import { readFileSync } from 'node:fs';
const res = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const tally = new Map();
for (const r of res) {
  for (const l of r.links) {
    const w = l.winner;
    const key = [r.width, r.scenario, l.text, l.href, l.color, w ? `${w.sheet}:${w.line} ${w.selector}` : 'inherited (no rule)', l.ariaCurrent, l.bootstrapFirstColor, l.visible].join(' | ');
    tally.set(key, (tally.get(key) || 0) + 1);
  }
}
for (const [k, n] of [...tally].sort()) console.log(n, '×', k);
